// A time limit for a command that may hang: an agent, or a verify command whose test runner
// waits in watch mode. The command runs in a process group of its own (set -m), so that when time
// is up every process it started gets TERM, not just the first: agents start their own children,
// and one left running would keep writing in the worktree. KILL follows if TERM was not enough.
// The watchdog marks the time-out in a file, so an exit code of 143 from the command itself is
// never taken for one.

import { existsSync, rmSync } from "node:fs";

const SCRIPT = `secs="$1"; marker="$2"; shift 2
set -m
"$@" &
pid=$!
( sleep "$secs"; : >"$marker"; kill -TERM -- "-$pid" 2>/dev/null; sleep 5; kill -KILL -- "-$pid" 2>/dev/null ) </dev/null >/dev/null 2>&1 &
dog=$!
wait "$pid"; code=$?
kill -- "-$dog" 2>/dev/null || kill "$dog" 2>/dev/null
exit "$code"`;

export interface Guarded {
  readonly program: string;
  readonly args: string[];
  /** Whether the time ran out, once the command returned; clears the mark. */
  timedOut(): boolean;
}

/** <program> <args>, stopped after <seconds>; as they are when there is no limit. */
export function guarded(program: string, args: readonly string[], seconds: number | undefined, marker: string): Guarded {
  if (seconds === undefined) return { program, args: [...args], timedOut: () => false };
  rmSync(marker, { force: true });
  return {
    program: "bash",
    args: ["-c", SCRIPT, "rei-relay-limit", String(seconds), marker, program, ...args],
    timedOut() {
      const out = existsSync(marker);
      rmSync(marker, { force: true });
      return out;
    },
  };
}
