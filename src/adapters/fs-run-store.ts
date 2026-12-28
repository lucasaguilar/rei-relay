// A run's folder on disk. The formats are the domain's (run-files.ts); this only reads and writes.

import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { metaLine, parseMeta, parseSteps, stepLine, type Meta, type StepRecord } from "../domain/run-files.js";
import type { FileFacts, RunFile, RunSnapshot } from "../domain/snapshot.js";
import type { RunStore } from "../ports/index.js";

const SNAPSHOT_FILES: readonly RunFile[] = [
  "SOURCE.md", "TASK.md", "ANALYSIS.md", "PLAN.md", "AUDIT.md", "approved/task", "approved/plan",
];

export class FsRunStore implements RunStore {
  constructor(readonly dir: string) {}

  path(file: string): string {
    return join(this.dir, file);
  }

  read(file: string): string | undefined {
    const p = this.path(file);
    return existsSync(p) ? readFileSync(p, "utf8") : undefined;
  }

  write(file: string, text: string): void {
    mkdirSync(dirname(this.path(file)), { recursive: true });
    writeFileSync(this.path(file), text);
  }

  exists(file: string): boolean {
    return existsSync(this.path(file));
  }

  hasContent(file: string): boolean {
    return this.facts(file)?.size ? true : false;
  }

  remove(file: string): void {
    rmSync(this.path(file), { force: true });
  }

  createExclusive(file: string, text: string): boolean {
    try {
      writeFileSync(this.path(file), text, { flag: "wx" }); // O_CREAT | O_EXCL: the OS picks one
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw e;
    }
  }

  meta(): Meta {
    return parseMeta(this.read("meta") ?? "");
  }

  appendMeta(key: string, value: string): void {
    appendFileSync(this.path("meta"), metaLine(key, value));
  }

  appendStep(record: StepRecord): void {
    appendFileSync(this.path("steps.tsv"), stepLine(record));
  }

  snapshot(): RunSnapshot {
    const meta = this.meta();
    const files: Partial<Record<RunFile, FileFacts>> = {};
    for (const f of SNAPSHOT_FILES) {
      const facts = this.facts(f);
      if (facts) files[f] = facts;
    }
    const task = this.read("TASK.md");
    const audit = this.read("AUDIT.md");
    return {
      key: meta.get("KEY") ?? "",
      meta,
      steps: parseSteps(this.read("steps.tsv") ?? ""),
      files,
      ...(task !== undefined ? { task } : {}),
      ...(audit !== undefined ? { audit } : {}),
    };
  }

  private facts(file: string): FileFacts | undefined {
    const p = this.path(file);
    if (!existsSync(p)) return undefined;
    const st = statSync(p);
    return { mtimeMs: st.mtimeMs, size: st.size };
  }
}
