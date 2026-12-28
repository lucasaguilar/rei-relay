// The run's files are rei-relay's contract: the CLI, the report and a future server all read the
// same meta and steps.tsv, and runs written by older versions must keep working. This module turns
// their text into data and back, and nothing else: reading the files is an adapter's job.

/** One line of steps.tsv: a step that ran, or an approval. */
export interface StepRecord {
  readonly at: string;
  readonly step: string;
  readonly result: string;
  readonly seconds: number;
  readonly detail: string;
}

export type Meta = ReadonlyMap<string, string>;

/**
 * meta is append-only KEY=value lines, so a key can appear more than once (a worktree recorded
 * later, a verify set by hand): the last value wins.
 */
export function parseMeta(text: string): Map<string, string> {
  const meta = new Map<string, string>();
  for (const line of text.split("\n")) {
    const i = line.indexOf("=");
    if (i <= 0) continue;
    meta.set(line.slice(0, i), line.slice(i + 1));
  }
  return meta;
}

export function metaLine(key: string, value: string): string {
  return `${key}=${value}\n`;
}

export function parseSteps(text: string): StepRecord[] {
  return text
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => {
      const [at = "", step = "", result = "", seconds = "", detail = ""] = line.split("\t");
      return { at, step, result, seconds: Number(seconds) || 0, detail };
    });
}

/** A detail holding a tab or a newline would break the one-step-per-line format. */
export function stepLine(record: StepRecord): string {
  const detail = record.detail.replace(/[\t\n]/g, " ");
  return `${record.at}\t${record.step}\t${record.result}\t${record.seconds}\t${detail}\n`;
}
