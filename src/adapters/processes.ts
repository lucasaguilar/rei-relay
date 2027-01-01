// Child processes: git, the verify command, worktree tools. Synchronous on purpose: a run is one
// step after another, and a step that returned while its command still ran would judge nothing.
// The one exception is start(), for serve: a page's Run button must not freeze the server.

import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";
import { spawn, spawnSync, type StdioOptions } from "node:child_process";
import { notTheChange } from "../domain/agent-output.js";
import type { Shell, Vcs } from "../ports/index.js";
import { TIMED_OUT } from "../ports/index.js";
import { discardAside, putBack, setAside } from "./aside.js";
import { changedSince, commitsSince, defaultBranch, mainRepo, snapshot, uncommitted, upstream, worktrees } from "./snapshot.js";
import { guarded } from "./watchdog.js";

/** Runs with stdout and stderr both going to <log>, as `>log 2>&1` does. */
function toLog(program: string, args: readonly string[], cwd: string, log: string): number {
  const fd = openSync(log, "w");
  try {
    const r = spawnSync(program, args, { cwd, stdio: ["inherit", fd, fd] satisfies StdioOptions });
    return r.status ?? 1;
  } finally {
    closeSync(fd);
  }
}

function capture(program: string, args: readonly string[], cwd: string): string | undefined {
  const r = spawnSync(program, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return r.status === 0 ? r.stdout.trim() : undefined;
}

export const shell: Shell = {
  run(command, cwd, log, limitSeconds) {
    const g = guarded("bash", ["-c", command], limitSeconds, `${log}.limit`);
    const code = toLog(g.program, g.args, cwd, log);
    return g.timedOut() ? TIMED_OUT : code;
  },
  exec: (program, args, cwd, log) => toLog(program, args, cwd, log),
  capture,
  passthrough(program, args, env, input) {
    const r = spawnSync(program, args, {
      env: { ...process.env, ...env },
      stdio: [input === undefined ? "inherit" : "pipe", "inherit", "inherit"],
      ...(input === undefined ? {} : { input }),
    });
    return r.status ?? 1;
  },

  start(program, args, log, onExit) {
    mkdirSync(dirname(log), { recursive: true });
    const fd = openSync(log, "a");
    const child = spawn(program, args, { stdio: ["ignore", fd, fd] });
    closeSync(fd); // the child has its own copy
    child.on("error", () => onExit(1));
    child.on("exit", (code: number | null) => onExit(code ?? 1));
  },

  selfPid: () => process.pid,

  isAlive(pid) {
    try {
      process.kill(pid, 0); // signal 0 sends nothing: it only asks whether the process exists
      return true;
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "EPERM"; // exists, but isn't ours to signal
    }
  },
};

const git = (dir: string, ...args: string[]) => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
const lines = (text: string): string[] => text.split("\n").filter(Boolean);

export const gitCli: Vcs = {
  isRepo: (dir) => git(dir, "rev-parse", "--git-dir").status === 0,
  currentBranch: (repo) => git(repo, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim(),
  commitExists: (repo, ref) => git(repo, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`).status === 0,
  addWorktree: (repo, args, log) => toLog("git", ["-C", repo, "worktree", "add", ...args], repo, log) === 0,
  // --force: the copy is rei-relay's, and the take replaces it whole, as a new worktree would.
  checkoutDetached: (worktree, commit, log) => toLog("git", ["-C", worktree, "checkout", "--force", "--detach", commit], worktree, log) === 0,
  head: (dir) => git(dir, "rev-parse", "HEAD").stdout.trim(),
  mainRepo,
  snapshot,
  changedSince,
  worktrees,
  defaultBranch,
  upstream,
  commitsSince,
  uncommitted,
  mergeBase: (repo, a, b) => git(repo, "merge-base", a, b).stdout.trim(),
  commits: (repo, base, head) => lines(git(repo, "log", "--reverse", "--format=%h %s", `${base}..${head}`).stdout)
    .map((l) => ({ sha: l.slice(0, l.indexOf(" ")), subject: l.slice(l.indexOf(" ") + 1) })),
  filesOf: (repo, sha) => lines(git(repo, "show", "--name-only", "--format=", sha).stdout),
  setAside,
  putBack,
  discardAside,

  changedFiles(worktree, base, ignored) {
    const tracked = lines(git(worktree, "diff", "--name-only", base).stdout);
    const untracked = lines(git(worktree, "ls-files", "--others", "--exclude-standard").stdout);
    return [...new Set([...tracked, ...untracked])].filter((f) => !notTheChange(f, ignored)).sort();
  },

  fullDiff(worktree, base, ignored) {
    // The agents' folders are left out of the tracked diff too, should a repo version one.
    const exclude = ignored.map((p) => `:(exclude)${p}`);
    let diff = git(worktree, "diff", base, "--", ".", ...exclude).stdout;
    // New files are not in 'git diff' until added; diffing them against /dev/null avoids touching
    // the index, which belongs to the person.
    for (const f of lines(git(worktree, "ls-files", "--others", "--exclude-standard").stdout)) {
      if (notTheChange(f, ignored)) continue;
      diff += spawnSync("git", ["diff", "--no-index", "--", "/dev/null", f], { cwd: worktree, encoding: "utf8" }).stdout;
    }
    return diff;
  },
};
