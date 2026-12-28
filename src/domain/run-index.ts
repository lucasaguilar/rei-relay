// Runs can live anywhere each person likes, so an index (one "<key>\t<dir>" line per run) is how a
// key finds its folder. Whether a folder still exists is asked of the caller: this stays pure.

export interface IndexEntry {
  readonly key: string;
  readonly dir: string;
}

export function parseIndex(text: string): IndexEntry[] {
  return text
    .split("\n")
    .filter((line) => line.includes("\t"))
    .map((line) => {
      const i = line.indexOf("\t");
      return { key: line.slice(0, i), dir: line.slice(i + 1) };
    });
}

export const indexLine = (entry: IndexEntry): string => `${entry.key}\t${entry.dir}\n`;

/**
 * The run folder for <key>, or undefined. The last entry wins, and one whose folder was deleted by
 * hand is skipped rather than trusted.
 */
export function lookupRun(
  entries: readonly IndexEntry[],
  key: string,
  isRun: (dir: string) => boolean,
): string | undefined {
  let found: string | undefined;
  for (const e of entries) if (e.key === key && isRun(e.dir)) found = e.dir;
  return found;
}

/** Every run whose folder still exists, once each, in the index's order. */
export function listRuns(entries: readonly IndexEntry[], isRun: (dir: string) => boolean): IndexEntry[] {
  return entries.filter((e) => isRun(e.dir) && lookupRun(entries, e.key, isRun) === e.dir);
}
