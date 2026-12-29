// The code a check vouched for. verify and scope record a fingerprint of the change they saw
// (CHECKED_TREE: a hash of the full diff from the base, new files too, as the auditor reads it).
// The audit needs none of its own: it runs only on code verify passed, and the check before it
// makes sure that is still the code. Code that differs from it with no implement or fix in between was changed outside
// rei-relay, by hand in the worktree, and the checks no longer vouch for it.

import { createHash } from "node:crypto";
import { ignoredOf } from "../domain/agents.js";
import { CODE_CHANGES } from "../domain/history.js";
import type { RunStore } from "../ports/index.js";
import type { Context } from "./context.js";

/** A fingerprint of a text: a file as a page showed it, or the change as a check saw it. */
export const textHash = (text: string): string => createHash("sha1").update(text).digest("hex");

const CHECKS = ["verify", "scope", "audit"];

const lastIndexOf = (steps: readonly { step: string }[], names: readonly string[]): number => {
  for (let i = steps.length - 1; i >= 0; i--) if (names.includes((steps[i] as { step: string }).step)) return i;
  return -1;
};

/** The fingerprint of the change now, or undefined when the run has no worktree. */
export function treeNow(ctx: Context, run: RunStore): string | undefined {
  const meta = run.meta();
  const wt = meta.get("WORKTREE");
  if (!wt || !ctx.files.isDir(wt)) return undefined;
  return textHash(ctx.vcs.fullDiff(wt, meta.get("BASE_SHA") ?? "", ignoredOf(meta)));
}

/** True when the code differs from what the last check saw, and no step of the run changed it. */
export function changedSinceChecked(ctx: Context, run: RunStore): boolean {
  const checked = run.meta().get("CHECKED_TREE");
  if (!checked) return false;
  const steps = run.snapshot().steps;
  const lastCheck = lastIndexOf(steps, CHECKS);
  // An implement or fix since is the run's own change (the gates void the checks for it), and a
  // change record since means it was already noticed.
  if (lastIndexOf(steps, CODE_CHANGES) > lastCheck) return false;
  const now = treeNow(ctx, run);
  return now !== undefined && now !== checked;
}

/** Records a change made outside rei-relay, if there is one: the gates then void the checks. */
export function noticeOutsideChange(ctx: Context, run: RunStore): boolean {
  if (!changedSinceChecked(ctx, run)) return false;
  run.appendStep({ at: ctx.clock.nowIso(), step: "change", result: "pass", seconds: 0, detail: "the code changed outside rei-relay since it was checked" });
  return true;
}

/** What a check saw, recorded once it ran: pass or fail, it judged this code. */
export function recordChecked(ctx: Context, run: RunStore): void {
  const t = treeNow(ctx, run);
  if (t) run.appendMeta("CHECKED_TREE", t);
}
