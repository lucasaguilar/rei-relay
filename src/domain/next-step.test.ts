import { describe, expect, it } from "vitest";
import { DRAFT_TASK, QUICK, READY_TASK, REVIEW, run } from "./__fixtures__/run.js";
import { editableDocs, nextStep } from "./next-step.js";

const WT = { WORKTREE: "/wt" };
const stepOf = (n: ReturnType<typeof nextStep>) => (n.kind === "step" ? n.step : n.kind);

/** A full-workflow run with an approved plan, after <history> beyond the plan. */
const planned = (history: string[], extra: { audit?: string } = {}) =>
  run({
    meta: WT,
    task: READY_TASK,
    history: ["intake pass", "worktree pass", "analyze pass", "plan pass", "approve-plan pass", ...history],
    files: { "TASK.md": 1, "ANALYSIS.md": 2, "PLAN.md": 3, "approved/plan": 4 },
    ...extra,
  });

describe("nextStep: from a new run to the plan approval", () => {
  it("starts with intake", () => {
    expect(stepOf(nextStep(run()))).toBe("intake");
  });

  it("retries intake until it passes", () => {
    expect(stepOf(nextStep(run({ history: ["intake fail"] })))).toBe("intake");
  });

  it("waits for you on a draft task", () => {
    const n = nextStep(run({ history: ["intake pass"], task: DRAFT_TASK }));
    expect(n).toEqual({ kind: "wait", reason: "task", message: "review TASK.md, then: rei-relay approve K task" });
  });

  it("goes on with a draft you approved", () => {
    const n = nextStep(run({ history: ["intake pass"], task: DRAFT_TASK, files: { "approved/task": 1 } }));
    expect(stepOf(n)).toBe("worktree");
  });

  it("analyzes once there is a worktree", () => {
    expect(stepOf(nextStep(run({ meta: WT, history: ["intake pass", "worktree pass"], task: READY_TASK })))).toBe("analyze");
  });

  it("waits for answers when the analysis is blocked", () => {
    const n = nextStep(
      run({ meta: WT, history: ["intake pass", "analyze blocked"], task: READY_TASK, files: { "TASK.md": 1, "ANALYSIS.md": 2 } }),
    );
    expect(n).toMatchObject({ kind: "wait", reason: "answer" });
  });

  it("analyzes again once TASK.md holds the answers", () => {
    const n = nextStep(
      run({ meta: WT, history: ["intake pass", "analyze blocked"], task: READY_TASK, files: { "ANALYSIS.md": 1, "TASK.md": 2 } }),
    );
    expect(stepOf(n)).toBe("analyze");
  });

  it("analyzes again when TASK.md changed after a passing analysis", () => {
    const n = nextStep(
      run({ meta: WT, history: ["intake pass", "analyze pass"], task: READY_TASK, files: { "ANALYSIS.md": 1, "TASK.md": 2 } }),
    );
    expect(stepOf(n)).toBe("analyze");
  });

  it("plans after the analysis, and waits for your approval", () => {
    const base = { meta: WT, task: READY_TASK, files: { "TASK.md": 1, "ANALYSIS.md": 2 } };
    expect(stepOf(nextStep(run({ ...base, history: ["intake pass", "analyze pass"] })))).toBe("plan");
    const n = nextStep(run({ ...base, history: ["intake pass", "analyze pass", "plan pass"], files: { ...base.files, "PLAN.md": 3 } }));
    expect(n).toEqual({ kind: "wait", reason: "plan", message: "review PLAN.md, then: rei-relay approve K plan" });
  });

  it("plans again when the analysis ran after the plan", () => {
    const n = nextStep(
      run({ meta: WT, task: READY_TASK, history: ["intake pass", "analyze pass", "plan pass", "analyze pass"], files: { "TASK.md": 1, "ANALYSIS.md": 2 } }),
    );
    expect(stepOf(n)).toBe("plan");
  });

  it("waits again when PLAN.md changed after the approval", () => {
    const s = run({
      meta: WT,
      task: READY_TASK,
      history: ["intake pass", "analyze pass", "plan pass", "approve-plan pass"],
      files: { "TASK.md": 1, "ANALYSIS.md": 2, "approved/plan": 3, "PLAN.md": 4 },
    });
    expect(nextStep(s).kind).toBe("wait");
  });

  it("skips the analysis in quick", () => {
    const n = nextStep(run({ meta: { ...WT, STEPS: QUICK }, task: READY_TASK, history: ["intake pass", "worktree pass"] }));
    expect(stepOf(n)).toBe("plan");
  });
});

describe("nextStep: from the approval to the end", () => {
  it("implements, then checks, then audits", () => {
    expect(stepOf(nextStep(planned([])))).toBe("implement");
    expect(stepOf(nextStep(planned(["implement pass"])))).toBe("verify");
    expect(stepOf(nextStep(planned(["implement pass", "verify pass"])))).toBe("scope");
    expect(stepOf(nextStep(planned(["implement pass", "verify pass", "scope pass"])))).toBe("audit");
  });

  it("implements again after a new approval", () => {
    const n = nextStep(planned(["implement pass", "verify pass", "approve-plan pass"]));
    expect(stepOf(n)).toBe("implement");
  });

  it("is done when the audit passed after the last code change", () => {
    const n = nextStep(planned(["implement pass", "verify pass", "scope pass", "audit pass"]));
    expect(n).toEqual({ kind: "done", message: "the audit passed after the last code change: review the diff and commit" });
  });

  it("fixes once when the audit asks for changes, then checks the fix again", () => {
    const asked = { audit: "...\nVERDICT: changes\n" };
    expect(stepOf(nextStep(planned(["implement pass", "verify pass", "scope pass", "audit fail"], asked)))).toBe("fix");
    expect(stepOf(nextStep(planned(["implement pass", "verify pass", "scope pass", "audit fail", "fix pass"], asked)))).toBe("verify");
  });

  it("stops when the audit asks for changes again after the fix", () => {
    const h = ["implement pass", "verify pass", "scope pass", "audit fail", "fix pass", "verify pass", "scope pass", "audit fail"];
    const n = nextStep(planned(h, { audit: "VERDICT: changes" }));
    expect(n).toEqual({ kind: "stop", message: "the audit asked for changes: review AUDIT.md yourself" });
  });

  // An auditor that crashed, timed out or wrote no verdict line judged nothing: it audits again,
  // as any step that didn't pass runs again. Within one 'run' the same step never runs twice in a
  // row, so a broken auditor costs one try per 'run', not a loop.
  it("audits again when the audit failed without a verdict", () => {
    const n = nextStep(planned(["implement pass", "verify pass", "scope pass", "audit fail"], { audit: "no verdict here" }));
    expect(stepOf(n)).toBe("audit");
  });

  it("audits again when verify ran after the audit", () => {
    const n = nextStep(planned(["implement pass", "verify pass", "scope pass", "audit pass", "verify pass"]));
    expect(stepOf(n)).toBe("audit");
  });

  it("in review, goes from the worktree straight to verify and audit", () => {
    const base = { meta: { ...WT, STEPS: REVIEW }, task: READY_TASK };
    expect(stepOf(nextStep(run({ ...base, history: ["intake pass", "worktree pass"] })))).toBe("verify");
    expect(stepOf(nextStep(run({ ...base, history: ["intake pass", "worktree pass", "verify pass"] })))).toBe("audit");
    const done = nextStep(run({ ...base, history: ["intake pass", "worktree pass", "verify pass", "audit pass"] }));
    expect(done).toEqual({ kind: "done", message: "the audit passed: the branch is ready for your review" });
  });

  it("in a review of a folder, says where to fix what the audit asked for, and how to check it again", () => {
    const meta = { ...WT, STEPS: REVIEW, WORKING: "/w/TURN" };
    const n = nextStep(run({ meta, task: READY_TASK, audit: "VERDICT: changes", history: ["intake pass", "worktree pass", "verify pass", "audit fail"] }));
    expect(n).toEqual({ kind: "stop", folder: "/w/TURN", message: "the audit asked for changes: fix them in /w/TURN, then: rei-relay retake K; or, if the task left out part of the work, edit TASK.md and the audit judges again" });
  });

  it("in review, a TASK.md edited after the audit is a new contract: the audit judges again", () => {
    const meta = { ...WT, STEPS: REVIEW, WORKING: "/w/TURN" };
    const history = ["intake pass", "worktree pass", "verify pass", "audit fail"];
    const edited = run({ meta, task: READY_TASK, audit: "VERDICT: changes", history, files: { "AUDIT.md": 1, "TASK.md": 2 } });
    expect(stepOf(nextStep(edited))).toBe("audit");
    const passed = run({ meta, task: READY_TASK, audit: "VERDICT: pass", history: [...history.slice(0, 3), "audit pass"], files: { "AUDIT.md": 1, "TASK.md": 2 } });
    expect(stepOf(nextStep(passed))).toBe("audit");
    const before = run({ meta, task: READY_TASK, audit: "VERDICT: changes", history, files: { "TASK.md": 1, "AUDIT.md": 2 } });
    expect(nextStep(before).kind).toBe("stop");
  });

  it("in review, TASK.md stays yours to edit once the audit stopped it", () => {
    const meta = { ...WT, STEPS: REVIEW, WORKING: "/w/TURN" };
    const stopped = run({ meta, task: READY_TASK, audit: "VERDICT: changes", history: ["intake pass", "worktree pass", "verify pass", "audit fail"], files: { "TASK.md": 1, "AUDIT.md": 2 } });
    expect(editableDocs(stopped)).toContain("TASK.md");
    // With a plan, a new task means a new plan: that is a new run's business, not an edit here.
    expect(editableDocs(planned(["implement pass", "verify pass", "scope pass", "audit fail"], { audit: "VERDICT: changes" }))).not.toContain("TASK.md");
  });

  it("in review, checks the folder again from verify once it is taken again", () => {
    const base = { meta: { ...WT, STEPS: REVIEW }, task: READY_TASK };
    const asked = run({ ...base, history: ["intake pass", "worktree pass", "verify pass", "audit fail", "retake pass"] });
    expect(stepOf(nextStep(asked))).toBe("verify");
    const passed = run({ ...base, history: ["intake pass", "worktree pass", "verify pass", "audit pass", "retake pass", "verify pass"] });
    expect(stepOf(nextStep(passed))).toBe("audit");
  });
});

describe("nextStep: code that changed outside rei-relay", () => {
  it("checks it again, as after a fix: a change event voids verify, scope and the audit", () => {
    const s = planned(["implement pass", "verify pass", "scope pass", "audit pass", "change pass"]);
    expect(stepOf(nextStep(s))).toBe("verify");
  });
});

