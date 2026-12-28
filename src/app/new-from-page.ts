// A new run from serve's page: the same newRun as the command line, with what a browser may pick
// narrowed down. The repo comes from a list (the repos your runs use, and RELAY_REPOS), never a
// path typed in a page: a browser must not point rei-relay at any folder on the disk.

import { resolve } from "node:path";
import { expandPath } from "../domain/config.js";
import type { NewRunForm } from "../report/page.js";
import { Refusal, setting, type Context } from "./context.js";
import { newRun } from "./new-run.js";
import { listWorkflows } from "./workflows.js";

/** A pasted ticket, not a codebase: past this it is the wrong thing pasted. */
const MAX_TASK_CHARS = 100_000;

/** The repos a page may start a run in: those of existing runs, and RELAY_REPOS (":"-separated). */
export function knownRepos(ctx: Context): string[] {
  const fromRuns = ctx.index.list().map((e) => ctx.openRun(e.dir).meta().get("REPO") ?? "");
  const listed = setting(ctx, "RELAY_REPOS").split(":").map((p) => (p ? resolve(expandPath(p, "", ctx.paths.userHome)) : ""));
  return [...new Set([...fromRuns, ...listed])].filter((r) => r && ctx.files.isDir(r)).sort();
}

/** What the index's form offers: the repos, and every workflow with what it says it is. */
export function newRunForm(ctx: Context, paired: boolean): NewRunForm {
  const workflows = listWorkflows(ctx).map((wf) => ({
    name: wf.name,
    description: wf.values.get("DESCRIPTION") ?? "",
    needsBranch: wf.values.get("BRANCH") === "required",
  }));
  return { paired, repos: knownRepos(ctx), workflows };
}

export interface PageNewRun {
  readonly key: string;
  readonly repo: string;
  readonly workflow: string;
  readonly text: string;
  readonly branch: string;
}

/** Creates the run, or a Refusal saying why not. Returns its key. */
export function newRunFromPage(ctx: Context, form: PageNewRun): string {
  if (!knownRepos(ctx).includes(form.repo)) throw new Refusal(`'${form.repo}' is not one of your repos: add it to RELAY_REPOS`);
  const text = form.text.trim();
  if (!text) throw new Refusal("paste the task: a ticket or a few lines saying what to change");
  if (text.length > MAX_TASK_CHARS) throw new Refusal(`the task is over ${MAX_TASK_CHARS} characters: paste the ticket, not its attachments`);
  const key = form.key.trim();
  const branch = form.branch.trim();
  newRun(ctx, { key, repo: form.repo, text, ...(form.workflow ? { workflow: form.workflow } : {}), ...(branch ? { branch } : {}) });
  return key;
}
