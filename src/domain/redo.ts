// Running a step again, and going on from it: what a person does when a step's answer is wrong for
// a reason outside it (an agent was denied a command, a verify command was fixed by hand). The
// step's own gate still decides; this only says which steps may be started over at all.

import { refusal, type GateOptions } from "./gates.js";
import type { RunSnapshot } from "./snapshot.js";
import { isStepName, stepsOf } from "./workflow.js";

// Steps that are never run again from here, and why: said, not hidden, when someone asks.
const NEVER: Record<string, string> = {
  intake: "intake is not run again from here: it would write over the TASK.md you edited. Start a new run for another task",
  worktree: "worktree is not run again: the run has its worktree",
};

/** Why <step> can't be run again now, or undefined when it can. */
export function redoRefusal(step: string, s: RunSnapshot, options: GateOptions): string | undefined {
  if (!isStepName(step) || !stepsOf(s.meta).includes(step)) {
    return `${step} is not a step of this run's workflow: ${stepsOf(s.meta).join(" ")}`;
  }
  const never = NEVER[step];
  if (never) return never;
  const key = s.meta.get("KEY") ?? s.key;
  if (!s.steps.some((r) => r.step === step)) return `${step} has not run yet: 'rei-relay run ${key}' gets there`;
  return refusal(step, s, options);
}

/** The steps that may run again now, in the workflow's order. */
export function redoable(s: RunSnapshot, options: GateOptions): string[] {
  return stepsOf(s.meta).filter((step) => redoRefusal(step, s, options) === undefined);
}
