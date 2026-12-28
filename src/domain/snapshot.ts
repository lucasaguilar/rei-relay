// A run as the gates see it: its meta, its history, and the few facts about its files they decide
// on (exists, empty, which is newer). The adapter that reads the folder builds it; the domain only
// reads it, so every decision can be tested with a literal.

import type { Meta, StepRecord } from "./run-files.js";

export type RunFile =
  | "SOURCE.md" | "TASK.md" | "ANALYSIS.md" | "PLAN.md" | "AUDIT.md" | "approved/task" | "approved/plan";

export interface FileFacts {
  readonly mtimeMs: number;
  readonly size: number;
}

export interface RunSnapshot {
  readonly key: string;
  readonly meta: Meta;
  readonly steps: readonly StepRecord[];
  readonly files: Readonly<Partial<Record<RunFile, FileFacts>>>;
  /** The texts the gates read lines from. */
  readonly task?: string;
  readonly audit?: string;
}

export const exists = (s: RunSnapshot, f: RunFile): boolean => s.files[f] !== undefined;

/** Exists and isn't empty: an agent that answered nothing wrote nothing worth checking. */
export const hasContent = (s: RunSnapshot, f: RunFile): boolean => (s.files[f]?.size ?? 0) > 0;

/** <a> is newer than <b>, or exists while <b> doesn't: the shell's `-nt`. */
export function newer(s: RunSnapshot, a: RunFile, b: RunFile): boolean {
  const fa = s.files[a];
  const fb = s.files[b];
  return fa !== undefined && (fb === undefined || fa.mtimeMs > fb.mtimeMs);
}

/** The approval covers the task and plan as they were then: an edit after it was never approved. */
export const planApproved = (s: RunSnapshot): boolean =>
  exists(s, "approved/plan") && !newer(s, "TASK.md", "approved/plan") && !newer(s, "PLAN.md", "approved/plan");
