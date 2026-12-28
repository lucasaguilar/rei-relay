// Holding a run while a step moves it, so that nothing else does: another terminal, a page's
// Run button, a second serve. Each run has its own lock; different runs go on side by side.

import { busyMessage, lockLine, parseLock, type LockHolder } from "../domain/run-lock.js";
import type { RunStore } from "../ports/index.js";
import { Refusal, type Context } from "./context.js";

/** Who is moving the run now, or undefined when nobody is: a lock whose process is gone counts as none. */
export function holderOf(ctx: Context, run: RunStore): LockHolder | undefined {
  const h = parseLock(run.read("lock") ?? "");
  return h && ctx.shell.isAlive(h.pid) ? h : undefined;
}

/** Runs <work> holding <run>, and lets go when it ends, however it ends. A Refusal if it's busy. */
export function withRunLock<T>(ctx: Context, run: RunStore, key: string, what: string, work: () => T): T {
  const line = lockLine({ pid: ctx.shell.selfPid(), since: ctx.clock.nowIso(), what });
  let held = run.createExclusive("lock", line);
  if (!held) {
    const h = holderOf(ctx, run);
    if (h) throw new Refusal(busyMessage(key, h));
    // Its holder is gone (Ctrl-C, a crash, a closed serve): a run cut short must not stay stuck.
    run.remove("lock");
    held = run.createExclusive("lock", line);
    if (!held) throw new Refusal(`${key} is busy: another rei-relay took it just now`);
  }
  try {
    return work();
  } finally {
    run.remove("lock");
  }
}
