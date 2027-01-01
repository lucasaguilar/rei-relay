// The stage bar: every stage of the run's workflow, who is in charge of it, and where it stands.
// Pure, and it decides nothing: "where the run is" is nextStep's answer, so the bar shows what
// 'rei-relay run' would do. A stage after that point that had passed is one that runs again.

import { taskReady } from "../domain/agent-output.js";
import { AGENT_STEPS, agentOf } from "../domain/agents.js";
import { nextStep } from "../domain/next-step.js";
import { exists, type RunSnapshot } from "../domain/snapshot.js";
import { stepsOf } from "../domain/workflow.js";

export type StageState = "done" | "failed" | "running" | "waiting" | "next" | "stale" | "pending" | "skipped";

export interface Stage {
  /** A step's name, or approve-task / approve-plan. */
  readonly name: string;
  /** An agent's name, "relay" for rei-relay's own checks, or "you". */
  readonly who: string;
  readonly state: StageState;
  /** The last record's detail, for a stage that ran. */
  readonly detail: string;
}

function order(s: RunSnapshot): string[] {
  // The task approval is a stage only when the criteria were inferred: then it is yours to give.
  const askTask = exists(s, "approved/task") || (s.task !== undefined && !taskReady(s.task, false));
  return stepsOf(s.meta).flatMap((step) => {
    if (step === "intake" && askTask) return [step, "approve-task"];
    if (step === "plan") return [step, "approve-plan"];
    return [step];
  });
}

const whoOf = (s: RunSnapshot, name: string): string =>
  name.startsWith("approve-") ? "you" : (AGENT_STEPS as readonly string[]).includes(name) ? agentOf(s.meta, name) : "relay";

/** <busy>: something holds the run's lock now, so the next step is the one running. */
export function stages(s: RunSnapshot, busy: boolean): Stage[] {
  const next = nextStep(s);
  const names = order(s);
  const gate = next.kind === "wait" ? (next.reason === "answer" ? "analyze" : `approve-${next.reason}`) : undefined;
  const current = next.kind === "step" ? next.step : gate;
  const at = current === undefined ? names.length : names.indexOf(current);
  return names.map((name, i) => {
    const last = [...s.steps].reverse().find((r) => r.step === name);
    const detail = last?.detail ?? "";
    const who = whoOf(s, name);
    let state: StageState;
    if (name === current) {
      if (next.kind === "wait") state = "waiting";
      else if (busy) state = "running";
      else state = last && last.result !== "pass" ? "failed" : "next";
    } else if (!last) {
      // A fix nobody needed, once the run is done or past the audit.
      state = name === "fix" && (next.kind === "done" || i < at) ? "skipped" : "pending";
    } else if (last.result !== "pass") {
      state = "failed";
    } else {
      // A fix runs once, after the audit, and is never run again: it stays done while the checks
      // after it run again on the fixed code.
      state = i > at && name !== "fix" ? "stale" : "done";
    }
    // The step running again isn't what its last run said: that failure is history until it ends.
    return { name, who, state, detail: state === "running" ? "" : detail };
  });
}
