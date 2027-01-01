// The boundaries between rei-relay's use cases (app/) and the world: files, git, agents, the
// terminal. app/ only sees these interfaces; adapters/ implement them; cli/ wires the real ones.
// A test, or a future server, can wire others without touching a use case.

import type { Mode } from "../domain/agents.js";
import type { IndexEntry } from "../domain/run-index.js";
import type { Meta, StepRecord } from "../domain/run-files.js";
import type { Commit } from "../domain/outside-work.js";
import type { RunSnapshot } from "../domain/snapshot.js";

/** One run's folder: its meta, history and the files agents and checks write. */
export interface RunStore {
  readonly dir: string;
  meta(): Meta;
  appendMeta(key: string, value: string): void;
  appendStep(record: StepRecord): void;
  snapshot(): RunSnapshot;
  /** A file of the run, by its path inside the folder (TASK.md, logs/plan.prompt). */
  path(file: string): string;
  read(file: string): string | undefined;
  write(file: string, text: string): void;
  exists(file: string): boolean;
  /** Exists and isn't empty. */
  hasContent(file: string): boolean;
  remove(file: string): void;
  /** Writes <file> only if it doesn't exist, in one step: of two at once, exactly one gets true. */
  createExclusive(file: string, text: string): boolean;
}

export interface RunIndex {
  lookup(key: string): string | undefined;
  list(): IndexEntry[];
  add(entry: IndexEntry): void;
}

export interface Vcs {
  isRepo(dir: string): boolean;
  currentBranch(repo: string): string;
  commitExists(repo: string, ref: string): boolean;
  /** Creates a worktree; the command's output goes to <log>. Returns false when it failed. */
  addWorktree(repo: string, args: readonly string[], log: string): boolean;
  head(dir: string): string;
  /** The repo a folder belongs to: the folder itself, or the main checkout of the worktree it is. */
  mainRepo(dir: string): string;
  /** The repo, then its worktrees that are on a branch: the folders someone works in. */
  worktrees(repo: string): string[];
  /** <dir> as it is now as a commit (its HEAD, plus what isn't committed), kept at <ref>, with
   *  nothing of the folder's moved. With <previous>, a take with the same files as it is <previous>
   *  itself, and <ref> stays where it was. */
  snapshot(dir: string, ref: string, previous?: string): string | undefined;
  /** Whether <dir>'s files, untracked ones too, differ from <commit>'s; false when git can't tell. */
  changedSince(dir: string, commit: string): boolean;
  /** Moves a worktree rei-relay made to <commit>, detached; the output goes to <log>. */
  checkoutDetached(worktree: string, commit: string, log: string): boolean;
  /** The branch the repo's work goes into (main), if git can tell. */
  defaultBranch(repo: string): string | undefined;
  /** The branch <dir>'s branch pushes to, if it has one. */
  upstream(dir: string): string | undefined;
  commitsSince(dir: string, base: string): number;
  /** How many files in <dir> are changed or new and not committed. */
  uncommitted(dir: string): number;
  mergeBase(repo: string, a: string, b: string): string;
  /** The commits reachable from <head> and not from <base>, oldest first. */
  commits(repo: string, base: string, head: string): Commit[];
  /** The files a commit changed against its parent. */
  filesOf(repo: string, sha: string): string[];
  /** Tracked and untracked files changed since <base>, but none under the <ignored> folders. */
  changedFiles(worktree: string, base: string, ignored: readonly string[]): string[];
  fullDiff(worktree: string, base: string, ignored: readonly string[]): string;
  /** Copies <files> out of <worktree> into <dir>, then puts each as it was at <base>, or removes it. */
  setAside(worktree: string, base: string, files: readonly string[], dir: string): void;
  /** Puts <files> (all, by default) back as the change had them; safe to do twice. */
  putBack(worktree: string, dir: string, files?: readonly string[]): void;
  discardAside(dir: string): void;
}

export interface AgentCall {
  readonly agent: string;
  readonly step: string;
  readonly mode: Mode;
  readonly workspace: string;
  readonly promptFile: string;
  /** Where the agent's answer goes, and its errors. */
  readonly outFile: string;
  readonly errFile: string;
  /** Stopped after this, with every process it started; no limit when undefined. */
  readonly limitSeconds?: number;
}

/** What a command that ran under a time limit and was stopped returns, instead of an exit code. */
export const TIMED_OUT = "timed out";
export type Exit = number | typeof TIMED_OUT;

export interface Agents {
  /** Runs the agent and returns its exit code, or TIMED_OUT. */
  run(call: AgentCall): Exit;
  /**
   * Sets a new worktree up for <agent> (REI needs its config there), and returns the worktree's
   * folders that are the agent's own, not the change: scope and the diff leave them out.
   */
  prepareWorktree(agent: string, configFrom: string, worktree: string): string[];
  /** Gives the worktree <configFrom>'s config for <agent> again, if it changed there. True when it did. */
  refreshConfig(agent: string, configFrom: string, worktree: string): boolean;
  /** What a person must do, when <agent>'s error output shows it isn't set up in <folder>. */
  explainFailure(agent: string, errors: string, folder: string): string | undefined;
}

export interface Shell {
  /** Runs <command> with bash in <cwd>, stdout and stderr to <log>. Returns the exit code, or TIMED_OUT past <limitSeconds>. */
  run(command: string, cwd: string, log: string, limitSeconds?: number): Exit;
  /** Runs <program> with <args> in <cwd>, its output to <log>. Returns the exit code. */
  exec(program: string, args: readonly string[], cwd: string, log: string): number;
  /** Runs <program> and returns what it printed, trimmed; undefined when it failed. */
  capture(program: string, args: readonly string[], cwd: string): string | undefined;
  /** Runs <program> on the terminal's own output, with <input> on stdin. Returns the exit code. */
  passthrough(program: string, args: readonly string[], env: Readonly<Record<string, string>>, input?: string): number;
  /** Starts <program> without waiting, its output appended to <log>; <onExit> gets its exit code. */
  start(program: string, args: readonly string[], log: string, onExit: (code: number) => void): void;
  /** This process's id, which a run's lock records. */
  selfPid(): number;
  /** Whether a process with this id still runs: a lock whose holder is gone is stale. */
  isAlive(pid: number): boolean;
}

export type Outcome = "waiting" | "done" | "stopped";

export interface Notifier {
  notify(outcome: Outcome, key: string, message: string): void;
}

export interface Approver {
  /** False when there is no person at a terminal: agents run commands without one. */
  hasTerminal(): boolean;
  /** Shows <prompt> at the terminal and returns what the person typed. */
  ask(prompt: string): string;
  /** Writes <message> to the terminal itself, not to stdout: whoever captures our output misses it. */
  tell(message: string): void;
}

/** Files outside any run: a ticket, a workflow, a project config, what a worktree gets. */
export interface Files {
  /** The file's text, or undefined when it doesn't exist. */
  read(path: string): string | undefined;
  write(path: string, text: string): void;
  exists(path: string): boolean;
  isDir(path: string): boolean;
  mkdir(path: string): void;
  symlink(target: string, path: string): void;
  /** The entries of a folder, sorted; none when it doesn't exist. */
  list(dir: string): string[];
  /** Deletes a folder and all it holds. */
  removeTree(path: string): void;
}

export interface Clock {
  /** UTC, to the second, as steps.tsv has always written it. */
  nowIso(): string;
  nowMs(): number;
}

export interface Output {
  out(line: string): void;
  err(line: string): void;
}
