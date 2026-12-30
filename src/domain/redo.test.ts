import { describe, expect, it } from "vitest";
import { READY_TASK, run } from "./__fixtures__/run.js";
import { redoable, redoRefusal } from "./redo.js";

const opts = { allowSelfAudit: false };
// rei-chat-secrets on 2026-12-30: the implementer was denied npm and stopped; scope found nothing changed.
const stuck = run({
  meta: { WORKTREE: "/wt" },
  task: READY_TASK,
  history: ["intake pass", "worktree pass", "analyze pass", "plan pass", "approve-plan pass", "implement pass", "verify pass", "scope fail nothing changed"],
  files: { "SOURCE.md": 1, "TASK.md": 2, "ANALYSIS.md": 3, "PLAN.md": 4, "approved/plan": 5 },
});

describe("which steps a person may run again, and go on from", () => {
  it("offers the steps that ran and whose gate lets them run now: implement again, after it changed nothing", () => {
    expect(redoable(stuck, opts)).toEqual(["analyze", "plan", "implement", "verify", "scope"]);
  });

  it("never intake (it would write over the TASK.md you edited) nor worktree (the run has one)", () => {
    expect(redoRefusal("intake", stuck, opts)).toMatch(/TASK\.md/);
    expect(redoRefusal("worktree", stuck, opts)).toMatch(/worktree/);
  });

  it("not a step that never ran: the run itself goes there", () => {
    expect(redoRefusal("audit", stuck, opts)).toMatch(/has not run yet/);
  });

  it("the step's own gate still decides: implement waits for an approved plan", () => {
    const unapproved = run({ ...{ meta: { WORKTREE: "/wt" }, task: READY_TASK }, history: ["intake pass", "worktree pass", "analyze pass", "plan pass", "implement pass"], files: { "TASK.md": 2, "ANALYSIS.md": 3, "PLAN.md": 4 } });
    expect(redoRefusal("implement", unapproved, opts)).toMatch(/not approved/);
    expect(redoable(unapproved, opts)).not.toContain("implement");
  });

  it("a name that is no step of this workflow", () => {
    expect(redoRefusal("approve-plan", stuck, opts)).toMatch(/not a step/);
  });
});
