// Literal runs for the domain's tests. A history is written the way steps.tsv reads ("plan pass"),
// and a file's mtime is just its order: the gates only ever ask which of two files is newer.

import type { StepRecord } from "../run-files.js";
import type { RunFile, RunSnapshot } from "../snapshot.js";

export interface RunSpec {
  readonly key?: string;
  readonly meta?: Record<string, string>;
  /** "<step> <result>", oldest first. */
  readonly history?: readonly string[];
  /** File -> its mtime order (higher is newer). Size 1 unless given as [order, size]. */
  readonly files?: Partial<Record<RunFile, number | readonly [number, number]>>;
  readonly task?: string;
  readonly audit?: string;
}

export function run(spec: RunSpec = {}): RunSnapshot {
  const steps: StepRecord[] = (spec.history ?? []).map((h, i) => {
    // Anything after the result is the step's detail: "intake fail rei failed, see logs/intake.err".
    const [step = "", result = "", ...detail] = h.split(" ");
    return { at: `t${i}`, step, result, seconds: 1, detail: detail.join(" ") };
  });
  const files: Partial<Record<RunFile, { mtimeMs: number; size: number }>> = {};
  for (const [name, v] of Object.entries(spec.files ?? {})) {
    const [order, size] = typeof v === "number" ? [v, 1] : (v as readonly [number, number]);
    files[name as RunFile] = { mtimeMs: order, size };
  }
  return {
    key: spec.key ?? "K",
    meta: new Map(Object.entries({ KEY: spec.key ?? "K", ...spec.meta })),
    steps,
    files,
    ...(spec.task !== undefined ? { task: spec.task } : {}),
    ...(spec.audit !== undefined ? { audit: spec.audit } : {}),
  };
}

export const READY_TASK = "# K: t\n\nSTATUS: ready\n\n## Acceptance criteria\n- [ ] AC1: x\n";
export const DRAFT_TASK = "# K: t\n\nSTATUS: draft\n\n## Acceptance criteria\n- [ ] AC1: x\n";
export const QUICK = "intake worktree plan implement verify scope audit fix";
export const REVIEW = "intake worktree verify audit";
