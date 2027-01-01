// Questions about a run's history (steps.tsv), on which every gate rests. A check only vouches for
// the code it saw: verify from before a fix says nothing about the fixed code. So the gates don't
// ask "did verify pass?" but "did verify pass after the last implement or fix?".

import type { StepRecord } from "./run-files.js";

/**
 * What changes the code a check vouches for: the agents' implement and fix, and "change", the
 * record rei-relay writes when it finds the code different from what the last check saw (a file
 * edited by hand in the worktree), and "retake", a review's folder taken again after someone fixed
 * it there. After any of them, verify, scope and the audit count for nothing.
 */
export const CODE_CHANGES: readonly string[] = ["implement", "fix", "change", "retake"];

/** The result of the step's last run, or undefined when it never ran. */
export function lastResult(steps: readonly StepRecord[], step: string): string | undefined {
  let result: string | undefined;
  for (const record of steps) if (record.step === step) result = record.result;
  return result;
}

/** Position (1-based) of the last record matching, or 0. */
function lastIndex(steps: readonly StepRecord[], match: (record: StepRecord) => boolean): number {
  let index = 0;
  steps.forEach((record, i) => {
    if (match(record)) index = i + 1;
  });
  return index;
}

/**
 * True when <step>'s last run passed and came after every run of the <since> steps. The last run,
 * not the last pass: a check that fails later on the same code voids its earlier pass, because
 * something the history can't see changed (a file edited by hand, a flaky test).
 */
export function passedSince(steps: readonly StepRecord[], step: string, since: readonly string[]): boolean {
  const ran = lastIndex(steps, (r) => r.step === step);
  const changed = lastIndex(steps, (r) => since.includes(r.step));
  return ran > changed && steps[ran - 1]?.result === "pass";
}

/** True when <step> ran, pass or fail, after every run of the <since> steps. */
export function ranSince(steps: readonly StepRecord[], step: string, since: readonly string[]): boolean {
  const ran = lastIndex(steps, (r) => r.step === step);
  const changed = lastIndex(steps, (r) => since.includes(r.step));
  return ran > changed;
}
