// How each agent is called. rei and claude are built in, each in two modes; any other name is a
// custom agent, a command from the user config that gets the prompt on stdin.

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync, type StdioOptions } from "node:child_process";
import { customCommandKey } from "../domain/agents.js";
import { TIMED_OUT, type AgentCall, type Agents, type Exit } from "../ports/index.js";
import { guarded } from "./watchdog.js";

// Planning may read but not write. Implementing may edit and run checks, but never commit or
// push: the person reviews and commits.
const PLAN_TOOLS = ["Read", "Grep", "Glob", "Bash(git log:*)", "Bash(git diff:*)", "Bash(git show:*)", "Bash(ls:*)"];
const IMPLEMENT_TOOLS = [
  "Read", "Grep", "Glob", "Edit", "Write", "Bash(npm test:*)", "Bash(npm run:*)", "Bash(npx tsc:*)",
  "Bash(npx vitest:*)", "Bash(git status:*)", "Bash(git diff:*)", "Bash(ls:*)",
];
const DENIED_TOOLS = ["Bash(git commit:*)", "Bash(git push:*)", "Bash(gh:*)", "Bash(git reset:*)", "Bash(git checkout:*)"];

/**
 * Claude Code's flags for each mode. The built-in list fits a Node project tested with vitest; any
 * other stack needs its own commands (an Angular one: npx ng, npm install), or a headless Claude is
 * denied them and stops without changing anything. `extra` is RELAY_CLAUDE_ALLOW, comma-separated,
 * and only for editing: planning stays read-only. The denied list always wins.
 */
export function claudeArgs(mode: "read" | "edit", extra: string | undefined): string[] {
  if (mode === "read") return ["-p", "--permission-mode", "dontAsk", "--allowedTools", ...PLAN_TOOLS];
  const yours = (extra ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  return ["-p", "--permission-mode", "acceptEdits", "--allowedTools", ...IMPLEMENT_TOOLS, ...yours, "--disallowedTools", ...DENIED_TOOLS];
}

interface Invocation {
  readonly program: string;
  readonly args: readonly string[];
  /** The prompt on stdin, or the terminal's stdin when the prompt goes as an argument. */
  readonly promptOnStdin: boolean;
  readonly env?: Record<string, string>;
}

export class CliAgents implements Agents {
  constructor(private readonly settings: ReadonlyMap<string, string>) {}

  private invocation(call: AgentCall): Invocation {
    const { agent, mode, step, workspace, promptFile } = call;
    if (agent === "rei") {
      // The audit runs under REI's diff-auditor role: a posture for judging a diff, read-only.
      const sub = step === "audit" ? ["plan", "--role", "diff-auditor"] : mode === "edit" ? ["agent"] : ["ask"];
      // --workspace makes REI read that folder's config and work on its files.
      const prompt = readFileSync(promptFile, "utf8");
      return { program: this.settings.get("RELAY_REI") || "rei", args: [...sub, "--workspace", workspace, "--no-input", prompt], promptOnStdin: false };
    }
    if (agent === "claude") {
      const args = claudeArgs(mode, this.settings.get("RELAY_CLAUDE_ALLOW"));
      return { program: this.settings.get("RELAY_CLAUDE") || "claude", args, promptOnStdin: true };
    }
    const command = this.settings.get(customCommandKey(agent, mode));
    if (!command) throw new Error(`agent '${agent}' has no ${mode} command (${customCommandKey(agent, mode)})`);
    // A custom agent is trusted like any program you run: it can do whatever its command does.
    // rei-relay still checks its work the same way: verify, scope and an audit by another agent.
    return {
      program: "bash",
      args: ["-c", command],
      promptOnStdin: true,
      env: { RELAY_MODE: mode, RELAY_STEP: step, RELAY_WORKSPACE: workspace, RELAY_PROMPT_FILE: promptFile },
    };
  }

  prepareWorktree(agent: string, configFrom: string, worktree: string): string[] {
    if (agent !== "rei") return [];
    this.refreshConfig(agent, configFrom, worktree);
    // REI also keeps its state in .rei/ while it works: the folder is REI's, never part of the change.
    return [".rei/"];
  }

  refreshConfig(agent: string, configFrom: string, worktree: string): boolean {
    if (agent !== "rei") return false;
    // .rei/ is git-ignored, so a new worktree has no REI config and every rei call in it fails with
    // "no configuration found". Copy <configFrom>'s (the folder the run started from), without
    // REI_WORKSPACE_PATH: that line points at that folder, and REI must work on the worktree.
    // Copied again whenever it changed there: a person who switches models switches them in their
    // folder, not in rei-relay's copy.
    const from = join(configFrom, ".rei", ".env");
    const to = join(worktree, ".rei", ".env");
    if (!existsSync(from)) return false;
    const env = readFileSync(from, "utf8").split("\n").filter((l) => !l.startsWith("REI_WORKSPACE_PATH=")).join("\n");
    if (existsSync(to) && readFileSync(to, "utf8") === env) return false;
    mkdirSync(join(worktree, ".rei"), { recursive: true });
    writeFileSync(to, env);
    return true;
  }

  explainFailure(agent: string, errors: string, folder: string): string | undefined {
    if (agent === "rei" && /no configuration found/.test(errors)) {
      return `REI has no configuration in ${folder}: .rei/.env is missing (git ignores it, so a new worktree lacks it). ` +
        "Copy the repo's .rei/.env there, or run `rei --config` in that folder";
    }
    return undefined;
  }

  run(call: AgentCall): Exit {
    const inv = this.invocation(call);
    const tmp = `${call.outFile}.tmp`;
    const out = openSync(tmp, "w");
    const err = openSync(call.errFile, "w");
    const input = inv.promptOnStdin ? openSync(call.promptFile, "r") : "inherit";
    let code: Exit;
    try {
      const stdio = [input, out, err] satisfies StdioOptions;
      const g = guarded(inv.program, inv.args, call.limitSeconds, `${call.errFile}.limit`);
      const r = spawnSync(g.program, g.args, { cwd: call.workspace, stdio, env: { ...process.env, ...inv.env } });
      code = g.timedOut() ? TIMED_OUT : (r.status ?? 1);
    } finally {
      closeSync(out);
      closeSync(err);
      if (typeof input === "number") closeSync(input);
    }
    // Keep the previous output when the new one is empty: a failed step must not erase evidence.
    if (existsSync(tmp) && statSync(tmp).size > 0) renameSync(tmp, call.outFile);
    else rmSync(tmp, { force: true });
    return code;
  }
}
