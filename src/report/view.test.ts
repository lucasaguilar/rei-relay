import { describe, expect, it } from "vitest";
import { READY_TASK, REVIEW, run } from "../domain/__fixtures__/run.js";
import { text } from "./text.js";
import { approvals, auditRows, rows, stateOf, verdict } from "./view.js";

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

  it("is not done when a check failed after the audit: that failure is the news", () => {
    const s = full(["implement pass", "verify pass", "scope pass", "audit pass", "scope fail"]);
    expect(stateOf(s, en)).toEqual(["bad", en.state.failed("scope fail", "")]);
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
  it("count your approvals, not your edits, though both are yours", () => {
    const rs = rows(run({ history: ["edit-plan pass", "approve-plan pass", "edit-notes pass"] }));
    expect(rs.map((r) => r.actor)).toEqual(["you", "you", "you"]);
    expect(approvals(rs)).toBe(1);
  });

  it("names who did each step and marks a step that ran again later", () => {
    const rs = rows(run({ meta: { AGENT_PLAN: "mock" }, history: ["plan fail", "approve-plan pass", "verify pass", "plan pass"] }));
    expect(rs.map((r) => r.actor)).toEqual(["mock", "you", "relay", "mock"]);
    expect(rs.map((r) => r.supersededBy !== undefined)).toEqual([true, false, false, false]);
  });
});

// Each auditor writes its per-criterion results its own way: REI a table, Claude a table one day
// and a list the next. The page must read them all, or it says "not in the audit" for a criterion
// the auditor did judge.
describe("auditRows", () => {
  const met = (audit: string) => Object.fromEntries(Object.entries(auditRows(audit)).map(([n, r]) => [n, verdict(r.met, text("en"))[0]]));

  it("reads REI's table", () => {
    expect(met("| Criterion | Met | Evidence |\n|---|---|---|\n| AC1 | yes | a.test.ts |\n| AC2 | no | missing |")).toEqual({ 1: "ok", 2: "bad" });
  });

  it("reads a table that marks them with emoji", () => {
    expect(met("| **AC1** prints it | ✅ | main.ts:72 |\n| **AC2** -v | ❌ | none |")).toEqual({ 1: "ok", 2: "bad" });
  });

  it("reads a list, the way Claude also writes them", () => {
    const audit = "- **AC1 (met):** prints it. **Test:** x\n- **AC2 (not met):** no -v\n- **AC3 (partly met):** only from src\n- AC4: yes, help lists it";
    expect(met(audit)).toEqual({ 1: "ok", 2: "bad", 3: "warn", 4: "ok" });
  });

  // A run in Spanish asks auditors to keep yes/partly/no, but one may translate them anyway.
  it("reads the marks in Spanish too", () => {
    const audit = "AC1: sí, main.ts:72\nAC2: no, falta\nAC3: parcialmente, solo src\n- **AC4 (no cumple):** nada\n- **AC5 (cumple):** ok\nAC6: parcial, x";
    expect(met(audit)).toEqual({ 1: "ok", 2: "bad", 3: "warn", 4: "bad", 5: "ok", 6: "warn" });
  });

  it("keeps what the auditor said as the evidence", () => {
    expect(auditRows("- **AC1 (met):** prints it, see main.ts:72")[1]?.where).toBe("prints it, see main.ts:72");
  });
});
