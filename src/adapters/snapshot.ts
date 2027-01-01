// A folder's work in progress as a commit, for `new --working`. Made with a temporary index, so
// the person's own index (what they staged), branch, HEAD and files never move: reviewing their
// work must not change it.

import { copyFileSync, existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { WIP_SUBJECT } from "../domain/outside-work.js";

function git(dir: string, args: string[], env: NodeJS.ProcessEnv = process.env): string | undefined {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", env });
  return r.status === 0 ? r.stdout.trim() : undefined;
}

/** The repo a folder belongs to: the folder itself, or the main checkout of the worktree it is. */
export function mainRepo(dir: string): string {
  const common = git(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (!common) return dir;
  const main = dirname(resolve(common));
  // git answers with real paths (/private/var for /var on macOS): keep the person's spelling when
  // it is the same folder, so one repo isn't listed twice under two names.
  return realpathSync(main) === realpathSync(dir) ? dir : main;
}

/** The branch a repo's work goes into: what origin calls its HEAD, else main or master. */
export function defaultBranch(repo: string): string | undefined {
  const remote = git(repo, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (remote) return remote.replace(/^origin\//, "");
  return ["main", "master"].find((b) => git(repo, ["rev-parse", "--verify", "--quiet", `refs/heads/${b}`]) !== undefined);
}

/** The branch <dir>'s branch pushes to (origin/main), if it has one. */
export const upstream = (dir: string): string | undefined => git(dir, ["rev-parse", "--abbrev-ref", "@{upstream}"]) || undefined;

/** Commits in <dir> reachable from HEAD and not from <base>. */
export const commitsSince = (dir: string, base: string): number => Number(git(dir, ["rev-list", "--count", `${base}..HEAD`]) ?? 0);

/** Files changed or new in <dir> and not committed (ignored ones left out). */
export const uncommitted = (dir: string): number => (git(dir, ["status", "--porcelain"]) ?? "").split("\n").filter(Boolean).length;

/** <dir> as it is now as a commit, kept at <ref>: its HEAD when nothing is uncommitted, else its
 *  changed and new files (ignored ones left out) committed on top of HEAD. */
export function snapshot(dir: string, ref: string, previous?: string): string | undefined {
  const tmp = mkdtempSync(join(tmpdir(), "rei-relay-index-"));
  // A fixed identity: the person may have none set, and this commit is rei-relay's, not theirs.
  const env = {
    ...process.env, GIT_INDEX_FILE: join(tmp, "index"),
    GIT_AUTHOR_NAME: "rei-relay", GIT_AUTHOR_EMAIL: "rei-relay@localhost",
    GIT_COMMITTER_NAME: "rei-relay", GIT_COMMITTER_EMAIL: "rei-relay@localhost",
  };
  try {
    if (git(dir, ["read-tree", "HEAD"], env) === undefined) return undefined;
    if (git(dir, ["add", "-A", "."], env) === undefined) return undefined;
    const tree = git(dir, ["write-tree"], env);
    if (!tree) return undefined;
    // A commit made now differs from an older one by its date alone: compare the files instead.
    if (previous && tree === git(dir, ["rev-parse", `${previous}^{tree}`])) return previous;
    const commit = tree === git(dir, ["rev-parse", "HEAD^{tree}"])
      ? git(dir, ["rev-parse", "HEAD"])
      : git(dir, ["commit-tree", tree, "-p", "HEAD", "-m", WIP_SUBJECT], env);
    if (!commit || git(dir, ["update-ref", ref, commit]) === undefined) return undefined;
    return commit;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** <dir>'s files as a tree, untracked ones included and ignored ones left out, through a temporary
 *  index: seeded with a copy of the folder's own (fast: git's file stats spare the unchanged files)
 *  or with HEAD alone (every file read). The folder's index never moves. */
function folderTree(dir: string, seed: "index" | "head"): string | undefined {
  const tmp = mkdtempSync(join(tmpdir(), "rei-relay-index-"));
  const env = { ...process.env, GIT_INDEX_FILE: join(tmp, "index") };
  try {
    if (seed === "head") {
      if (git(dir, ["read-tree", "HEAD"], env) === undefined) return undefined;
    } else {
      const index = git(dir, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
      if (index && existsSync(index)) copyFileSync(index, join(tmp, "index"));
    }
    if (git(dir, ["add", "-A", "."], env) === undefined) return undefined;
    return git(dir, ["write-tree"], env);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// The slow answer for each quick one that differed: asked at every redraw, it is read once.
const confirmed = new Map<string, boolean>();

/** Whether <dir>'s files differ from <commit>'s, untracked ones included and ignored ones left out.
 *  Asked at every redraw of a review's page, so the folder's own index answers first (40 ms on
 *  REI). Its file stats can miss nothing but can lie the other way: a file written twice within one
 *  tick of the disk's clock keeps the stats of the first write, and git trusts its old content (a
 *  test caught it 14 times in 150 under load). So a difference is confirmed by reading every file,
 *  as the take itself was made. False when git can't tell: a warning must come from a difference. */
export function changedSince(dir: string, commit: string): boolean {
  const was = git(dir, ["rev-parse", "--verify", "--quiet", `${commit}^{tree}`]);
  if (!was) return false;
  const quick = folderTree(dir, "index");
  if (!quick || quick === was) return false;
  const key = `${dir}\0${was}\0${quick}`;
  const known = confirmed.get(key);
  if (known !== undefined) return known;
  const slow = folderTree(dir, "head");
  const changed = slow !== undefined && slow !== was;
  if (confirmed.size > 200) confirmed.clear();
  confirmed.set(key, changed);
  return changed;
}

/** The folders of a repo you work in: the repo, then its worktrees that are on a branch. A detached
 *  one is a copy of a commit (rei-relay's own reviews make those), not someone's work in progress. */
export function worktrees(repo: string): string[] {
  const out = git(repo, ["worktree", "list", "--porcelain"]);
  if (out === undefined) return [repo];
  const found: string[] = [];
  for (const entry of out.split(/\n\n+/)) {
    const path = /^worktree (.+)$/m.exec(entry)?.[1];
    if (path && !/^detached$/m.test(entry) && !/^bare$/m.test(entry)) found.push(path);
  }
  // git answers with real paths: the repo keeps the spelling it was given (see mainRepo).
  // A worktree removed by hand stays listed until git prunes it: only folders that are there.
  return found.filter((p) => existsSync(p)).map((p) => (realpathSync(p) === realpathSync(repo) ? repo : p));
}
