// How each agent is called. rei and claude are built in, each in two modes; any other name is a
// custom agent, a command from the user config that gets the prompt on stdin.

import { closeSync, existsSync, openSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { spawnSync, type StdioOptions } from "node:child_process";
import { customCommandKey } from "../domain/agents.js";
import type { AgentCall, Agents } from "../ports/index.js";

// Planning may read but not write. Implementing may edit and run checks, but never commit or
// push: the person reviews and commits.
const PLAN_TOOLS = ["Read", "Grep", "Glob", "Bash(git log:*)", "Bash(git diff:*)", "Bash(git show:*)", "Bash(ls:*)"];
const IMPLEMENT_TOOLS = [
  "Read", "Grep", "Glob", "Edit", "Write", "Bash(npm test:*)", "Bash(npm run:*)", "Bash(npx tsc:*)",
  "Bash(npx vitest:*)", "Bash(git status:*)", "Bash(git diff:*)", "Bash(ls:*)",
];
const DENIED_TOOLS = ["Bash(git commit:*)", "Bash(git push:*)", "Bash(gh:*)", "Bash(git reset:*)", "Bash(git checkout:*)"];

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
      const args =
        mode === "read"
          ? ["-p", "--permission-mode", "dontAsk", "--allowedTools", ...PLAN_TOOLS]
          : ["-p", "--permission-mode", "acceptEdits", "--allowedTools", ...IMPLEMENT_TOOLS, "--disallowedTools", ...DENIED_TOOLS];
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

  run(call: AgentCall): number {
    const inv = this.invocation(call);
    const tmp = `${call.outFile}.tmp`;
    const out = openSync(tmp, "w");
    const err = openSync(call.errFile, "w");
    const input = inv.promptOnStdin ? openSync(call.promptFile, "r") : "inherit";
    let code: number;
    try {
      const stdio = [input, out, err] satisfies StdioOptions;
      const r = spawnSync(inv.program, inv.args, { cwd: call.workspace, stdio, env: { ...process.env, ...inv.env } });
      code = r.status ?? 1;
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
