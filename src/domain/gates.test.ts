import { describe, expect, it } from "vitest";
import { READY_TASK, REVIEW, run } from "./__fixtures__/run.js";
import { diffTooBig, refusal } from "./gates.js";

const OPTS = { allowSelfAudit: false };
const WT = { WORKTREE: "/wt" };

describe("refusal", () => {
  it("refuses a step outside the run's workflow", () => {
    const s = run({ meta: { ...WT, WORKFLOW: "review", STEPS: REVIEW } });
    expect(refusal("plan", s, OPTS)).toBe("plan is not a step of the review workflow: intake worktree verify audit");
  });

  it("refuses every step but intake and worktree before there is a worktree", () => {
    expect(refusal("verify", run(), OPTS)).toMatch(/^no worktree yet/);
    expect(refusal("intake", run({ files: { "SOURCE.md": 1 } }), OPTS)).toBeUndefined();
  });

  it("refuses intake without a source, and an empty one", () => {
    expect(refusal("intake", run(), OPTS)).toBe("SOURCE.md is missing: run the step that writes it first");
    expect(refusal("intake", run({ files: { "SOURCE.md": [1, 0] } }), OPTS)).toMatch(/missing/);
  });

  it("refuses a worktree for a task nobody approved, and a second worktree", () => {
    expect(refusal("worktree", run({ task: "STATUS: draft" }), OPTS)).toMatch(/^the task is not approved/);
    expect(refusal("worktree", run({ task: READY_TASK, meta: WT }), OPTS)).toBe("this run already has a worktree: /wt");
    expect(refusal("worktree", run({ task: READY_TASK }), OPTS)).toBeUndefined();
  });

  it("refuses a plan before a passing analysis, but not in a workflow without one", () => {
    const s = run({ meta: WT, history: ["analyze blocked"], files: { "ANALYSIS.md": 1 } });
    expect(refusal("plan", s, OPTS)).toBe("the analysis is not ready");
    expect(refusal("plan", run({ meta: { ...WT, STEPS: "intake worktree plan implement verify scope audit" } }), OPTS)).toBeUndefined();
  });

  it("refuses to implement a plan nobody approved, or one edited since", () => {
    expect(refusal("implement", run({ meta: WT }), OPTS)).toBe("the plan is not approved: 'rei-relay approve K plan'");
    const taskEdited = run({ meta: WT, files: { "PLAN.md": 1, "approved/plan": 2, "TASK.md": 3 } });
    expect(refusal("implement", taskEdited, OPTS)).toMatch(/^TASK.md changed after the plan was approved/);
    const planEdited = run({ meta: WT, files: { "TASK.md": 1, "approved/plan": 2, "PLAN.md": 3 } });
    expect(refusal("implement", planEdited, OPTS)).toMatch(/^PLAN.md changed after it was approved/);
    const fine = run({ meta: WT, files: { "TASK.md": 1, "PLAN.md": 2, "approved/plan": 3 } });
    expect(refusal("implement", fine, OPTS)).toBeUndefined();
  });

  it("refuses an audit on stale checks", () => {
    const meta = { ...WT, AGENT_IMPLEMENT: "claude", AGENT_AUDIT: "rei" };
    expect(refusal("audit", run({ meta, history: ["implement pass", "verify pass", "fix pass"] }), OPTS)).toMatch(/^verify has not passed/);
    // A verify that fails again on the same code takes its earlier pass with it.
    expect(refusal("audit", run({ meta, history: ["implement pass", "verify pass", "scope pass", "verify fail"] }), OPTS)).toMatch(/^verify has not passed/);
    expect(refusal("audit", run({ meta, history: ["implement pass", "verify pass"] }), OPTS)).toMatch(/^scope has not passed/);
    expect(refusal("audit", run({ meta, history: ["implement pass", "verify pass", "scope pass"] }), OPTS)).toBeUndefined();
  });

  it("refuses an agent auditing its own work, unless allowed", () => {
    const meta = { ...WT, AGENT_IMPLEMENT: "rei", AGENT_AUDIT: "rei" };
    const s = run({ meta, history: ["implement pass", "verify pass", "scope pass"] });
    expect(refusal("audit", s, OPTS)).toMatch(/^rei did implement and would audit it too/);
    expect(refusal("audit", s, { allowSelfAudit: true })).toBeUndefined();
    expect(refusal("audit", run({ ...{ history: ["implement pass", "verify pass", "scope pass"] }, meta: { ...meta, SELF_AUDIT: "allowed" } }), OPTS)).toBeUndefined();
  });

  it("allows one fix, only after an audit asked for changes", () => {
    const meta = WT;
    expect(refusal("fix", run({ meta, audit: "VERDICT: pass" }), OPTS)).toBe("the last audit did not ask for changes");
    expect(refusal("fix", run({ meta, audit: "VERDICT: changes" }), OPTS)).toBeUndefined();
    expect(refusal("fix", run({ meta, audit: "VERDICT: changes", history: ["fix pass"] }), OPTS)).toBe(
      "fix already ran once: review AUDIT.md yourself",
    );
  });
});

describe("diffTooBig", () => {
  it("says so only past the limit", () => {
    expect(diffTooBig(100, 100)).toBeUndefined();
    expect(diffTooBig(101, 100)).toMatch(/^the diff is 101 chars, over 100/);
  });
});
