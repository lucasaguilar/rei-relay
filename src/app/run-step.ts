// rei-relay step and rei-relay run: one step with its gate and its record, or the next steps one
// after another until a person is needed, a step fails or the run is done.

import { refusal } from "../domain/gates.js";
import { redoRefusal } from "../domain/redo.js";
import { nextStep } from "../domain/next-step.js";
import { isStepName } from "../domain/workflow.js";
import type { Outcome } from "../ports/index.js";
import type { RunStore } from "../ports/index.js";
import { Refusal, setting, type Context } from "./context.js";
import { withRunLock } from "./run-lock.js";
import { AGENT_LIMIT, limitProblem, VERIFY_LIMIT } from "../domain/limits.js";
import { putBackAside } from "./new-tests.js";
import { noticeOutsideChange, noticeOutsideEdits, recordDocsSeen } from "./tree.js";
import { STEPS } from "./steps.js";

export function findRun(ctx: Context, key: string): string {
  const dir = ctx.index.lookup(key);
  if (!dir) throw new Refusal(`no run named ${key} (start one with: rei-relay new ${key} ...)`);
  return dir;
}

/** Runs one step and records it. True when it passed; a Refusal when its gate said no, or the run is busy. */
export function runStep(ctx: Context, key: string, step: string): boolean {
  const run = ctx.openRun(findRun(ctx, key));
  if (!isStepName(step)) throw new Refusal(`step: unknown step '${step}'`);
  return withRunLock(ctx, run, key, `rei-relay step ${step}`, () => stepHeld(ctx, run, step));
}

// The step itself, for a caller that already holds the run.
function stepHeld(ctx: Context, run: RunStore, step: string): boolean {
  if (!isStepName(step)) throw new Refusal(`step: unknown step '${step}'`);
  // A mistyped limit is said before anything runs, not found out when an agent hangs.
  for (const l of [AGENT_LIMIT, VERIFY_LIMIT]) {
    const problem = limitProblem(l.name, setting(ctx, l.name));
    if (problem) throw new Refusal(problem);
  }
  // First of all: a change a killed check set aside goes back before anything reads the code.
  putBackAside(ctx, run);
  // Before the gate, so that code edited by hand since the last check voids it now.
  if (step !== "implement" && step !== "fix") noticeOutsideChange(ctx, run);
  noticeOutsideEdits(ctx, run);
  const why = refusal(step, run.snapshot(), { allowSelfAudit: setting(ctx, "RELAY_ALLOW_SELF_AUDIT") === "1" });
  if (why) throw refused(run, step, why);
  const start = ctx.clock.nowMs();
  let outcome;
  try {
    outcome = STEPS[step](ctx, run);
  } catch (e) {
    if (e instanceof Refusal) throw refused(run, step, e.message);
    throw e;
  }
  const { result, detail = "" } = outcome;
  const seconds = Math.floor((ctx.clock.nowMs() - start) / 1000);
  // steps.tsv is the run's history: the report and every gate read only this file.
  run.appendStep({ at: ctx.clock.nowIso(), step, result, seconds, detail });
  // intake writes TASK.md and plan PLAN.md: theirs to write. Any other step's agent that changed one
  // reached past its job (the run's folder is linked into the worktree): said, not taken in silently.
  if (step === "intake" || step === "plan") recordDocsSeen(run);
  else noticeOutsideEdits(ctx, run, `changed while ${step} ran, not by rei-relay`);
  ctx.output.out(`rei-relay: ${step} -> ${result} (${seconds}s)${detail ? ` - ${detail}` : ""}`);
  return result === "pass";
}

// A refused step never ran, so steps.tsv gets no line for it, and the page would still say "next:
// audit, run it". refused.txt says which step and why, with how many steps had run: once another
// runs, it is old news and the page stops showing it.
function refused(run: RunStore, step: string, message: string): Refusal {
  run.write("refused.txt", `${run.snapshot().steps.length}\t${step}\t${message.replace(/\s+/g, " ")}\n`);
  return new Refusal(message);
}

export type RunExit = 0 | 1 | 2;

/** Exit codes, for whoever calls it: 0 the run is done, 2 it waits for you, 1 a step failed. */
export function runUntilStop(ctx: Context, key: string, from?: string): RunExit {
  const dir = findRun(ctx, key);
  // Said before taking the run: a step that can't run again is the person's answer, not a failure.
  if (from !== undefined) {
    const why = redoRefusal(from, ctx.openRun(dir).snapshot(), { allowSelfAudit: setting(ctx, "RELAY_ALLOW_SELF_AUDIT") === "1" });
    if (why) throw new Refusal(`run --from: ${why}`);
  }
  // One hold for every step: between two of them, nothing else may slip in.
  return withRunLock(ctx, ctx.openRun(dir), key, "rei-relay run", () => untilStop(ctx, key, dir, from));
}

// Where a step's own output is, for a person to read when it didn't pass: an agent's errors, or
// what a check wrote. Only agent steps have a logs/<step>.err.
function outputOf(step: string): string {
  if (step === "verify") return "verify.log";
  if (step === "scope") return "changed-files.txt";
  if (step === "worktree") return "logs/worktree.out";
  return `logs/${step}.err`;
}

// <from>: a step to run first, again, whatever nextStep says; then on as usual. Recorded as its
// last step, so if it fails again the run stops there instead of running it a third time.
function untilStop(ctx: Context, key: string, dir: string, from?: string): RunExit {
  let last = "";
  let ran = 0;
  if (from !== undefined) {
    ran = 1;
    last = from;
    stepHeld(ctx, ctx.openRun(dir), from);
  }
  let outcome: Outcome;
  let message: string;
  let code: RunExit;
  for (;;) {
    // Each lap, before deciding: a run that looks done may hold code nobody checked.
    putBackAside(ctx, ctx.openRun(dir));
    noticeOutsideChange(ctx, ctx.openRun(dir));
    noticeOutsideEdits(ctx, ctx.openRun(dir));
    const next = nextStep(ctx.openRun(dir).snapshot());
    if (next.kind === "wait") [outcome, message, code] = ["waiting", `waiting for you: ${next.message}`, 2];
    else if (next.kind === "done") [outcome, message, code] = ["done", `done: ${next.message}`, 0];
    else if (next.kind === "stop") [outcome, message, code] = ["stopped", `stopped: ${next.message}`, 1];
    // A step that didn't pass comes back as the next step. Running it again would give the same
    // answer from the same files, so stop and say so; 'rei-relay run' again is the retry.
    else if (next.step === last) {
      [outcome, message, code] = ["stopped", `stopped: ${next.step} did not pass, see ${dir}/steps.tsv and ${outputOf(next.step)}; then: rei-relay run ${key}`, 1];
    } else {
      ran += 1;
      if (ran > 30) throw new Refusal("run: over 30 steps in one run, which no workflow needs");
      last = next.step;
      try {
        stepHeld(ctx, ctx.openRun(dir), next.step);
      } catch (e) {
        // A refusal ends the step, not the run: the next lap sees the same step and stops.
        if (!(e instanceof Refusal)) throw e;
        ctx.output.err(`rei-relay: ${e.message}`);
      }
      continue;
    }
    break;
  }
  ctx.output.out(`rei-relay: ${message}`);
  // Only after real work: a run with nothing to do answers at once, while you are still looking.
  if (ran > 0) ctx.notifier.notify(outcome, key, message);
  return code;
}
