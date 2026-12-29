// Setting a change aside in its worktree, to run the verify command on the base's code, and putting
// it back. Byte for byte, binary files too. The order is what makes it safe to be killed at any
// point: every file of the change is copied out first, and only then does "set" mark that the
// worktree may hold the base's code. With no "set", nothing was touched yet; with it, putting back
// restores each file from its copy, or removes it if the change didn't have it. Doing that twice
// does no harm, so a check killed while putting back is put back again by the next command.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const LIST = "list";
const SET = "set";
const copyOf = (dir: string, file: string) => join(dir, "kept", file);

function put(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to);
}

/** Copies <files> out of <worktree> into <dir>, then puts each as it was at <base> (or removes it). */
export function setAside(worktree: string, base: string, files: readonly string[], dir: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, LIST), files.map((f) => `${f}\n`).join(""));
  for (const f of files) if (existsSync(join(worktree, f))) put(join(worktree, f), copyOf(dir, f));
  writeFileSync(join(dir, SET), "");
  for (const f of files) {
    const atBase = spawnSync("git", ["-C", worktree, "show", `${base}:${f}`], { maxBuffer: 1 << 30 });
    const path = join(worktree, f);
    if (atBase.status === 0) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, atBase.stdout);
    } else {
      rmSync(path, { force: true }); // new in the change: the base didn't have it
    }
  }
}

/** Puts <files> (all, by default) back as the change had them. */
export function putBack(worktree: string, dir: string, files?: readonly string[]): void {
  if (!existsSync(join(dir, SET))) return; // killed before touching the worktree
  const all = readFileSync(join(dir, LIST), "utf8").split("\n").filter(Boolean);
  for (const f of files ?? all) {
    const path = join(worktree, f);
    if (existsSync(copyOf(dir, f))) put(copyOf(dir, f), path);
    else rmSync(path, { force: true }); // the change removed it
  }
}

export const discardAside = (dir: string): void => rmSync(dir, { recursive: true, force: true });
