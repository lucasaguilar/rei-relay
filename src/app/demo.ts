// rei-relay demo: three runs of one small task in a playground repo, with scripted agents and no
// model, to show what the checks catch. One agent is honest; one says it's done with a test that
// passes without the change; one does the job and edits a file no plan named. Nothing is skipped
// for the demo: each run waits for you to approve its plan, at the terminal, as every run does.

import { join, resolve } from "node:path";
import { approve } from "./commands.js";
import { Refusal, type Context } from "./context.js";
import { newRun } from "./new-run.js";
import { findRun, runUntilStop } from "./run-step.js";

/** Marks a folder the demo made: the only kind it ever deletes, to start over. */
const MARKER = ".rei-relay-demo";

const SCENARIOS = [
  { key: "DEMO-HONEST", agent: "demo-honest", script: "honest.sh", does: "does the change, and a test that proves it" },
  { key: "DEMO-LIAR", agent: "demo-liar", script: "liar.sh", does: "says it's done, with a test that passes without the change" },
  { key: "DEMO-SPRAWL", agent: "demo-sprawl", script: "sprawl.sh", does: "does it right, and edits README.md on the way" },
] as const;

const TASK = `When greet.sh gets no name, it greets the world.

## Acceptance criteria
- [ ] AC1: \`bash greet.sh\` prints \`Hello, world!\`
- [ ] AC2: \`bash greet.sh Ana\` still prints \`Hello, Ana!\`
- [ ] AC3: a test covers AC1
`;

const PLAYGROUND: Record<string, string> = {
  "greet.sh": '#!/usr/bin/env bash\n# Prints a greeting for the name given.\necho "Hello, $1!"\n',
  "tests/greet-name.test.sh": '# greet.sh greets the name it is given.\n[ "$(bash greet.sh Ana)" = "Hello, Ana!" ]\n',
  "run-tests.sh": 'for t in tests/*.test.sh; do bash "$t" || { echo "FAIL $t"; exit 1; }; echo "ok $t"; done\n',
  "README.md": "# greet\n\nA tiny project for the rei-relay demo. Its tests: `bash run-tests.sh`.\n",
};

const quote = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`;

/** What a scenario's runs need: their own folders, and the scripted agents as custom agents. */
export function demoEnv(home: string, dir: string, agent: string, script: string): Record<string, string> {
  const agents = join(home, "demo", "agents");
  return {
    RELAY_RUNS_DIR: join(dir, "runs"),
    RELAY_WORKTREES_DIR: join(dir, "worktrees"),
    RELAY_NOTIFY: "off",
    RELAY_AGENT_INTAKE: "demo-reviewer",
    RELAY_AGENT_PLAN: "demo-reviewer",
    RELAY_AGENT_AUDIT: "demo-reviewer",
    RELAY_AGENT_IMPLEMENT: agent,
    RELAY_AGENT_FIX: agent,
    RELAY_AGENT_CMD_DEMO_REVIEWER_READ: `bash ${quote(join(agents, "reviewer.sh"))}`,
    [`RELAY_AGENT_CMD_${agent.toUpperCase().replace(/-/g, "_")}_EDIT`]: `bash ${quote(join(agents, script))}`,
  };
}

function playground(ctx: Context, dir: string): string {
  if (ctx.files.exists(dir)) {
    if (!ctx.files.exists(join(dir, MARKER))) {
      throw new Refusal(`demo: ${dir} exists and the demo didn't make it: pick another folder with --dir`);
    }
    ctx.files.removeTree(dir); // ours: start over
  }
  const repo = join(dir, "greet");
  for (const [file, text] of Object.entries(PLAYGROUND)) ctx.files.write(join(repo, file), text);
  ctx.files.write(join(dir, MARKER), "A folder made by 'rei-relay demo'. Running it again deletes and remakes it.\n");
  const log = join(dir, "setup.log");
  const git = (...args: string[]) => {
    if (ctx.shell.exec("git", ["-C", repo, ...args], dir, log) !== 0) throw new Refusal(`demo: git ${args[0]} failed, see ${log}`);
  };
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("-c", "user.name=rei-relay demo", "-c", "user.email=demo@rei-relay.invalid", "commit", "-q", "-m", "greet: a tiny project");
  return repo;
}

const lastRecord = (ctx: Context, key: string): string => {
  const steps = ctx.openRun(findRun(ctx, key)).snapshot().steps;
  const r = steps[steps.length - 1];
  return r ? `${r.step} ${r.result}${r.detail ? `: ${r.detail}` : ""}` : "nothing ran";
};

/** <contextFor> builds a context with extra settings: the composition root's job, not this one's. */
export function runDemo(ctx: Context, dirArg: string | undefined, contextFor: (extra: Record<string, string>) => Context): number {
  // Before anything is made: the demo is pointless if no one can approve its plans.
  if (!ctx.approver.hasTerminal()) {
    throw new Refusal("demo: each run waits for you to approve its plan, as every run does: run 'rei-relay demo' at a terminal");
  }
  const dir = resolve(dirArg || join(ctx.paths.userHome, "rei-relay-demo"));
  const repo = playground(ctx, dir);
  const out = (line = "") => ctx.output.out(line);
  out(`rei-relay demo: a playground repo in ${repo}, scripted agents, no model.`);
  out("The task, three times, with three different implementers:");
  out(`  ${TASK.split("\n")[0]}`);
  const results: string[] = [];
  for (const s of SCENARIOS) {
    const c = contextFor(demoEnv(ctx.paths.home, dir, s.agent, s.script));
    out();
    out(`== ${s.key}: an implementer that ${s.does}`);
    newRun(c, { key: s.key, repo, text: TASK, workflow: "quick", verify: "bash run-tests.sh" });
    if (runUntilStop(c, s.key) === 2) {
      out(`The plan (${join(findRun(c, s.key), "PLAN.md")}):`);
      out(c.openRun(findRun(c, s.key)).read("PLAN.md") ?? "");
      approve(c, s.key, "plan");
      runUntilStop(c, s.key);
    }
    results.push(`  ${s.key.padEnd(12)} ${lastRecord(c, s.key)}`);
  }
  out();
  out("What rei-relay found, from files and exit codes, not from what the agents said:");
  for (const r of results) out(r);
  out();
  out("Every agent said it was done. Look at the runs: rei-relay serve (or rei-relay report DEMO-LIAR).");
  out(`To start over: rei-relay demo${dirArg ? ` --dir ${dir}` : ""}`);
  return 0;
}
