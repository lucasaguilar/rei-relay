// Plain files on disk, the clock and the terminal's two streams: the small adapters.

import {
  appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { indexLine, listRuns, lookupRun, parseIndex, type IndexEntry } from "../domain/run-index.js";
import type { Clock, Files, Output, RunIndex } from "../ports/index.js";

export const fsFiles: Files = {
  read: (p) => (existsSync(p) && statSync(p).isFile() ? readFileSync(p, "utf8") : undefined),
  write: (p, text) => {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  },
  exists: (p) => existsSync(p),
  isDir: (p) => existsSync(p) && statSync(p).isDirectory(),
  mkdir: (p) => mkdirSync(p, { recursive: true }),
  symlink: (target, p) => symlinkSync(target, p),
  list: (dir) => (existsSync(dir) ? readdirSync(dir).sort() : []),
  removeTree: (path) => rmSync(path, { recursive: true, force: true }),
};

/** The run index, one "<key>\t<dir>" line per run in <stateDir>/index.tsv. */
export class FsRunIndex implements RunIndex {
  private readonly file: string;

  constructor(private readonly stateDir: string) {
    this.file = join(stateDir, "index.tsv");
  }

  private entries(): IndexEntry[] {
    return parseIndex(existsSync(this.file) ? readFileSync(this.file, "utf8") : "");
  }

  private static isRun(dir: string): boolean {
    return existsSync(join(dir, "meta"));
  }

  lookup(key: string): string | undefined {
    return lookupRun(this.entries(), key, FsRunIndex.isRun);
  }

  list(): IndexEntry[] {
    return listRuns(this.entries(), FsRunIndex.isRun);
  }

  add(entry: IndexEntry): void {
    mkdirSync(this.stateDir, { recursive: true });
    appendFileSync(this.file, indexLine(entry));
  }
}

export const systemClock: Clock = {
  nowIso: () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  nowMs: () => Date.now(),
};

export const consoleOutput: Output = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
};
