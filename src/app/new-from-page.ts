// A new run from serve's page: the same newRun as the command line, with what a browser may pick
// narrowed down. The page names a folder; it may be one inside your home, or one your runs already
// use (their repos and those repos' worktrees, and RELAY_REPOS). Nothing else on the disk: a page
// never points rei-relay at any folder, and only a paired browser gets this far.

import { basename, dirname, join, resolve } from "node:path";
import { expandPath } from "../domain/config.js";
import type { NewRunForm } from "../report/page.js";
import { Refusal, setting, type Context } from "./context.js";
import { folderWork, type FolderWork } from "./folder.js";
import { newRun } from "./new-run.js";
import { listWorkflows } from "./workflows.js";

/** A pasted ticket, not a codebase: past this it is the wrong thing pasted. */
const MAX_TASK_CHARS = 100_000;
/** A folder with more is a place to search, not to scroll: the page asks you to type instead. */
const MAX_LISTED = 300;

// Repos added from an earlier version of the page are still yours.
const addedRepos = (ctx: Context): string[] => (ctx.files.read(join(ctx.paths.stateDir, "repos")) ?? "").split("\n").filter(Boolean);
const insideHome = (ctx: Context, path: string): boolean =>
  ctx.paths.userHome !== "" && (path === ctx.paths.userHome || path.startsWith(`${ctx.paths.userHome}/`));

/** The repos your runs use, those in RELAY_REPOS and those added before. */
function knownRepos(ctx: Context): string[] {
  const fromRuns = ctx.index.list().map((e) => ctx.openRun(e.dir).meta().get("REPO") ?? "");
  const listed = setting(ctx, "RELAY_REPOS").split(":").map((p) => (p ? resolve(expandPath(p, "", ctx.paths.userHome)) : ""));
  return [...new Set([...fromRuns, ...addedRepos(ctx), ...listed])].filter((r) => r && ctx.files.isDir(r)).sort();
}

/** Where you work: your repos and their worktrees on a branch, as git lists them. */
function recentFolders(ctx: Context): string[] {
  return [...new Set(knownRepos(ctx).flatMap((repo) => ctx.vcs.worktrees(repo)))].filter((f) => ctx.files.isDir(f));
}

/** The folder a page typed, ~ allowed, if a page may use it; a Refusal saying why not otherwise. */
function allowedFolder(ctx: Context, typed: string): string {
  const home = ctx.paths.userHome;
  const path = resolve(typed.trim().replace(/^~(?=$|\/)/, home) || home);
  if (!insideHome(ctx, path) && !recentFolders(ctx).includes(path)) throw new Refusal(`pick a folder inside your home (${home}), not '${typed}'`);
  if (!ctx.files.isDir(path)) throw new Refusal(`'${path}' is not a folder`);
  return path;
}

export interface FolderView {
  readonly path: string;
  /** The folder above, when a page may go there. */
  readonly up?: string;
  readonly folders: readonly { readonly name: string; readonly path: string; readonly git: boolean }[];
  /** Undefined when the folder is not under git. */
  readonly work?: FolderWork & { readonly repoName: string };
  readonly truncated: boolean;
}

/** A folder as the page's browser shows it: what is inside, and what work it holds. */
export function folderFromPage(ctx: Context, typed: string, base = ""): FolderView {
  const path = allowedFolder(ctx, typed);
  const names = ctx.files.list(path).filter((n) => !n.startsWith(".") && ctx.files.isDir(join(path, n))).sort();
  const folders = names.slice(0, MAX_LISTED).map((name) => ({ name, path: join(path, name), git: ctx.files.exists(join(path, name, ".git")) }));
  const work = folderWork(ctx, path, base.trim());
  const up = dirname(path);
  return {
    path, folders, truncated: names.length > MAX_LISTED,
    ...(up !== path && insideHome(ctx, up) ? { up } : {}),
    ...(work ? { work: { ...work, repoName: basename(work.repo) } } : {}),
  };
}

/** What the index's form offers: where you work, and the workflows a task may take. */
export function newRunForm(ctx: Context, paired: boolean): NewRunForm {
  const workflows = listWorkflows(ctx).filter((wf) => wf.values.get("BRANCH") !== "required")
    .map((wf) => ({ name: wf.name, description: wf.values.get("DESCRIPTION") ?? "" }));
  return { paired, workflows, recent: paired ? recentFolders(ctx) : [], home: ctx.paths.userHome };
}

export interface PageNewRun {
  readonly key: string;
  readonly text: string;
  readonly folder: string;
  /** do: the agents implement the request; review: the folder's work is checked against it. */
  readonly action: string;
  readonly workflow: string;
  /** What a review compares with; empty for the folder's main branch. */
  readonly base: string;
  /** The page's language, serve's --lang: the run's documents are written in it too. */
  readonly lang?: string;
}

/** Creates the run, or a Refusal saying why not. Returns its key. */
export function newRunFromPage(ctx: Context, form: PageNewRun): string {
  const text = form.text.trim();
  if (!text) throw new Refusal("write the request first: a ticket or a few lines saying what you want");
  if (text.length > MAX_TASK_CHARS) throw new Refusal(`the request is over ${MAX_TASK_CHARS} characters: paste the ticket, not its attachments`);
  const folder = allowedFolder(ctx, form.folder);
  if (!folderWork(ctx, folder)) throw new Refusal(`'${folder}' is not under git: rei-relay needs git to see what changed`);
  const key = form.key.trim();
  if (!key) throw new Refusal("name the run: the ticket's key (PROJ-123) or a few letters of your own");
  const lang = form.lang ? { lang: form.lang } : {};
  if (form.action === "review") newRun(ctx, { key, repo: folder, text, working: "1", ...lang, ...(form.base.trim() ? { base: form.base.trim() } : {}) });
  else if (form.action === "do") newRun(ctx, { key, repo: folder, text, ...lang, ...(form.workflow ? { workflow: form.workflow } : {}) });
  else throw new Refusal("pick what to do: do it, or review what is done");
  return key;
}
