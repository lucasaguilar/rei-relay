// What a paired page may do: start 'rei-relay run', and approve what the run waits for. The same
// rules as the command line: a button offers only what nextStep says is next, and an approval
// still needs the run key typed by a person, on the very file they had in view.

import { createHash } from "node:crypto";
import { nextStep } from "../domain/next-step.js";
import type { Controls } from "../report/page.js";
import { gateFile, recordApproval } from "./commands.js";
import { Refusal, type Context } from "./context.js";
import { busyMessage } from "../domain/run-lock.js";
import { holderOf } from "./run-lock.js";
import { findRun } from "./run-step.js";

/** A fingerprint of what a file said, so an approval can name the version the person read. */
export const textHash = (text: string): string => createHash("sha1").update(text).digest("hex");

type Offer = { readonly kind: "approve"; readonly gate: "task" | "plan" } | { readonly kind: "run" } | undefined;

function offer(ctx: Context, key: string): Offer {
  const next = nextStep(ctx.openRun(findRun(ctx, key)).snapshot());
  if (next.kind === "step") return { kind: "run" };
  if (next.kind === "wait" && next.reason !== "answer") return { kind: "approve", gate: next.reason };
  return undefined; // done, stopped, or waiting for answers you write in TASK.md
}

/** The buttons a run's page shows, for a browser that is (or isn't) paired. */
export function controlsFor(ctx: Context, key: string, paired: boolean, startedHere: boolean): Controls {
  // Busy from anywhere: this page, a terminal, another serve. While it moves, nothing is offered.
  const running = startedHere || holderOf(ctx, ctx.openRun(findRun(ctx, key))) !== undefined;
  const o = offer(ctx, key);
  if (!paired || running || !o) return { key, paired, running };
  if (o.kind === "run") return { key, paired, running, canRun: true };
  const run = ctx.openRun(findRun(ctx, key));
  return { key, paired, running, approve: { gate: o.gate, hash: textHash(run.read(gateFile(run, o.gate)) ?? "") } };
}

/** An approval from a paired page. <typed> is what the person typed; <hash>, the file they saw. */
export function approveFromPage(ctx: Context, key: string, gate: string, typed: string, hash: string): string {
  const o = offer(ctx, key);
  if (o?.kind !== "approve" || o.gate !== gate) throw new Refusal(`${key} is not waiting for the ${gate} approval`);
  const run = ctx.openRun(findRun(ctx, key));
  const file = gateFile(run, gate);
  if (typed !== key) throw new Refusal(`'${typed}' is not ${key}, nothing approved`);
  if (textHash(run.read(file) ?? "") !== hash) {
    throw new Refusal(`${file} changed since this page showed it: reload, read it again, then approve`);
  }
  recordApproval(ctx, run, gate, "by hand, in a paired browser");
  return `${gate} approved`;
}

/** Starts 'rei-relay run <key>' in the background, its output in the run's logs/run.log. */
export function startRun(ctx: Context, key: string, onExit: (code: number) => void): string {
  const dir = findRun(ctx, key);
  // The child would refuse too, but only in logs/run.log: say it here, where the person clicked.
  const holder = holderOf(ctx, ctx.openRun(dir));
  if (holder) throw new Refusal(busyMessage(key, holder));
  if (offer(ctx, key)?.kind !== "run") throw new Refusal(`${key} has no step to run now`);
  const [program = "", ...args] = ctx.paths.self;
  ctx.shell.start(program, [...args, "run", key], ctx.openRun(dir).path("logs/run.log"), onExit);
  return `rei-relay run ${key} started: its output goes to logs/run.log`;
}
