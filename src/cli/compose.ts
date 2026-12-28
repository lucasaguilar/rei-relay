// The composition root: the one place that picks the real adapters and hands them to the use
// cases. A future server builds its context here too, so both always behave the same.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mergeSettings, parseConfig, USER_KEYS } from "../domain/config.js";
import { CliAgents } from "../adapters/agents.js";
import { consoleOutput, FsRunIndex, fsFiles, systemClock } from "../adapters/fs.js";
import { FsRunStore } from "../adapters/fs-run-store.js";
import { gitCli, shell } from "../adapters/processes.js";
import { DesktopNotifier, ttyApprover } from "../adapters/terminal.js";
import type { Context, Paths } from "../app/context.js";

/** rei-relay's own folder, two levels above this file (dist/cli/ or src/cli/). */
const HOME = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function paths(env: NodeJS.ProcessEnv): Paths {
  const userHome = env.HOME ?? "";
  const userConfig = env.RELAY_CONFIG || join(env.XDG_CONFIG_HOME || join(userHome, ".config"), "rei-relay", "config");
  return {
    home: HOME,
    userConfig,
    userWorkflows: join(dirname(userConfig), "workflows"),
    stateDir: env.RELAY_STATE_DIR || join(userHome, ".rei-relay"),
    userHome,
    self: [process.execPath, join(dirname(fileURLToPath(import.meta.url)), "bin.js")],
  };
}

export function compose(env: NodeJS.ProcessEnv = process.env): Context {
  const p = paths(env);
  const user = parseConfig(fsFiles.read(p.userConfig) ?? "", USER_KEYS, p.userConfig);
  for (const w of user.warnings) consoleOutput.err(`rei-relay: ${w}`);
  const settings = mergeSettings(env, user);
  return {
    paths: p,
    settings,
    env,
    index: new FsRunIndex(p.stateDir),
    openRun: (dir) => new FsRunStore(dir),
    vcs: gitCli,
    agents: new CliAgents(settings),
    shell,
    notifier: new DesktopNotifier(settings.get("RELAY_NOTIFY") || "auto"),
    approver: ttyApprover,
    clock: systemClock,
    output: consoleOutput,
    files: fsFiles,
  };
}
