// The report, for both ways of looking at it: 'rei-relay report' writes static pages next to the
// runs, 'rei-relay serve' answers with the same pages. Read-only: it never runs a step or
// changes a run, beyond writing report.html.

import { join } from "node:path";
import { indexPage as renderIndex } from "../report/index-page.js";
import type { Controls, Links, NewRunForm } from "../report/page.js";
import { runPage as renderRun } from "../report/run-page.js";
import { text } from "../report/text.js";
import type { RunSource } from "../report/view.js";
import type { Context } from "./context.js";
import { holderOf } from "./run-lock.js";
import { changedSinceChecked } from "./tree.js";

// Read from git when the page is drawn, not rebuilt from a naming rule: a review works on a branch
// it was given, and a worktree can be removed by hand.
function whereOf(ctx: Context, worktree: string | undefined): RunSource["where"] {
  if (!worktree) return undefined;
  if (!ctx.files.isDir(worktree)) return { worktree, gone: true };
  const branch = ctx.vcs.currentBranch(worktree);
  return { worktree, branch: branch === "HEAD" ? undefined : branch };
}
import { findRun } from "./run-step.js";

function source(ctx: Context, dir: string): RunSource {
  const run = ctx.openRun(dir);
  return {
    dir, snapshot: run.snapshot(), read: (f) => run.read(f) ?? "", files: ctx.files.list(dir), busy: holderOf(ctx, run) !== undefined,
    unchecked: changedSinceChecked(ctx, run),
    where: whereOf(ctx, run.meta().get("WORKTREE")),
  };
}

const fileLinks: Links = { live: false, run: (_key, dir) => `file://${join(dir, "report.html")}`, index: () => undefined };
export const serverLinks: Links = { live: true, run: (key) => `/run/${encodeURIComponent(key)}`, index: () => "/" };

/** The page of the run named <key>; a Refusal if there is none. */
export const runPage = (ctx: Context, key: string, lang: string, links: Links = serverLinks, controls?: Controls): string =>
  renderRun(source(ctx, findRun(ctx, key)), text(lang), links, controls);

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
