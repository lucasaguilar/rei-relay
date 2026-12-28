// Everything a use case may touch, handed in by the CLI (the composition root). A use case never
// builds an adapter itself, which is what keeps the CLI and a future server doing the same thing.

import type { Agents, Approver, Clock, Files, Notifier, Output, RunIndex, RunStore, Shell, Vcs } from "../ports/index.js";

export interface Paths {
  /** rei-relay's own folder: prompts/, templates/, workflows/, lib/report.mjs. */
  readonly home: string;
  readonly userConfig: string;
  readonly userWorkflows: string;
  readonly stateDir: string;
  readonly userHome: string;
}

export interface Context {
  readonly paths: Paths;
  /** The user's settings in effect: the environment over the user config. */
  readonly settings: ReadonlyMap<string, string>;
  /** The environment as the command got it, before any file: for agent precedence. */
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly index: RunIndex;
  openRun(dir: string): RunStore;
  readonly vcs: Vcs;
  readonly agents: Agents;
  readonly shell: Shell;
  readonly notifier: Notifier;
  readonly approver: Approver;
  readonly clock: Clock;
  readonly output: Output;
  readonly files: Files;
}

/**
 * A step that may not run, or a command that can't go on: nothing is recorded, the message says
 * what to do, and the command exits 1. The shell version's `die`.
 */
export class Refusal extends Error {}

export const setting = (ctx: Context, key: string, fallback = ""): string => ctx.settings.get(key) || fallback;
