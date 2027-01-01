// What 'rei-relay run' does next. The answer is a function of the run's files, never an agent's
// choice: the same state always gives the same next step, which is why an agent driving rei-relay
// adds nothing here.

import { auditAskedChanges, taskReady } from "./agent-output.js";
import { CODE_CHANGES, lastResult, passedSince, ranSince } from "./history.js";
import { exists, newer, planApproved, type RunSnapshot } from "./snapshot.js";
import { inWorkflow, type StepName } from "./workflow.js";

/** What a person has to do: approve the task, answer the analysis' questions, approve the plan. */
export type WaitReason = "task" | "answer" | "plan";

export type Next =
  | { readonly kind: "step"; readonly step: StepName }
  | { readonly kind: "wait"; readonly reason: WaitReason; readonly message: string }
  // <folder>: the review's own folder, where the audit's findings get fixed (the page words it).
  | { readonly kind: "stop"; readonly message: string; readonly folder?: string }
  | { readonly kind: "done"; readonly message: string };

const step = (s: StepName): Next => ({ kind: "step", step: s });

export function nextStep(s: RunSnapshot): Next {
  const { key, meta, steps } = s;
  if (lastResult(steps, "intake") !== "pass") return step("intake");
  if (!taskReady(s.task, exists(s, "approved/task"))) {
    return { kind: "wait", reason: "task", message: `review TASK.md, then: rei-relay approve ${key} task` };
  }
  if (!meta.get("WORKTREE")) return step("worktree");

  if (inWorkflow(meta, "analyze")) {
    const analyzed = lastResult(steps, "analyze");
    // A TASK.md edited after the analysis is a new task: for a blocked analysis, it's the answer.
    if (analyzed === "pass" && newer(s, "TASK.md", "ANALYSIS.md")) return step("analyze");
    if (analyzed === "blocked") {
      if (answeredAnalysis(s)) return step("analyze");
      return { kind: "wait", reason: "answer", message: `answer the questions in ANALYSIS.md in TASK.md, then: rei-relay run ${key}` };
    }
    if (analyzed !== "pass") return step("analyze");
  }

  if (inWorkflow(meta, "plan")) {
    if (!passedSince(steps, "plan", ["analyze"]) || newer(s, "TASK.md", "PLAN.md")) return step("plan");
    if (!planApproved(s)) return { kind: "wait", reason: "plan", message: `review PLAN.md, then: rei-relay approve ${key} plan` };
  }
  if (inWorkflow(meta, "implement") && !passedSince(steps, "implement", ["approve-plan"])) return step("implement");
  if (!passedSince(steps, "verify", CODE_CHANGES)) return step("verify");
  if (inWorkflow(meta, "scope") && !passedSince(steps, "scope", CODE_CHANGES)) return step("scope");

  const checks = [...CODE_CHANGES, "verify", "scope"];
  // A review has no plan: its contract is TASK.md alone. Edited after the audit, often because the
  // task left out part of the work, it is a new contract, and the audit judges the same code again.
  if (!inWorkflow(meta, "plan") && ranSince(steps, "audit", checks) && newer(s, "TASK.md", "AUDIT.md")) return step("audit");
  if (passedSince(steps, "audit", checks)) {
    return {
      kind: "done",
      message: inWorkflow(meta, "implement")
        ? "the audit passed after the last code change: review the diff and commit"
        : "the audit passed: the branch is ready for your review",
    };
  }
  if (!ranSince(steps, "audit", checks)) return step("audit");
  // The audit judged this code and failed. One fix round, then a person decides.
  if (auditAskedChanges(s.audit)) {
    if (inWorkflow(meta, "fix") && lastResult(steps, "fix") === undefined) return step("fix");
    // A review of a folder is fixed where the work is, then taken again into this same run.
    const folder = meta.get("WORKING");
    if (folder) return { kind: "stop", folder, message: `the audit asked for changes: fix them in ${folder}, then: rei-relay retake ${key}; or, if the task left out part of the work, edit TASK.md and the audit judges again` };
    return { kind: "stop", message: "the audit asked for changes: review AUDIT.md yourself" };
  }
  // No verdict (the auditor crashed, timed out, or wrote none): it judged nothing, so it runs again.
  return step("audit");
}

/** The analysis asked questions and TASK.md changed after it: the answers are in, analyze runs again. */
export function answeredAnalysis(s: RunSnapshot): boolean {
  return lastResult(s.steps, "analyze") === "blocked" && newer(s, "TASK.md", "ANALYSIS.md");
}

/**
 * What a person may edit now: the document a gate waits on them for, and their notes. TASK.md stays
 * theirs while the analysis is blocked, answered or not: a first answer is often not the last one,
 * and the next analyze reads whatever TASK.md says then. And on a review the audit stopped.
 */
export function editableDocs(s: RunSnapshot): string[] {
  const next = nextStep(s);
  const gate = next.kind === "wait" ? (next.reason === "plan" ? "PLAN.md" : "TASK.md")
    : lastResult(s.steps, "analyze") === "blocked" ? "TASK.md"
    // A stopped review: the audit's findings are often the task's gaps, fixed in TASK.md itself.
    : next.kind === "stop" && !inWorkflow(s.meta, "plan") ? "TASK.md" : undefined;
  return gate ? [gate, "NOTES.md"] : ["NOTES.md"];
}
