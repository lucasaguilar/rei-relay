// rei-relay: run a coding task through agents one step at a time, with a check after each step.
// Agents do the work; rei-relay decides whether a step passed, from files and exit codes, never
// from what an agent says about itself. This file only reads the command line.

import { approve, exportRun, status } from "../app/commands.js";
import { decideAtTerminal } from "../app/scope-actions.js";
import { retake } from "../app/retake.js";
import { report } from "../app/report.js";
import { Refusal, type Context } from "../app/context.js";
import { runDemo } from "../app/demo.js";
import { newRun, type NewRunArgs } from "../app/new-run.js";
import { runStep, runUntilStop } from "../app/run-step.js";
import { workflowsListing } from "../app/workflows.js";
import { serve } from "../server/serve.js";
import { compose } from "./compose.js";

const USAGE = `Usage:
  rei-relay new <KEY> --repo <path> (--text "<task>" | --file <path>) [--base <ref>] [--verify "<cmd>"]
                               [--workflow <name>] [--branch <branch> | --working] [--lang en|es]
                               --lang: the language its agents write the documents in (default en)
                               --working: review the folder's work, its commits and what isn't committed
                               (--repo may be a worktree; --base HEAD: only what isn't committed)
  rei-relay step <KEY> <step>      intake | worktree | analyze | plan | implement | verify | scope | audit | fix
  rei-relay workflows              the workflows you can pick, and their steps
  rei-relay run <KEY> [--from <step>]   the next steps, until an approval, a failure or the end
                               --from: that step again first (an agent that was denied a command), then on
                               exit 0 done, 2 waiting for you, 1 a step failed
  rei-relay approve <KEY> <gate>   task | plan   (at a terminal: you type the run's key)
  rei-relay accept-scope <KEY> <file> <why>   a file outside the plan, let in with your reason
  rei-relay revert <KEY> <file>    a file outside the plan, put back as the base has it
  rei-relay retake <KEY>           a review's folder taken again, as it is now, after you fixed it there
  rei-relay status [<KEY>]
  rei-relay export <KEY>           copy the run's record into the worktree, to commit with the PR
  rei-relay report [<KEY>] [--lang en|es]   an HTML page for the run, or an index of every run
  rei-relay serve [--port <n>] [--lang en|es]   every run as a local page that follows them live
  rei-relay demo [--dir <path>]    three runs in a playground, scripted agents, no model: what the checks catch

Order (workflow full): intake -> (approve task) -> worktree -> analyze -> plan -> (approve plan)
       -> implement -> verify -> scope -> audit -> [fix -> verify -> scope -> audit]
A workflow drops steps from that order: quick has no analyze, review is intake, worktree, verify, audit.`;

const NEW_OPTIONS: Record<string, keyof NewRunArgs> = {
  "--repo": "repo", "--text": "text", "--file": "file", "--base": "base",
  "--verify": "verify", "--workflow": "workflow", "--branch": "branch", "--lang": "lang",
};

function parseNew(args: string[]): NewRunArgs {
  const [key, ...rest] = args;
  if (!key) throw new Refusal("new: missing <KEY>");
  const parsed: Record<string, string> = { key };
  for (let i = 0; i < rest.length; i += 2) {
    if (rest[i] === "--working") { parsed.working = "1"; i -= 1; continue; } // a flag: no value
    const name = NEW_OPTIONS[rest[i] ?? ""];
    if (!name) throw new Refusal(`new: unknown option ${rest[i]}`);
    parsed[name] = rest[i + 1] ?? "";
  }
  return parsed as unknown as NewRunArgs;
}

/** --lang and --port, as "--x v" or "--x=v"; anything else is the one positional argument. */
function parseOptions(ctx: Context, args: string[]): { key?: string; lang: string; port?: string } {
  const out: { key?: string; lang: string; port?: string } = { lang: ctx.settings.get("RELAY_LANG") || "en" };
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    const m = /^--(lang|port)(?:=(.*))?$/.exec(a);
    if (m) out[m[1] as "lang" | "port"] = m[2] ?? args[++i] ?? "";
    else out.key = a;
  }
  return out;
}

function parsePort(value: string | undefined): number {
  if (value === undefined) return 7788;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port > 65535) throw new Refusal(`serve: --port must be a number from 0 to 65535, not '${value}'`);
  return port;
}

/** Runs one command and returns its exit code. */
export function main(argv: string[], ctx: Context = compose()): number {
  const [command = "", ...args] = argv;
  try {
    switch (command) {
      case "new":
        newRun(ctx, parseNew(args));
        return 0;
      case "step": {
        const [key, step] = args;
        if (!key || !step) throw new Refusal("step: usage: rei-relay step <KEY> <step>");
        return runStep(ctx, key, step) ? 0 : 1;
      }
      case "run": {
        const [key, flag, from, extra] = args;
        if (!key || (flag !== undefined && (flag !== "--from" || !from)) || extra !== undefined) {
          throw new Refusal("run: usage: rei-relay run <KEY> [--from <step>]");
        }
        return runUntilStop(ctx, key, from);
      }
      case "approve":
        approve(ctx, args[0] ?? "", args[1] ?? "");
        return 0;
      case "accept-scope":
        decideAtTerminal(ctx, "accept", args[0] ?? "", args[1] ?? "", args.slice(2).join(" "));
        return 0;
      case "revert":
        decideAtTerminal(ctx, "revert", args[0] ?? "", args[1] ?? "");
        return 0;
      case "retake":
        if (!args[0]) throw new Refusal("retake: usage: rei-relay retake <KEY>");
        ctx.output.out(`rei-relay: ${retake(ctx, args[0], "at a terminal")}`);
        return 0;
      case "status":
        status(ctx, args[0]);
        return 0;
      case "export":
        if (!args[0]) throw new Refusal("export: missing <KEY>");
        exportRun(ctx, args[0]);
        return 0;
      case "report": {
        const { key, lang } = parseOptions(ctx, args);
        return report(ctx, key, lang);
      }
      case "demo": {
        const [flag, dir, extra] = args;
        if ((flag !== undefined && flag !== "--dir") || (flag === "--dir" && !dir) || extra !== undefined) {
          throw new Refusal("demo: usage: rei-relay demo [--dir <path>]");
        }
        // The demo's runs need their own settings: built here, the composition root's job.
        return runDemo(ctx, dir, (more) => compose({ ...ctx.env, ...more }));
      }
      case "serve": {
        const { key, lang, port } = parseOptions(ctx, args);
        if (key) throw new Refusal(`serve: unexpected argument ${key}`);
        serve(ctx, { port: parsePort(port), lang });
        return 0; // the server keeps the process alive until Ctrl-C
      }
      case "workflows":
        for (const line of workflowsListing(ctx)) ctx.output.out(line);
        return 0;
      case "":
      case "-h":
      case "--help":
      case "help":
        ctx.output.out(USAGE);
        return 0;
      default:
        ctx.output.err(USAGE);
        return 1;
    }
  } catch (e) {
    if (e instanceof Refusal) {
      ctx.output.err(`rei-relay: ${e.message}`);
      return 1;
    }
    throw e;
  }
}
