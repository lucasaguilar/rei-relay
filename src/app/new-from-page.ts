// A new run from serve's page: the same newRun as the command line, with what a browser may pick
// narrowed down. The repo comes from a list: the repos your runs use, those you added from a page
// (~/.rei-relay/repos), and RELAY_REPOS. Adding one is a paired person's act, and takes only a
// git repo inside your home: no page ever points rei-relay at any folder on the disk.

import { dirname, join, resolve } from "node:path";
import { expandPath } from "../domain/config.js";
import type { NewRunForm } from "../report/page.js";
import { Refusal, setting, type Context } from "./context.js";
import { newRun } from "./new-run.js";
import { listWorkflows } from "./workflows.js";

/** A pasted ticket, not a codebase: past this it is the wrong thing pasted. */
const MAX_TASK_CHARS = 100_000;

const reposFile = (ctx: Context): string => join(ctx.paths.stateDir, "repos");
const addedRepos = (ctx: Context): string[] => (ctx.files.read(reposFile(ctx)) ?? "").split("\n").filter(Boolean);
const insideHome = (ctx: Context, path: string): boolean => ctx.paths.userHome !== "" && path.startsWith(`${ctx.paths.userHome}/`);
// The root of a repo or a worktree, not a folder somewhere inside one.
const isRepoRoot = (ctx: Context, path: string): boolean =>
  ctx.files.isDir(path) && ctx.files.exists(join(path, ".git")) && ctx.vcs.isRepo(path);

/** The repos a page may start a run in. */
export function knownRepos(ctx: Context): string[] {
  const fromRuns = ctx.index.list().map((e) => ctx.openRun(e.dir).meta().get("REPO") ?? "");
  const listed = setting(ctx, "RELAY_REPOS").split(":").map((p) => (p ? resolve(expandPath(p, "", ctx.paths.userHome)) : ""));
  return [...new Set([...fromRuns, ...addedRepos(ctx), ...listed])].filter((r) => r && ctx.files.isDir(r)).sort();
}

/** Where people keep their repos, when none of theirs tells us yet. */
const USUAL_PLACES = ["www", "code", "src", "projects", "dev"];

/** Git repos one level inside the folders that hold yours (or the usual places): to pick, not type. */
export function repoSuggestions(ctx: Context, known: readonly string[]): string[] {
  const parents = new Set([
    ...known.map((r) => dirname(r)).filter((p) => insideHome(ctx, p) || p === ctx.paths.userHome),
    ...USUAL_PLACES.map((d) => join(ctx.paths.userHome, d)),
  ]);
  const found: string[] = [];
  for (const parent of parents) {
    for (const name of ctx.files.list(parent)) {
      const child = join(parent, name);
      // A name ending in .git is a bare repo by convention: a copy with no files to work on.
      if (name.startsWith(".") || name.endsWith(".git") || known.includes(child)) continue;
      if (isRepoRoot(ctx, child)) found.push(child);
    }
  }
  return [...new Set(found)].sort().slice(0, 100);
}

/** Adds a repo typed in a paired page (~ allowed), once. Returns its path, or a Refusal saying why not. */
export function addRepoFromPage(ctx: Context, typed: string): string {
  const home = ctx.paths.userHome;
  const path = resolve(typed.trim().replace(/^~(?=$|\/)/, home));
  if (!insideHome(ctx, path)) throw new Refusal(`add a repo inside your home (${home}), not '${typed}'`);
  if (!isRepoRoot(ctx, path)) throw new Refusal(`'${path}' is not a git repository (no .git in it)`);
  const added = addedRepos(ctx);
  if (!added.includes(path)) {
    ctx.files.mkdir(ctx.paths.stateDir);
    ctx.files.write(reposFile(ctx), [...added, path].map((r) => `${r}\n`).join(""));
  }
  return path;
}

/** The folders of a repo a page may review: the repo and its worktrees, as git lists them. */
const foldersOf = (ctx: Context, repo: string): string[] => ctx.vcs.worktrees(repo).filter((f) => ctx.files.isDir(f));

/** What the index's form offers: the repos, and every workflow with what it says it is. */
export function newRunForm(ctx: Context, paired: boolean): NewRunForm {
  const workflows = listWorkflows(ctx).map((wf) => ({
    name: wf.name,
    description: wf.values.get("DESCRIPTION") ?? "",
    needsBranch: wf.values.get("BRANCH") === "required",
  }));
  const repos = knownRepos(ctx);
  const folders = paired ? repos.flatMap((repo) => foldersOf(ctx, repo).map((folder) => ({ repo, folder }))) : [];
  return { paired, repos, workflows, folders, suggestions: paired ? repoSuggestions(ctx, repos) : [] };
}

export interface PageNewRun {
  readonly key: string;
  readonly repo: string;
  readonly workflow: string;
  readonly text: string;
  readonly branch: string;
  /** task (the agents do it, the default), working (a folder's uncommitted work) or branch. */
  readonly kind: string;
  readonly folder: string;
  readonly base: string;
}

/** Creates the run, or a Refusal saying why not. Returns its key. */
export function newRunFromPage(ctx: Context, form: PageNewRun): string {
  if (!knownRepos(ctx).includes(form.repo)) throw new Refusal(`'${form.repo}' is not one of your repos: add it to RELAY_REPOS`);
  const text = form.text.trim();
  if (!text) throw new Refusal("paste the task: a ticket or a few lines saying what to change");
  if (text.length > MAX_TASK_CHARS) throw new Refusal(`the task is over ${MAX_TASK_CHARS} characters: paste the ticket, not its attachments`);
  const key = form.key.trim();
  const branch = form.branch.trim();
  const base = form.base.trim();
  const withBase = base ? { base } : {};
  if (form.kind === "working") {
    // Only a folder git lists for this repo: no page points rei-relay at any folder on the disk.
    if (!foldersOf(ctx, form.repo).includes(form.folder)) throw new Refusal(`'${form.folder}' is not a folder of ${form.repo}: pick one of its worktrees`);
    newRun(ctx, { key, repo: form.folder, text, working: "1", ...withBase });
  } else if (form.kind === "branch") {
    if (!branch) throw new Refusal("name the branch to review");
    newRun(ctx, { key, repo: form.repo, text, workflow: "review", branch, ...withBase });
  } else {
    newRun(ctx, { key, repo: form.repo, text, ...(form.workflow ? { workflow: form.workflow } : {}), ...(branch ? { branch } : {}), ...withBase });
  }
  return key;
}
