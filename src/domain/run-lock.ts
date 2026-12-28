// A run's lock: one line in <run>/lock naming the process that is moving the run. While it is
// alive, no other step or run may start on that run: two of them would pick the same next step,
// edit the same worktree at once, and interleave steps.tsv, the history every gate rests on.

export interface LockHolder {
  readonly pid: number;
  /** UTC, as steps.tsv writes it. */
  readonly since: string;
  /** What holds it, as the person typed it: "rei-relay run", "rei-relay step verify". */
  readonly what: string;
}

export const lockLine = (h: LockHolder): string => `${h.pid}\t${h.since}\t${h.what}\n`;

/** The holder a lock file names, or undefined for one that is empty or not ours. */
export function parseLock(text: string): LockHolder | undefined {
  const [pid = "", since = "", what = ""] = text.replace(/\n$/, "").split("\t");
  if (!/^\d+$/.test(pid) || !since || !what) return undefined;
  return { pid: Number(pid), since, what };
}

export const busyMessage = (key: string, h: LockHolder): string =>
  `${key} is busy: ${h.what} has been running since ${h.since} (pid ${h.pid}): wait for it to end, or stop it`;
