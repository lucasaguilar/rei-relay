// What a folder holds, for a run started from it: the CLI's --working and serve's New run ask the
// same question, so they agree on what "the work done here" is.

import { Refusal, type Context } from "./context.js";

export interface FolderWork {
  /** The repo the folder belongs to: itself, or the main checkout of the worktree it is. */
  readonly repo: string;
  readonly isWorktree: boolean;
  /** The branch checked out, or undefined for a detached HEAD. */
  readonly branch?: string;
  /** What the work is measured against: the main branch, or on the main branch itself what it
   *  pushes to (so the work is what isn't pushed). */
  readonly base: string;
  readonly commits: number;
  readonly uncommitted: number;
}

/** Undefined when the folder is not in a git repo. */
export function folderWork(ctx: Context, folder: string, base?: string): FolderWork | undefined {
  if (!ctx.files.isDir(folder) || !ctx.vcs.isRepo(folder)) return undefined;
  // A base that names nothing would count nothing new against it, and say so as if it were true.
  if (base && !ctx.vcs.commitExists(folder, base)) throw new Refusal(`no branch or commit named ${base} in ${folder}`);
  const repo = ctx.vcs.mainRepo(folder);
  const current = ctx.vcs.currentBranch(folder);
  const branch = current && current !== "HEAD" ? current : undefined;
  const main = ctx.vcs.defaultBranch(repo) ?? branch ?? "HEAD";
  const against = base || (branch === undefined || branch === main ? ctx.vcs.upstream(folder) ?? main : main);
  return {
    repo, isWorktree: repo !== folder, ...(branch ? { branch } : {}), base: against,
    commits: ctx.vcs.commitsSince(folder, against), uncommitted: ctx.vcs.uncommitted(folder),
  };
}
