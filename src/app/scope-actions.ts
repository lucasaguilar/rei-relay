// A person's answer to a scope that failed, file by file: accept it with a reason, or revert it
// to the base. Both from a paired page or from a terminal, never from an agent: whether a file
// belongs in the change is the person's call, like an approval.

import { planFiles } from "../domain/agent-output.js";
import { lastResult } from "../domain/history.js";
import { ACCEPT_STEP, acceptDetail, acceptedOutside } from "../domain/scope-decisions.js";
import type { RunStore } from "../ports/index.js";
import { Refusal, type Context } from "./context.js";
import { withRunLock } from "./run-lock.js";
import { findRun } from "./run-step.js";

/** The files the last scope found outside the plan that nobody has accepted yet. */
export function toDecide(run: RunStore): string[] {
  const s = run.snapshot();
  if (lastResult(s.steps, "scope") !== "fail") return [];
  const planned = new Set(planFiles(run.read("PLAN.md") ?? ""));
  const accepted = acceptedOutside(s.steps);
  return (run.read("changed-files.txt") ?? "").split("\n").filter((f) => f && !planned.has(f) && !accepted.has(f));
}

function decided(ctx: Context, key: string, file: string, work: (run: RunStore) => string): string {
  const run = ctx.openRun(findRun(ctx, key));
  return withRunLock(ctx, run, key, `a scope decision on ${file}`, () => {
    if (!toDecide(run).includes(file)) throw new Refusal(`${file} is not outside the plan waiting for a decision in ${key}`);
    return work(run);
  });
}

/** Lets <file> into the change with <reason>: scope counts it as planned, the auditor reads why. */
export function acceptOutside(ctx: Context, key: string, file: string, reason: string, how: string): string {
  if (!reason.trim()) throw new Refusal("say why you accept it: the auditor and the history read the reason");
  return decided(ctx, key, file, (run) => {
    run.appendStep({ at: ctx.clock.nowIso(), step: ACCEPT_STEP, result: "pass", seconds: 0, detail: acceptDetail(file, reason) });
    return `${file} accepted (${how}); run the next steps to check scope again`;
  });
}

/** Puts <file> back as the base has it, keeping the change's copy in the run: verify runs again. */
export function revertOutside(ctx: Context, key: string, file: string, how: string): string {
  return decided(ctx, key, file, (run) => {
    const meta = run.meta();
    const wt = meta.get("WORKTREE") ?? "";
    if (!wt || !ctx.files.isDir(wt)) throw new Refusal(`${key} has no worktree to revert ${file} in`);
    const kept = `reverted/${run.snapshot().steps.length}`;
    ctx.vcs.setAside(wt, meta.get("BASE_SHA") ?? "", [file], run.path(kept));
    // A change to the code like any other: the checks no longer vouch for it.
    run.appendStep({ at: ctx.clock.nowIso(), step: "change", result: "pass", seconds: 0, detail: `${file} reverted to the base (${how}); the change's copy is in ${kept}` });
    return `${file} reverted; run the next steps to check it again`;
  });
}

/** The same, at a terminal: a person there, typing the command. */
export function decideAtTerminal(ctx: Context, what: "accept" | "revert", key: string, file: string, reason = ""): void {
  if (!ctx.approver.hasTerminal()) {
    throw new Refusal(`${what === "accept" ? "accept-scope" : "revert"} needs a person at a terminal: run it yourself in one (an agent can't decide scope)`);
  }
  const how = "by hand, at a terminal";
  ctx.output.out(`rei-relay: ${what === "accept" ? acceptOutside(ctx, key, file, reason, how) : revertOutside(ctx, key, file, how)}`);
}
