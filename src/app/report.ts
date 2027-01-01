// The report, for both ways of looking at it: 'rei-relay report' writes static pages next to the
// runs, 'rei-relay serve' answers with the same pages. Read-only: it never runs a step or
// changes a run, beyond writing report.html.

import { basename, join } from "node:path";
import { indexPage as renderIndex } from "../report/index-page.js";
import type { Controls, Links, NewRunForm } from "../report/page.js";
import { LOG_NAME } from "../report/logs.js";
import { logPage as renderLog, runPage as renderRun } from "../report/run-page.js";
import { text } from "../report/text.js";
import type { RunSource } from "../report/view.js";
import { Refusal, type Context } from "./context.js";
import { holderOf } from "./run-lock.js";
import { changedSinceChecked, docsEditedOutside } from "./tree.js";

// Read from git when the page is drawn, not rebuilt from a naming rule: a review works on a branch
// it was given, and a worktree can be removed by hand.
function whereOf(ctx: Context, worktree: string | undefined): RunSource["where"] {
  if (!worktree) return undefined;
  if (!ctx.files.isDir(worktree)) return { worktree, gone: true };
  const branch = ctx.vcs.currentBranch(worktree);
  return { worktree, branch: branch === "HEAD" ? undefined : branch };
}
import { findRun } from "./run-step.js";
import { retakeFolder, retakeOffered } from "./retake.js";
import type { RunStore } from "../ports/index.js";

/** Where your agent works: a review's own folder, where its fixes go (the run's copy is replaced
 *  whole at every take); else the run's worktree once there is one; else the repo. */
export function agentFolder(meta: ReadonlyMap<string, string>, isDir: (d: string) => boolean): string {
  const working = meta.get("WORKING");
  if (working && isDir(working)) return working;
  const wt = meta.get("WORKTREE");
  return wt && isDir(wt) ? wt : working || meta.get("REPO") || "";
}

// It sees the
// evidence as .hub/runs/<run>/ when that folder's .hub link leads to this very run (wt-bro links it
// into every checkout); else it is given the whole path.
function agentOf(ctx: Context, dir: string, meta: ReadonlyMap<string, string>): RunSource["agent"] {
  const repo = meta.get("REPO") ?? "";
  const folder = agentFolder(meta, (d) => ctx.files.isDir(d));
  if (!folder) return undefined;
  const viaHub = ctx.files.read(join(folder, ".hub", "runs", basename(dir), "meta")) === ctx.files.read(join(dir, "meta"));
  return { dir: folder, repo, viaHub, evidence: viaHub ? `.hub/runs/${basename(dir)}/` : `${dir}/` };
}

// Once a check judged the take, a fix in the folder is news: until it is taken again, redoing a
// check judges the old take. Not while a step runs: a retake may be moving the take.
function folderChanged(ctx: Context, run: RunStore, busy: boolean): string | undefined {
  const folder = retakeFolder(run);
  const take = run.meta().get("BRANCH");
  if (!folder || !take || busy || !retakeOffered(run.snapshot().steps) || !ctx.files.isDir(folder)) return undefined;
  return ctx.vcs.changedSince(folder, take) ? folder : undefined;
}

function source(ctx: Context, dir: string): RunSource {
  const run = ctx.openRun(dir);
  const busy = holderOf(ctx, run) !== undefined;
  return {
    dir, snapshot: run.snapshot(), read: (f) => run.read(f) ?? "", files: ctx.files.list(dir),
    logs: ctx.files.list(join(dir, "logs")).filter((n) => LOG_NAME.test(n)), busy,
    unchecked: changedSinceChecked(ctx, run),
    editedOutside: docsEditedOutside(run),
    where: whereOf(ctx, run.meta().get("WORKTREE")),
    agent: agentOf(ctx, dir, run.meta()),
    folderChanged: folderChanged(ctx, run, busy),
  };
}

const fileLinks: Links = {
  live: false, run: (_key, dir) => `file://${join(dir, "report.html")}`, index: () => undefined,
  log: (_key, dir, name) => `file://${join(dir, "logs", name)}`,
};
export const serverLinks: Links = {
  live: true, run: (key) => `/run/${encodeURIComponent(key)}`, index: () => "/",
  log: (key, _dir, name) => `/run/${encodeURIComponent(key)}/log/${encodeURIComponent(name)}`,
};

/** The page of the run named <key>; a Refusal if there is none. */
export const runPage = (ctx: Context, key: string, lang: string, links: Links = serverLinks, controls?: Controls): string =>
  renderRun(source(ctx, findRun(ctx, key)), text(lang), links, controls);

/** One log of the run named <key>, whole; a Refusal if the run or the log isn't there. */
export function logPage(ctx: Context, key: string, name: string, lang: string): string {
  const dir = findRun(ctx, key);
  // Only a name serve itself listed in logs/: never a path a request made up.
  if (!LOG_NAME.test(name) || !ctx.files.list(join(dir, "logs")).includes(name)) throw new Refusal(`no log named ${name} in ${key}`);
  return renderLog(key, name, ctx.openRun(dir).read(`logs/${name}`) ?? "", text(lang), serverLinks);
}

export function indexPage(ctx: Context, lang: string, links: Links = serverLinks, form?: NewRunForm): string {
  const runs = ctx.index.list().map((e) => ({ key: e.key, run: source(ctx, e.dir) }));
  return renderIndex(runs, text(lang), links, form);
}

/** Writes a page per run (one run with a key, every run and an index without), and prints where. */
export function report(ctx: Context, key: string | undefined, lang: string): number {
  if (key) {
    const dir = findRun(ctx, key);
    ctx.files.write(join(dir, "report.html"), runPage(ctx, key, lang, fileLinks));
    ctx.output.out(join(dir, "report.html"));
    return 0;
  }
  for (const e of ctx.index.list()) ctx.files.write(join(e.dir, "report.html"), renderRun(source(ctx, e.dir), text(lang), fileLinks));
  const out = join(ctx.paths.stateDir, "report.html");
  ctx.files.mkdir(ctx.paths.stateDir);
  ctx.files.write(out, indexPage(ctx, lang, fileLinks));
  ctx.output.out(out);
  return 0;
}
