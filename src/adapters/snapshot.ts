// A folder's work in progress as a commit, for `new --working`. Made with a temporary index, so
// the person's own index (what they staged), branch, HEAD and files never move: reviewing their
// work must not change it.

import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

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

/** Commits <dir>'s changed and new files (ignored ones left out) on top of its HEAD and keeps the
 *  commit at <ref>. Undefined when nothing is uncommitted. */
export function snapshot(dir: string, ref: string): string | undefined {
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
    if (!tree || tree === git(dir, ["rev-parse", "HEAD^{tree}"])) return undefined;
    const commit = git(dir, ["commit-tree", tree, "-p", "HEAD", "-m", "rei-relay: work in progress, as it was when reviewed"], env);
    if (!commit || git(dir, ["update-ref", ref, commit]) === undefined) return undefined;
    return commit;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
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
