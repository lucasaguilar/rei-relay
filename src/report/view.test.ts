import { describe, expect, it } from "vitest";
import { READY_TASK, REVIEW, run } from "../domain/__fixtures__/run.js";
import { text } from "./text.js";
import { rows, stateOf } from "./view.js";

const en = text("en");
const WT = { WORKTREE: "/wt" };
const full = (history: string[]) =>
  run({
    meta: WT,
    task: READY_TASK,
    history: ["intake pass", "worktree pass", "analyze pass", "plan pass", "approve-plan pass", ...history],
    files: { "TASK.md": 1, "ANALYSIS.md": 2, "PLAN.md": 3, "approved/plan": 4 },
  });

// The page's state line says what 'rei-relay run' would do: both come from domain/next-step.ts.
describe("stateOf", () => {
  it("is done when the audit passed after the last code change", () => {
    expect(stateOf(full(["implement pass", "verify pass", "scope pass", "audit pass"]), en)).toEqual(["ok", en.state.done]);
  });

  it("is done for a review once its audit passed, though nothing was implemented", () => {
    const s = run({ meta: { ...WT, STEPS: REVIEW }, task: READY_TASK, history: ["intake pass", "worktree pass", "verify pass", "audit pass"] });
    expect(stateOf(s, en)).toEqual(["ok", en.state.doneReview]);
  });

  it("is not done when a check ran again after the audit: the audit has to judge again", () => {
    const s = full(["implement pass", "verify pass", "scope pass", "audit pass", "scope fail"]);
    expect(stateOf(s, en)).toEqual(["warn", en.state.next("audit", "rei-relay run K")]);
  });

  it("names the failure, not the rerun, when the next step is one that failed", () => {
    const s = full(["implement pass", "verify fail"]);
    expect(stateOf(s, en)).toEqual(["bad", en.state.failed("verify fail", "")]);
  });

  it("waits for the plan approval, in the page's language", () => {
    const es = text("es");
    const s = run({ meta: WT, task: READY_TASK, history: ["intake pass", "worktree pass", "analyze pass", "plan pass"], files: { "TASK.md": 1, "ANALYSIS.md": 2, "PLAN.md": 3 } });
    expect(stateOf(s, es)).toEqual(["warn", es.state.approvePlan]);
  });
});

describe("rows", () => {
  it("names who did each step and marks a step that ran again later", () => {
    const rs = rows(run({ meta: { AGENT_PLAN: "mock" }, history: ["plan fail", "approve-plan pass", "verify pass", "plan pass"] }));
    expect(rs.map((r) => r.actor)).toEqual(["mock", "you", "relay", "mock"]);
    expect(rs.map((r) => r.supersededBy !== undefined)).toEqual([true, false, false, false]);
  });
});
