// A review judges one fixed take of a folder. When the person fixes what the audit found, in their
// own worktree, the run takes the folder again: a new snapshot, the run's copy moved to it, and a
// "retake" in the history, which voids verify and the audit like any code change. One run then
// holds every round of the review, instead of a new run per fix.

import type { RunStore } from "../ports/index.js";
import { Refusal, type Context } from "./context.js";
import { withRunLock } from "./run-lock.js";
import { findRun } from "./run-step.js";

export const RETAKE_STEP = "retake";

/** The folder a review run takes its work from, or undefined for a run that implements. */
export const retakeFolder = (run: RunStore): string | undefined => run.meta().get("WORKING") || undefined;

const short = (sha: string): string => sha.slice(0, 7);

const CHECKS = ["verify", "audit"];

/**
 * Offered once verify or the audit judged a take. Before that there is nothing to take again for:
 * the worktree step takes the folder as it is when the copy is made.
 */
export const retakeOffered = (steps: readonly { step: string }[]): boolean => steps.some((s) => CHECKS.includes(s.step));

/** Takes the reviewed folder again, as it is now. <how> says who asked, for the history. */
export function retake(ctx: Context, key: string, how: string): string {
  const run = ctx.openRun(findRun(ctx, key));
  const folder = retakeFolder(run);
  if (!folder) throw new Refusal(`${key} doesn't review a folder's work: only a review started from a folder is taken again`);
  return withRunLock(ctx, run, key, `taking ${folder} again`, () => {
    if (!ctx.files.isDir(folder)) throw new Refusal(`${folder} is not there any more`);
    const meta = run.meta();
    const before = meta.get("BRANCH") ?? "";
    const now = ctx.vcs.snapshot(folder, `refs/rei-relay/${key}`, before);
    if (!now) throw new Refusal(`could not take ${folder} as it is now`);
    if (now === before) throw new Refusal(`nothing changed in ${folder} since it was taken: the checks still judge it as it is`);
    const wt = meta.get("WORKTREE");
    if (wt && ctx.files.isDir(wt)) {
      if (!ctx.vcs.checkoutDetached(wt, now, run.path("logs/retake.out"))) {
        throw new Refusal("could not move the run's copy to the new take, see logs/retake.out");
      }
      run.appendMeta("BRANCH_SHA", now);
      // The base may have moved, and the folder merged it: the audit then judges only the work.
      run.appendMeta("BASE_SHA", ctx.vcs.mergeBase(meta.get("REPO") ?? "", meta.get("BASE") ?? "", now));
    }
    run.appendMeta("BRANCH", now);
    run.appendStep({ at: ctx.clock.nowIso(), step: RETAKE_STEP, result: "pass", seconds: 0, detail: `${folder} taken again (${how}): ${short(before)} → ${short(now)}` });
    return `${folder} taken again; run the next steps to check it`;
  });
}
