// What the report shows about a run, read from its files. Pure, like domain/: it gets the run as
// data and decides nothing. The "what's next" line comes from domain/next-step.ts, so the page
// and 'rei-relay run' can never disagree about what the run waits for.

import { AGENT_STEPS, agentOf } from "../domain/agents.js";
import { answeredAnalysis, nextStep } from "../domain/next-step.js";
import type { StepRecord } from "../domain/run-files.js";
import type { RunSnapshot } from "../domain/snapshot.js";
import { inWorkflow } from "../domain/workflow.js";
import type { Text } from "./text.js";

/** A run as the report needs it: its snapshot, its files' text, and the names in its folder. */
export interface RunSource {
  readonly dir: string;
  readonly snapshot: RunSnapshot;
  read(file: string): string;
  readonly files: readonly string[];
  /** Where your own agent can help (the run's worktree, else your folder), and how it reads the
   *  run's evidence there: through the project's .hub link, else by the whole path. */
  readonly agent?: { readonly dir: string; readonly evidence: string; readonly viaHub: boolean; readonly repo: string };
  /** The names in the run's logs/ folder. */
  readonly logs?: readonly string[];
  /** Something holds the run's lock now: a step of it is running. */
  readonly busy?: boolean;
  /** Where the run works: its worktree as it is now, and the branch checked out there. */
  readonly where?: { readonly worktree?: string; readonly branch?: string; readonly gone?: boolean };
  /** The worktree's code differs from what the last check saw, and no step of the run changed it. */
  readonly unchecked?: boolean;
  /** TASK.md or PLAN.md changed outside rei-relay, not in the history yet: the next step records it. */
  readonly editedOutside?: readonly string[];
  /** A review's folder, when its files are no longer the take the checks judged. */
  readonly folderChanged?: string;
}

export interface Row extends StepRecord {
  readonly actor: string;
  /** The same step, run again later: this row's result and advice no longer apply. */
  readonly supersededBy: StepRecord | undefined;
}

// Who acts in each step: the agent fixed in the run's meta, rei-relay's own checks, or you.
const actorOf = (step: string, meta: RunSnapshot["meta"]): string =>
  step.startsWith("approve") || step.startsWith("edit-") ? "you" : (AGENT_STEPS as readonly string[]).includes(step) ? agentOf(meta, step) : "relay";

export function rows(s: RunSnapshot): Row[] {
  return s.steps.map((r, i) => ({
    ...r,
    actor: actorOf(r.step, s.meta),
    supersededBy: s.steps.slice(i + 1).find((x) => x.step === r.step),
  }));
}

// Colour classes exist for the built-in actors; any other agent is a custom one.
export const actorCls = (a: string): string => (["rei", "claude", "relay", "you"].includes(a) ? `a-${a}` : "a-custom");
export const actorLabel = (a: string): string => ({ rei: "REI", claude: "Claude" })[a] ?? a;
export const agentsIn = (rs: readonly Row[]): string[] => [...new Set(rs.map((r) => r.actor).filter((a) => a !== "relay" && a !== "you"))];
export const secondsBy = (rs: readonly Row[], actor: string): number =>
  rs.filter((r) => r.actor === actor).reduce((t, r) => t + r.seconds, 0);
export const approvals = (rs: readonly Row[]): number => rs.filter((r) => r.step.startsWith("approve-")).length;
export const notPassedNow = (rs: readonly Row[]): number => rs.filter((r) => r.result !== "pass" && !r.supersededBy).length;

/** The run's state in the words the person needs, with its colour: ok, warn or bad. */
/** The step a moving run is on: the one it would run next. */
export function movingStep(s: RunSnapshot): string | undefined {
  const next = nextStep(s);
  return next.kind === "step" ? next.step : undefined;
}

/** What the run waits on you for, if it does. */
export function waitingFor(s: RunSnapshot): "task" | "plan" | "answer" | undefined {
  const next = nextStep(s);
  return next.kind === "wait" ? next.reason : undefined;
}

export function stateOf(s: RunSnapshot, t: Text): [string, string] {
  const next = nextStep(s);
  switch (next.kind) {
    case "done":
      return ["ok", inWorkflow(s.meta, "implement") ? t.state.done : t.state.doneReview];
    case "wait":
      return ["warn", { task: t.state.approveTask, answer: t.state.answer, plan: t.state.approvePlan }[next.reason]];
    case "stop":
      // The message is the CLI's, in English: the page has its own words for the review's stop.
      return ["bad", t.state.stopped(next.folder ? t.state.auditFixIn(next.folder, `rei-relay retake ${s.key}`) : next.message)];
    case "step": {
      // A step that runs next because it failed is the news, not the command to rerun it.
      const last = [...s.steps].reverse().find((r) => r.step === next.step);
      // Answered in TASK.md: the blocked analysis is behind you, running it again is what's next.
      if (next.step === "analyze" && answeredAnalysis(s)) return ["warn", t.state.answered(`rei-relay run ${s.key}`)];
      if (last && last.result !== "pass") return ["bad", t.state.failed(`${last.step} ${last.result}`, last.detail)];
      return ["warn", t.state.next(next.step, `rei-relay run ${s.key}`)];
    }
  }
}

const plainCells = (line: string): string[] => line.split("|").slice(1, -1).map((c) => c.trim());
const stripMd = (s: string): string => s.replace(/\*\*/g, "").replace(/^[-*]\s*/, "").trim();

/** The criteria as TASK.md states them: "- [ ] AC1: text". */
export const criteria = (task: string): { n: string; text: string }[] =>
  [...task.matchAll(/^- \[[ x]\] AC(\d+):\s*(.*)$/gm)].map((m) => ({ n: m[1] ?? "", text: m[2] ?? "" }));

// How an auditor marks a criterion, put in the words verdict() reads: yes, no, partly. Only the
// mark is changed; what follows it ("yes, on the implementer's report") stays, as it can matter.
// Longest first, so "not met" is never read as "no", and a mark must end at a separator.
// A run in Spanish asks its auditor to keep yes/partly/no; a translated mark is read all the same.
const MARK = /^(✅|✔️?|❌|✗|⚠️?|not met|partly met|partially|partly|yes|no cumple|parcialmente|parcial|cumple|sí|si|no|met)(?=$|[\s,:;.—-])[\s,:;.—-]*/i;
function plainMark(raw: string): string {
  return raw.trim()
    .replace(/^(✅|✔️?|met\b)/i, "yes")
    .replace(/^(❌|✗|not met\b|no cumple(?=$|[^\p{L}]))/iu, "no")
    .replace(/^(cumple|sí|si)(?=$|[^\p{L}])/iu, "yes")
    .replace(/^(⚠️?|partially\b|parcialmente(?=$|[^\p{L}])|parcial(?=$|[^\p{L}]))/iu, "partly");
}

/**
 * The auditor's result for each criterion. Auditors write them their own way, so both are read:
 * a table whose first cell starts with ACn (REI's), and a line that starts with it, as a list
 * ("- **AC1 (met):** ..." or "AC1: yes, ..."). The first mention of a criterion wins.
 */
export function auditRows(audit: string): Record<string, { met: string; where: string }> {
  const out: Record<string, { met: string; where: string }> = {};
  for (const line of audit.split("\n")) {
    if (line.startsWith("|")) {
      const cells = plainCells(line);
      const n = /^AC\s*(\d+)/.exec(stripMd(cells[0] ?? ""))?.[1];
      if (n && !out[n]) out[n] = { met: plainMark(cells[1] ?? ""), where: cells.slice(2).join(" · ") };
      continue;
    }
    const item = /^AC\s*(\d+)\s*(?:\(([^)]*)\))?\s*:\s*(.*)$/.exec(stripMd(line));
    if (!item || out[item[1] as string]) continue;
    const [, n, inParens, rest = ""] = item;
    const mark = inParens ?? MARK.exec(rest)?.[1] ?? "";
    const where = inParens ? rest : rest.replace(MARK, "");
    out[n as string] = { met: plainMark(mark), where: where.trim() };
  }
  return out;
}

/** The implementer's own line about a criterion, wherever it wrote it (a table or a list). */
export function claimFor(implement: string, n: string): string {
  const re = new RegExp(`\\bAC${n}\\b`);
  const line = implement.split("\n").find((l) => re.test(l));
  if (!line) return "";
  const text = line.startsWith("|") ? plainCells(line).slice(1).join(" · ") : stripMd(line);
  return text.replace(new RegExp(`^AC${n}:?\\s*`), "");
}

/** green: met, nothing resting on a claim. amber: met on the implementer's word, or partly. red: not met or not mentioned. */
export function verdict(met: string, t: Text): [string, string] {
  const m = met.toLowerCase();
  if (!m) return ["bad", t.notInAudit];
  if (/^no\b/.test(m)) return ["bad", met];
  if (/partly|report|claim|rests on|unverified/.test(m)) return ["warn", met];
  if (/^yes\b/.test(m)) return ["ok", met];
  return ["warn", met];
}

/** The paths quoted under "## Files" in the plan, as the report shows them. */
export function planFiles(plan: string): string[] {
  const sec = plan.split(/^## /m).find((s) => s.startsWith("Files"));
  return sec ? [...new Set([...sec.matchAll(/`([^`]+)`/g)].map((m) => (m[1] ?? "").replace(/^\.\//, "")))] : [];
}

/** The tab a run's page opens on: the document a gate waits on you for, the change once it's
 *  done, else the summary. */
export function firstTab(s: RunSnapshot): "summary" | "docs" | "change" {
  if (waitingFor(s) || answeredAnalysis(s)) return "docs";
  return nextStep(s).kind === "done" ? "change" : "summary";
}
