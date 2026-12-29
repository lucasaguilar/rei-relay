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
  | { readonly kind: "stop"; readonly message: string }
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
      if (newer(s, "TASK.md", "ANALYSIS.md")) return step("analyze");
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
    return { kind: "stop", message: "the audit asked for changes: review AUDIT.md yourself" };
  }
  // No verdict (the auditor crashed, timed out, or wrote none): it judged nothing, so it runs again.
  return step("audit");
}
