// What each step does once its gate let it through (gates.ts decides whether it may run). A step
// passes or fails on files and exit codes, never on what an agent says about itself.

import { outsideWork, WIP_SUBJECT } from "../domain/outside-work.js";
import { lockfiles } from "../domain/lockfiles.js";
import { acceptedOutside } from "../domain/scope-decisions.js";
import { join } from "node:path";
import { agentOf, agentsOfRun, ignoredOf, modeOf } from "../domain/agents.js";
import {
  analysisStatus, auditVerdict, defaultVerify, outsidePlan, planFiles, taskProblem, taskReady,
} from "../domain/agent-output.js";
import { expandPath } from "../domain/config.js";
import { diffTooBig } from "../domain/gates.js";
import { AGENT_LIMIT, forHumans, limitSeconds, VERIFY_LIMIT } from "../domain/limits.js";
import type { StepName } from "../domain/workflow.js";
import { inWorkflow } from "../domain/workflow.js";
import { TIMED_OUT, type RunStore } from "../ports/index.js";
import { checkNewTests, lookAtTestChanges, verifyLimit } from "./new-tests.js";
import { recordChecked } from "./tree.js";
import { Refusal, setting, type Context } from "./context.js";
import { DEFAULT_DIFF_MAX_CHARS } from "./new-run.js";
import { writePrompt } from "./prompts.js";

export interface StepResult {
  readonly result: "pass" | "fail" | "blocked";
  readonly detail?: string;
}

const pass = (detail?: string): StepResult => (detail ? { result: "pass", detail } : { result: "pass" });
const fail = (detail: string): StepResult => ({ result: "fail", detail });
const DEFAULT_WORKTREES_DIR = "{parent}/worktrees/{repo}";

/** The worktree's folder; the gate checked the run has one, this checks it's still there. */
function worktreeOf(ctx: Context, run: RunStore): string {
  const wt = run.meta().get("WORKTREE");
  if (!wt || !ctx.files.isDir(wt)) throw new Refusal("no worktree yet: run 'rei-relay step <KEY> worktree'");
  return wt;
}

/** Runs the step's agent. Undefined when it worked, or the failure to record. */
/**
 * Where the agents' config comes from: the folder the run was started from, as intake used it. The
 * main checkout may name another model, one the backend no longer serves.
 */
function configSource(ctx: Context, meta: ReadonlyMap<string, string>): string {
  const folder = meta.get("FOLDER") || meta.get("WORKING");
  return folder && ctx.files.isDir(folder) ? folder : meta.get("REPO") ?? "";
}

function callAgent(ctx: Context, run: RunStore, step: StepName, out: string, workspace: string, prompt: string): StepResult | undefined {
  const meta = run.meta();
  const agent = agentOf(meta, step);
  const from = configSource(ctx, meta);
  const inCopy = workspace === meta.get("WORKTREE");
  if (inCopy && ctx.agents.refreshConfig(agent, from, workspace)) {
    run.appendStep({ at: ctx.clock.nowIso(), step: "config", result: "pass", seconds: 0, detail: `${agent}'s config taken again from ${from}: it changed there` });
  }
  const limit = limitSeconds(setting(ctx, AGENT_LIMIT.name), AGENT_LIMIT.defaultMinutes);
  const code = ctx.agents.run({
    agent, step, mode: modeOf(step), workspace, promptFile: prompt, outFile: run.path(out), errFile: run.path(`logs/${step}.err`),
    limitSeconds: limit,
  });
  if (code === TIMED_OUT) return fail(`${agent} did not finish in ${forHumans(limit ?? 0)} (${AGENT_LIMIT.name}): stopped, with every process it started`);
  if (code === 0) return undefined;
  // Not set up is the person's to fix, in the folder the config comes from: say what and where.
  const why = ctx.agents.explainFailure(agent, run.read(`logs/${step}.err`) ?? "", inCopy ? from : workspace);
  return fail(why ?? `${agent} failed, see logs/${step}.err`);
}

const text = (run: RunStore, file: string): string => run.read(file) ?? "";

function intake(ctx: Context, run: RunStore): StepResult {
  const meta = run.meta();
  const key = meta.get("KEY") ?? "";
  const template = ctx.files.read(join(ctx.paths.home, "templates", "TASK.md")) ?? "";
  const prompt = writePrompt(ctx, run, "intake", [["KEY", key], ["TEMPLATE", template], ["SOURCE", text(run, "SOURCE.md")]]);
  // The run's own worktree doesn't exist yet: the folder it was started from comes closest, while
  // it is still there.
  const folder = meta.get("FOLDER") || meta.get("WORKING");
  const where = folder && ctx.files.isDir(folder) ? folder : meta.get("REPO") ?? "";
  const failed = callAgent(ctx, run, "intake", "TASK.md", where, prompt);
  if (failed) return failed;
  const problem = taskProblem(text(run, "TASK.md"));
  if (problem) return fail(problem);
  return taskReady(run.read("TASK.md"), run.exists("approved/task"))
    ? pass("criteria taken from the source")
    : pass(`draft: review TASK.md, then 'rei-relay approve ${key} task'`);
}

function worktree(ctx: Context, run: RunStore): StepResult {
  const meta = run.meta();
  const key = meta.get("KEY") ?? "";
  const repo = meta.get("REPO") ?? "";
  const base = meta.get("BASE") ?? "";
  let branch = meta.get("BRANCH");
  const log = run.path("logs/worktree.out");
  // A review of a folder judges it as it is when the copy is made: a fix made after the run was
  // created, before anything ran, belongs in it. Nothing judged the old take, so nothing to void.
  const working = meta.get("WORKING");
  let took = "";
  if (branch && working && ctx.files.isDir(working)) {
    const now = ctx.vcs.snapshot(working, `refs/rei-relay/${key}`, branch);
    if (now && now !== branch) {
      run.appendMeta("BRANCH", now);
      took = ` (${working} taken as it is now: it changed since the run was created)`;
      branch = now;
    }
  }
  const plain = () => freeFolder(ctx, join(expandPath(setting(ctx, "RELAY_WORKTREES_DIR", DEFAULT_WORKTREES_DIR), repo, ctx.paths.userHome), key));
  let wt: string;
  if (branch) {
    // The branch is someone's work, often open in their own worktree, where git won't check it out
    // again. Audit a detached copy of its commit: the branch never moves, and the audit judges one
    // fixed version of it, diffed from where it left the base.
    wt = plain();
    if (!ctx.vcs.addWorktree(repo, ["--detach", wt, branch], log)) throw new Refusal(`could not check out ${branch}, see logs/worktree.out`);
    run.appendMeta("BRANCH_SHA", ctx.vcs.head(wt));
  } else if (ctx.files.exists(join(repo, ".wt-bro", "wt"))) {
    // The repo's own worktree tool knows its setup (links, installs): use it when there is one.
    const tool = join(repo, ".wt-bro", "wt");
    if (ctx.shell.exec(tool, ["feat", key, "--base", base, "--no-editor"], repo, log) !== 0) {
      throw new Refusal("could not create the worktree, see logs/worktree.out");
    }
    wt = ctx.shell.capture(tool, ["path", "feat", key], repo) ?? "";
  } else {
    wt = plain();
    if (!ctx.vcs.addWorktree(repo, ["-b", `feat/${key}`, wt, base], log)) throw new Refusal("could not create the worktree, see logs/worktree.out");
  }
  // Each agent sets the worktree up for itself, and says which of its folders aren't the change.
  const ignored = [...new Set(agentsOfRun(meta).flatMap((agent) => ctx.agents.prepareWorktree(agent, configSource(ctx, meta), wt)))];
  linkNodeModules(ctx, repo, wt);
  run.appendMeta("IGNORE", ignored.join(" "));
  run.appendMeta("WORKTREE", wt);
  // The audit diffs against this commit, so later moves of the base branch don't leak into it.
  run.appendMeta("BASE_SHA", branch ? ctx.vcs.mergeBase(repo, base, branch) : ctx.vcs.head(wt));
  return pass(wt + took);
}

/**
 * The run's copy goes next to the person's worktrees, named after the run. A review is often named
 * after the very worktree it reviews, whose folder is then taken: git refuses it, and it must never
 * be written into. The copy takes the next free name instead.
 */
function freeFolder(ctx: Context, path: string): string {
  if (!ctx.files.exists(path)) return path;
  for (let n = 1; ; n++) {
    const other = `${path}-relay${n > 1 ? `-${n}` : ""}`;
    if (!ctx.files.exists(other)) return other;
  }
}

/**
 * node_modules is git-ignored too, so verify in a new worktree can't find tsc or the test runner.
 * Link the main checkout's, as wt-bro does: an install per worktree is slow and rarely differs.
 */
function linkNodeModules(ctx: Context, repo: string, wt: string): void {
  const nm = join(repo, "node_modules");
  if (ctx.files.isDir(nm) && !ctx.files.exists(join(wt, "node_modules"))) ctx.files.symlink(nm, join(wt, "node_modules"));
}

function analyze(ctx: Context, run: RunStore): StepResult {
  const wt = worktreeOf(ctx, run);
  const prompt = writePrompt(ctx, run, "analyze", [["TASK", text(run, "TASK.md")]]);
  const failed = callAgent(ctx, run, "analyze", "ANALYSIS.md", wt, prompt);
  if (failed) return failed;
  switch (analysisStatus(run.read("ANALYSIS.md"))) {
    case "ready": return pass();
    case "blocked": return { result: "blocked", detail: "answer the questions in ANALYSIS.md, update TASK.md, rerun" };
    default: return fail("no STATUS line");
  }
}

function plan(ctx: Context, run: RunStore): StepResult {
  const wt = worktreeOf(ctx, run);
  const analysis = inWorkflow(run.meta(), "analyze")
    ? text(run, "ANALYSIS.md")
    : "None: this workflow has no analysis step. Read the code you need before planning.";
  // A new plan needs a new approval.
  run.remove("approved/plan");
  const prompt = writePrompt(ctx, run, "plan", [["TASK", text(run, "TASK.md")], ["ANALYSIS", analysis]]);
  const failed = callAgent(ctx, run, "plan", "PLAN.md", wt, prompt);
  if (failed) return failed;
  if (planFiles(text(run, "PLAN.md")).length === 0) return fail("PLAN.md lists no files");
  return pass(`review PLAN.md, then 'rei-relay approve ${run.meta().get("KEY") ?? ""} plan'`);
}

function implement(ctx: Context, run: RunStore): StepResult {
  const prompt = writePrompt(ctx, run, "implement", [["TASK", text(run, "TASK.md")], ["PLAN", text(run, "PLAN.md")]]);
  // Its own claims don't count: verify, scope and audit decide.
  return callAgent(ctx, run, "implement", "IMPLEMENT.md", worktreeOf(ctx, run), prompt) ?? pass();
}

function verify(ctx: Context, run: RunStore): StepResult {
  const wt = worktreeOf(ctx, run);
  const command =
    run.meta().get("VERIFY") ||
    defaultVerify(ctx.files.exists(join(wt, "package.json")), ctx.files.exists(join(wt, "tsconfig.json")));
  if (!command) throw new Refusal(`no verify command: pass --verify to 'rei-relay new', or add VERIFY=<cmd> to ${run.path("meta")}`);
  const limit = verifyLimit(ctx);
  const code = ctx.shell.run(command, wt, run.path("verify.log"), limit);
  // After it ran: whatever the command itself wrote is part of what it judged.
  recordChecked(ctx, run);
  // What the auditor is told about verify: the command, its exit code and the end of its output,
  // where test runners print their totals.
  const log = text(run, "verify.log").replace(/\n$/, "");
  const tail = log ? `${log.split("\n").slice(-25).join("\n")}\n` : "";
  const summary = `Command: ${command}\nResult: exit ${code}\nLast lines of its output:\n${tail}`;
  run.write("verify-summary.txt", summary);
  if (code === TIMED_OUT) return fail(`'${command}' did not finish in ${forHumans(limit ?? 0)} (${VERIFY_LIMIT.name}): stopped. A test runner in watch mode never ends: run it once (vitest run)`);
  if (code !== 0) return fail(`'${command}' exited ${code}, see verify.log`);
  const looks = lookAtTestChanges(ctx, run, wt);
  if (!looks.ok) {
    run.write("verify-summary.txt", `${summary}${looks.summary}`);
    return fail(looks.detail ?? looks.summary);
  }
  const tests = checkNewTests(ctx, run, command, wt);
  run.write("verify-summary.txt", `${summary}${tests.summary}\n${looks.summary}`);
  if (!tests.ok) return fail(tests.detail ?? tests.summary);
  return pass([tests.detail, looks.detail].filter(Boolean).join("; ") || undefined);
}

function scope(ctx: Context, run: RunStore): StepResult {
  const wt = worktreeOf(ctx, run);
  const changed = ctx.vcs.changedFiles(wt, run.meta().get("BASE_SHA") ?? "", ignoredOf(run.meta()));
  run.write("changed-files.txt", changed.map((f) => `${f}\n`).join(""));
  recordChecked(ctx, run);
  if (changed.length === 0) return fail("nothing changed");
  // A file a person accepted outside the plan counts as planned: they said why, in the history.
  const accepted = acceptedOutside(run.snapshot().steps);
  const outside = outsidePlan(changed, planFiles(text(run, "PLAN.md")));
  const extra = outside.filter((f) => !accepted.has(f));
  if (extra.length > 0) return fail(`outside the plan: ${extra.join(" ")}`);
  return pass(outside.length ? `${changed.length} files, ${outside.length} accepted outside it` : `${changed.length} files, all in the plan`);
}

/** For a change written outside rei-relay: what it is made of, the folder's commits and its work in progress. */
function outsideClaims(ctx: Context, meta: ReadonlyMap<string, string>, base: string): string {
  const folder = meta.get("WORKING");
  const head = meta.get("BRANCH");
  if (!folder || !head) return "None: the change was written outside rei-relay.\n";
  const repo = meta.get("REPO") ?? "";
  const commits = ctx.vcs.commits(repo, base, head);
  const wip = commits.find((c) => c.subject === WIP_SUBJECT);
  return outsideWork(folder, commits, wip ? ctx.vcs.filesOf(repo, wip.sha) : []);
}

function audit(ctx: Context, run: RunStore): StepResult {
  const wt = worktreeOf(ctx, run);
  const meta = run.meta();
  const base = meta.get("BASE_SHA") ?? "";
  const locks = lockfiles(ctx.vcs.changedFiles(wt, base, ignoredOf(meta)));
  const diff = ctx.vcs.fullDiff(wt, base, [...ignoredOf(meta), ...locks]);
  run.write("change.diff", diff);
  const tooBig = diffTooBig(Buffer.byteLength(diff), Number(meta.get("DIFF_MAX_CHARS") || DEFAULT_DIFF_MAX_CHARS));
  if (tooBig) throw new Refusal(tooBig);
  // The implementer's own reports, for the auditor to check rather than trust.
  let claims = run.read("IMPLEMENT.md") ?? "";
  if (run.exists("FIX.md")) claims += `\nAfter the fix round:\n${text(run, "FIX.md")}`;
  if (claims.length === 0) claims = outsideClaims(ctx, meta, base);
  run.write("claims.md", claims);
  const accepted = [...acceptedOutside(run.snapshot().steps)];
  // The auditor judges these files too, knowing a person let them in and why.
  const planText = (run.exists("PLAN.md") ? text(run, "PLAN.md") : "No plan: this change was written outside rei-relay. Judge it against the task alone.") +
    (accepted.length ? `\n\nFiles changed outside the plan, accepted by the person (judge them too):\n${accepted.map(([f, why]) => `- ${f}: ${why}`).join("\n")}\n` : "");
  const prompt = writePrompt(ctx, run, "audit", [
    ["TASK", text(run, "TASK.md")], ["PLAN", planText], ["VERIFY", text(run, "verify-summary.txt")],
    // Told, not shown: the template has one place for the change, and this is part of it.
    ["CLAIMS", claims], ["DIFF", locks.length ? `${diff}\n(Also changed, left out of this diff because the package manager generates them: ${locks.join(" ")})\n` : diff],
  ]);
  const failed = callAgent(ctx, run, "audit", "AUDIT.md", wt, prompt);
  if (failed) return failed;
  switch (auditVerdict(run.read("AUDIT.md"))) {
    case "pass": return pass();
    case "changes":
      return fail(inWorkflow(meta, "fix") ? `changes requested: rei-relay step ${meta.get("KEY") ?? ""} fix` : "changes requested: read AUDIT.md");
    default: return fail("no VERDICT line");
  }
}

function fix(ctx: Context, run: RunStore): StepResult {
  const prompt = writePrompt(ctx, run, "fix", [["TASK", text(run, "TASK.md")], ["PLAN", text(run, "PLAN.md")], ["AUDIT", text(run, "AUDIT.md")]]);
  return callAgent(ctx, run, "fix", "FIX.md", worktreeOf(ctx, run), prompt) ?? pass("now: verify, scope, audit");
}

export const STEPS: Record<StepName, (ctx: Context, run: RunStore) => StepResult> = {
  intake, worktree, analyze, plan, implement, verify, scope, audit, fix,
};
