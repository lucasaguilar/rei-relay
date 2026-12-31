// The commands that don't run steps: approve, status and export. The report has its own file.

import { basename, join } from "node:path";
import { parseSteps } from "../domain/run-files.js";
import type { RunStore } from "../ports/index.js";
import { Refusal, type Context } from "./context.js";
import { findRun } from "./run-step.js";
import { noticeOutsideEdits } from "./tree.js";

/** The file a gate approves, with what checks it before anyone is asked. */
export function gateFile(run: RunStore, gate: string): string {
  const file = gate === "task" ? "TASK.md" : gate === "plan" ? "PLAN.md" : undefined;
  if (!file) throw new Refusal("approve: gate must be task or plan");
  if (!run.hasContent(file)) throw new Refusal(`${file} is missing: run the step that writes it first`);
  return file;
}

/** Records a person's approval. Only after they proved they're one: at a terminal, or a paired page. */
export function recordApproval(ctx: Context, run: RunStore, gate: string, how: string): void {
  // What you approve is the text as it is now: an outside edit to it is said first.
  noticeOutsideEdits(ctx, run);
  run.write(`approved/${gate}`, `${ctx.clock.nowIso()}\n`);
  run.appendStep({ at: ctx.clock.nowIso(), step: `approve-${gate}`, result: "pass", seconds: 0, detail: how });
}

export function approve(ctx: Context, key: string, gate: string): void {
  const run = ctx.openRun(findRun(ctx, key));
  const file = gateFile(run, gate);
  // Approving is a person's decision: agents run commands with no terminal at all.
  if (!ctx.approver.hasTerminal()) {
    throw new Refusal("approve needs a person at a terminal: run it yourself in one (an agent can't approve)");
  }
  const answer = ctx.approver.ask(`Approving ${gate} of ${key}:\n  ${run.path(file)}\nType the run key (${key}) to approve: `);
  if (answer !== key) throw new Refusal(`approve: '${answer}' is not ${key}, nothing approved`);
  recordApproval(ctx, run, gate, "by hand, at a terminal");
  ctx.output.out(`rei-relay: approve-${gate} -> pass (0s) - by hand, at a terminal`);
  ctx.output.out(`rei-relay: ${gate} approved; next: rei-relay run ${key}`);
}

/** Lines of tab-separated cells, aligned into columns two spaces apart, as `column -t` prints. */
function columns(rows: string[][]): string[] {
  const widths: number[] = [];
  for (const row of rows) row.forEach((cell, i) => (widths[i] = Math.max(widths[i] ?? 0, cell.length)));
  return rows.map((row) => row.map((cell, i) => (i < row.length - 1 ? cell.padEnd(widths[i] ?? 0) : cell)).join("  ").trimEnd());
}

export function status(ctx: Context, key?: string): void {
  if (key) {
    const run = ctx.openRun(findRun(ctx, key));
    ctx.output.out(run.dir);
    for (const line of (run.read("meta") ?? "").split("\n").filter(Boolean)) ctx.output.out(`  ${line}`);
    ctx.output.out("");
    const steps = run.read("steps.tsv");
    if (steps === undefined) ctx.output.out("  no steps yet");
    else for (const line of columns(steps.split("\n").filter(Boolean).map((l) => l.split("\t")))) ctx.output.out(line);
    return;
  }
  for (const { key: k, dir } of ctx.index.list()) {
    const run = ctx.openRun(dir);
    const last = parseSteps(run.read("steps.tsv") ?? "").at(-1);
    const summary = last ? [last.step, last.result, last.detail].join(" ") : "";
    ctx.output.out(`${k.padEnd(24)} ${basename(run.meta().get("REPO") ?? "").padEnd(16)} ${summary}`);
  }
}

/**
 * What a reviewer needs to judge the PR: what was asked, planned, done and audited, and how long
 * each step took. Not meta, logs, prompts or diffs: they hold local paths and raw agent output.
 */
const EXPORT_FILES = ["SOURCE.md", "TASK.md", "ANALYSIS.md", "PLAN.md", "IMPLEMENT.md", "AUDIT.md", "FIX.md", "steps.tsv", "NOTES.md"];

export function exportRun(ctx: Context, key: string): void {
  const run = ctx.openRun(findRun(ctx, key));
  const wt = run.meta().get("WORKTREE");
  if (!wt || !ctx.files.isDir(wt)) throw new Refusal("no worktree yet: run 'rei-relay step <KEY> worktree'");
  const dest = join(wt, ".rei-relay", "runs", key);
  ctx.files.mkdir(dest);
  for (const f of EXPORT_FILES) {
    const content = run.read(f);
    // A home path names the person and their machine; ~ keeps the meaning without either.
    if (content !== undefined) ctx.files.write(join(dest, f), content.split(ctx.paths.userHome).join("~"));
  }
  run.appendStep({ at: ctx.clock.nowIso(), step: "export", result: "pass", seconds: 0, detail: `.rei-relay/runs/${key}` });
  ctx.output.out(`rei-relay: export -> pass (0s) - .rei-relay/runs/${key}`);
  ctx.output.out(`rei-relay: review ${dest} before committing it: SOURCE.md is the ticket as given`);
}
