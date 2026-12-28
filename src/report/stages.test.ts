import { describe, expect, it } from "vitest";
import { DRAFT_TASK, QUICK, READY_TASK, REVIEW, run } from "../domain/__fixtures__/run.js";
import { stages } from "./stages.js";

const WT = { WORKTREE: "/wt", STEPS: QUICK };
const quick = (history: string[], files = {}, task = READY_TASK) =>
  run({ meta: WT, task, history: ["intake pass", "worktree pass", ...history], files: { "TASK.md": 1, ...files } });
const view = (s: ReturnType<typeof run>, busy = false) => stages(s, busy).map((x) => `${x.name}:${x.state}`);

describe("stages", () => {
  it("are the workflow's steps with the approvals in between, and who does each", () => {
    const s = stages(run({ meta: { ...WT, AGENT_PLAN: "opencode" }, task: DRAFT_TASK, history: ["intake pass"], files: { "TASK.md": 1 } }), false);
    expect(s.map((x) => x.name)).toEqual(["intake", "approve-task", "worktree", "plan", "approve-plan", "implement", "verify", "scope", "audit", "fix"]);
    expect(s.map((x) => x.who)).toEqual(["rei", "you", "relay", "opencode", "you", "claude", "relay", "relay", "rei", "claude"]);
  });

  it("leave the task approval out when the criteria came from the source", () => {
    expect(stages(quick([]), false).map((x) => x.name)).not.toContain("approve-task");
  });

  it("wait on you at the gate the run waits for", () => {
    const s = quick(["plan pass"], { "PLAN.md": 2 });
    expect(view(s).slice(0, 5)).toEqual(["intake:done", "worktree:done", "plan:done", "approve-plan:waiting", "implement:pending"]);
  });

  it("show the step that runs now, while the run is busy", () => {
    const s = quick(["plan pass", "approve-plan pass"], { "PLAN.md": 2, "approved/plan": 3 });
    expect(view(s, true)).toContain("implement:running");
    expect(view(s, false)).toContain("implement:next");
  });

  it("mark a check that passed before a fix as one that runs again", () => {
    const s = quick(["plan pass", "approve-plan pass", "implement pass", "verify pass", "scope pass", "audit fail", "fix pass"],
      { "PLAN.md": 2, "approved/plan": 3 });
    expect(view(s)).toEqual(expect.arrayContaining(["fix:done", "verify:next", "scope:stale", "audit:failed"]));
  });

  it("are all done when the run is, with no fix needed", () => {
    const s = quick(["plan pass", "approve-plan pass", "implement pass", "verify pass", "scope pass", "audit pass"],
      { "PLAN.md": 2, "approved/plan": 3 });
    expect(view(s)).toEqual(["intake:done", "worktree:done", "plan:done", "approve-plan:done", "implement:done",
      "verify:done", "scope:done", "audit:done", "fix:skipped"]);
  });

  it("follow a review's own steps", () => {
    const s = run({ meta: { ...WT, STEPS: REVIEW }, task: READY_TASK, history: ["intake pass", "worktree pass", "verify fail"] });
    expect(view(s)).toEqual(["intake:done", "worktree:done", "verify:failed", "audit:pending"]);
  });
});
