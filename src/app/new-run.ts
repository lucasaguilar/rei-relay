// rei-relay new: a run's folder, its meta (the project's rules and the agents, fixed now so a run
// never changes hands or rules halfway) and its entry in the index.

import { join, resolve } from "node:path";
import { AGENT_STEPS, resolveAgents, upper } from "../domain/agents.js";
import { expandPath, parseConfig, PROJECT_KEYS } from "../domain/config.js";
import { RUN_LANGS, runLang } from "../domain/language.js";
import { keyProblem } from "../domain/run-index.js";
import { checkWorkflow, DEFAULT_WORKFLOW } from "../domain/workflow.js";
import { Refusal, setting, type Context } from "./context.js";
import { folderWork } from "./folder.js";
import { findWorkflow } from "./workflows.js";

export interface NewRunArgs {
  readonly key: string;
  readonly repo?: string;
  readonly text?: string;
  readonly file?: string;
  readonly base?: string;
  readonly verify?: string;
  readonly workflow?: string;
  readonly branch?: string;
  /** Review the folder's work: its commits the main branch doesn't have, and what isn't committed.
   *  --repo is the folder, which may be a worktree; --base HEAD keeps only what isn't committed. */
  readonly working?: string;
  /** The language of the documents its agents write: en or es; else RELAY_LANG, else en. */
  readonly lang?: string;
}

/** A size limit for the task, not the model's window: a big diff is audited worse. */
export const DEFAULT_DIFF_MAX_CHARS = "60000";
export const DEFAULT_RUNS_DIR = "~/.rei-relay/runs/{repo}";

/** The project's rules: the environment, then <repo>/.rei-relay/config. */
function projectSettings(ctx: Context, repo: string): Map<string, string> {
  const file = join(repo, ".rei-relay", "config");
  const text = ctx.files.read(file);
  const parsed = parseConfig(text ?? "", PROJECT_KEYS, file);
  for (const w of parsed.warnings) ctx.output.err(`rei-relay: ${w}`);
  const settings = new Map(parsed.values);
  for (const key of PROJECT_KEYS) {
    const v = ctx.env[key];
    if (v !== undefined) settings.set(key, v);
  }
  return settings;
}

export function newRun(ctx: Context, args: NewRunArgs): string {
  const { key } = args;
  const badKey = keyProblem(key);
  if (badKey) throw new Refusal(`new: ${badKey}`);
  if (!args.repo) throw new Refusal("new: --repo is required");
  const folder = resolve(args.repo);
  const work = folderWork(ctx, folder, args.base);
  if (!work) throw new Refusal(`new: ${folder} is not a git repository`);
  if (args.working && args.branch) throw new Refusal("new: --working reviews the folder's own work: use --working or --branch, not both");
  // A run belongs to its repo, even when it was started from one of the repo's worktrees.
  const { repo } = work;
  if (!args.text && !args.file) throw new Refusal("new: give the task with --text or --file");
  if (args.text && args.file) throw new Refusal("new: use --text or --file, not both");
  const existing = ctx.index.lookup(key);
  if (existing) throw new Refusal(`new: a run named ${key} already exists: ${existing}`);

  const lang = runLang(args.lang, ctx.settings.get("RELAY_LANG"));
  if (!lang) throw new Refusal(`new: --lang is ${RUN_LANGS.join(" or ")}, not ${args.lang || ctx.settings.get("RELAY_LANG")}`);
  const project = projectSettings(ctx, repo);
  const verify = args.verify || project.get("RELAY_VERIFY") || "";

  // Checked before anything is written: a bad workflow or agent must not leave half a run behind.
  const workflow = args.workflow || (args.working ? "review" : DEFAULT_WORKFLOW);
  const wf = findWorkflow(ctx, workflow);
  const check = checkWorkflow(wf.values, wf.path);
  for (const w of check.warnings) ctx.output.err(`rei-relay: ${w}`);
  if (check.error) throw new Refusal(check.error);
  const steps = wf.values.get("STEPS") ?? "";
  if (args.working && wf.values.get("BRANCH") !== "required") {
    throw new Refusal(`new: --working is for workflows that review work already done, like review; ${workflow} implements`);
  }
  if (wf.values.get("BRANCH") === "required" && !args.working) {
    if (!args.branch) throw new Refusal(`new: the ${workflow} workflow audits an existing branch: pass --branch <branch>`);
    if (!ctx.vcs.commitExists(repo, args.branch)) throw new Refusal(`new: no branch ${args.branch} in ${repo}`);
  } else if (args.branch) {
    throw new Refusal("new: --branch is for workflows that audit an existing branch, like review");
  }
  const resolved = resolveAgents(steps.split(/\s+/), { env: ctx.env, workflow: wf.values, settings: ctx.settings });
  if (resolved.error) throw new Refusal(resolved.error);

  // The snapshot comes last of the checks: it is the one that writes something (a ref in the repo).
  let snapshot: string | undefined;
  if (args.working) {
    if (!work.commits && !work.uncommitted) throw new Refusal(`new: nothing new in ${folder} against ${work.base} to review`);
    snapshot = ctx.vcs.snapshot(folder, `refs/rei-relay/${key}`);
    if (!snapshot) throw new Refusal(`new: could not take ${folder} as it is now`);
  }

  const runsDir = setting(ctx, "RELAY_RUNS_DIR", DEFAULT_RUNS_DIR);
  const dir = join(expandPath(runsDir, repo, ctx.paths.userHome), key);
  if (ctx.files.exists(dir)) throw new Refusal(`new: ${dir} already exists`);
  ctx.files.mkdir(join(dir, "logs"));
  ctx.files.mkdir(join(dir, "approved"));
  const run = ctx.openRun(dir);
  if (args.file) {
    const source = ctx.files.read(args.file);
    if (source === undefined) throw new Refusal(`new: can't read ${args.file}`);
    run.write("SOURCE.md", source);
  } else {
    run.write("SOURCE.md", `${args.text}\n`);
  }

  const meta: Array<[string, string]> = [
    ["KEY", key],
    ["REPO", repo],
    // A review is measured against the main branch; a task starts from the folder's own branch.
    // HEAD means the folder's, not the repo's: the worktree step reads BASE in the repo.
    ["BASE", args.base === "HEAD" ? ctx.vcs.head(folder) : args.base || (args.working ? work.base : work.branch ?? ctx.vcs.head(folder))],
  ];
  // Started from a worktree: the intake reads the request there, so the agents use the config of
  // the folder you picked, not the main checkout's (another .rei/.env, another model).
  if (folder !== repo) meta.push(["FOLDER", folder]);
  if (verify) meta.push(["VERIFY", verify]);
  // The project's rules as they were when the run started: a later edit to .rei-relay/config
  // should not change the checks halfway through.
  meta.push(["DIFF_MAX_CHARS", project.get("RELAY_DIFF_MAX_CHARS") || DEFAULT_DIFF_MAX_CHARS]);
  meta.push(["WORKFLOW", workflow], ["STEPS", steps], ["LANG", lang]);
  if (args.branch) meta.push(["BRANCH", args.branch]);
  if (snapshot) meta.push(["BRANCH", snapshot], ["WORKING", folder]);
  if (wf.values.get("ALLOW_SELF_AUDIT") === "1") meta.push(["SELF_AUDIT", "allowed"]);
  for (const step of AGENT_STEPS) meta.push([`AGENT_${upper(step)}`, resolved.agents[step]]);
  run.write("meta", meta.map(([k, v]) => `${k}=${v}\n`).join(""));

  ctx.index.add({ key, dir });
  const notes = ctx.files.read(join(ctx.paths.home, "templates", "NOTES.md")) ?? "";
  run.write("NOTES.md", notes.split("\n").map((l) => l.replace("<KEY>", key)).join("\n"));
  ctx.output.out(dir);
  ctx.output.out(`next: rei-relay run ${key}`);
  return dir;
}
