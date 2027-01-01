// What a paired page may do: start 'rei-relay run', and approve what the run waits for. The same
// rules as the command line: a button offers only what nextStep says is next, and an approval
// still needs the run key typed by a person, on the very file they had in view.

import { editableDocs, nextStep } from "../domain/next-step.js";
import { redoable, redoRefusal } from "../domain/redo.js";
import type { Controls } from "../report/page.js";
import { gateFile, recordApproval } from "./commands.js";
import { Refusal, setting, type Context } from "./context.js";
import { busyMessage } from "../domain/run-lock.js";
import { holderOf, withRunLock } from "./run-lock.js";
import { findRun } from "./run-step.js";
import { retakeFolder, retakeOffered } from "./retake.js";
import { toDecide } from "./scope-actions.js";
import { noticeOutsideEdits, recordDocsSeen, textHash } from "./tree.js";

export { textHash } from "./tree.js";

type Offer = { readonly kind: "approve"; readonly gate: "task" | "plan" } | { readonly kind: "run" } | undefined;

function offer(ctx: Context, key: string): Offer {
  const next = nextStep(ctx.openRun(findRun(ctx, key)).snapshot());
  if (next.kind === "step") return { kind: "run" };
  if (next.kind === "wait" && next.reason !== "answer") return { kind: "approve", gate: next.reason };
  return undefined; // done, stopped, or waiting for answers you write in TASK.md
}

/** A pasted document, not a codebase: past this it is the wrong thing pasted. */
const MAX_DOC_CHARS = 200_000;

/**
 * What you may edit now, from a page: the document a gate waits on you for (TASK.md to approve it
 * or to answer the analysis, PLAN.md to approve it) and your notes. Never what an agent or a check
 * wrote: AUDIT.md, IMPLEMENT.md, verify.log, steps.tsv are evidence, and evidence isn't edited.
 */
export function editableFiles(ctx: Context, key: string): string[] {
  return editableDocs(ctx.openRun(findRun(ctx, key)).snapshot());
}

/** Saves a document edited in a paired page, if it is <file> as the page showed it. */
export function saveFromPage(ctx: Context, key: string, file: string, text: string, hash: string): string {
  if (!editableFiles(ctx, key).includes(file)) throw new Refusal(`${file} is not yours to edit now`);
  if (text.length > MAX_DOC_CHARS) throw new Refusal(`${file} would be over ${MAX_DOC_CHARS} characters`);
  const run = ctx.openRun(findRun(ctx, key));
  // Held while it writes: no step may read half of it, nor start from the old one.
  return withRunLock(ctx, run, key, "an edit from a page", () => {
    if (textHash(run.read(file) ?? "") !== hash) {
      throw new Refusal(`${file} changed since this page showed it: reload, and edit the new one`);
    }
    // An outside edit the page didn't show, if any, goes in the history before this one.
    noticeOutsideEdits(ctx, run);
    run.write(file, text.endsWith("\n") ? text : `${text}\n`);
    recordDocsSeen(run);
    // In the history, so a TASK.md or PLAN.md that a person changed says so.
    const what = file.replace(/\.md$/, "").toLowerCase();
    run.appendStep({ at: ctx.clock.nowIso(), step: `edit-${what}`, result: "pass", seconds: 0, detail: "by hand, in a paired browser" });
    return `${file} saved`;
  });
}

/** The buttons a run's page shows, for a browser that is (or isn't) paired. */
export function controlsFor(ctx: Context, key: string, paired: boolean, startedHere: boolean): Controls {
  // Busy from anywhere: this page, a terminal, another serve. While it moves, nothing is offered.
  const running = startedHere || holderOf(ctx, ctx.openRun(findRun(ctx, key))) !== undefined;
  const o = offer(ctx, key);
  if (!paired || running) return { key, paired, running };
  const run = ctx.openRun(findRun(ctx, key));
  const editable = editableFiles(ctx, key).map((file) => ({ file, hash: textHash(run.read(file) ?? "") }));
  const redo = redoable(run.snapshot(), gateOptions(ctx));
  const scope = toDecide(run);
  const folder = retakeOffered(run.snapshot().steps) ? retakeFolder(run) : undefined;
  const common = { key, paired, running, editable, redo, scope, ...(folder ? { retake: folder } : {}) };
  if (!o) return common;
  if (o.kind === "run") return { ...common, canRun: true };
  return { ...common, approve: { gate: o.gate, hash: textHash(run.read(gateFile(run, o.gate)) ?? "") } };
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

const gateOptions = (ctx: Context) => ({ allowSelfAudit: setting(ctx, "RELAY_ALLOW_SELF_AUDIT") === "1" });

/**
 * Starts 'rei-relay run <key>' in the background, its output in the run's logs/run.log. With
 * <from>, 'run --from <from>': that step again, then on.
 */
export function startRun(ctx: Context, key: string, onExit: (code: number) => void, from?: string): string {
  const dir = findRun(ctx, key);
  // The child would refuse too, but only in logs/run.log: say it here, where the person clicked.
  const holder = holderOf(ctx, ctx.openRun(dir));
  if (holder) throw new Refusal(busyMessage(key, holder));
  if (from) {
    const why = redoRefusal(from, ctx.openRun(dir).snapshot(), gateOptions(ctx));
    if (why) throw new Refusal(why);
  } else if (offer(ctx, key)?.kind !== "run") throw new Refusal(`${key} has no step to run now`);
  const [program = "", ...args] = ctx.paths.self;
  const command = from ? ["run", key, "--from", from] : ["run", key];
  ctx.shell.start(program, [...args, ...command], ctx.openRun(dir).path("logs/run.log"), onExit);
  return `rei-relay ${command.join(" ")} started: its output goes to logs/run.log`;
}
