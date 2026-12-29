// What must be true before a step may run. A refusal is not a failed step: nothing ran, nothing
// is recorded, and the message says what to do instead.

import { selfAuditProblem } from "./agents.js";
import { auditAskedChanges, taskReady } from "./agent-output.js";
import { CODE_CHANGES, lastResult, passedSince } from "./history.js";
import { exists, hasContent, newer, type RunFile, type RunSnapshot } from "./snapshot.js";
import { inWorkflow, stepsOf, type StepName } from "./workflow.js";

export interface GateOptions {
  /** RELAY_ALLOW_SELF_AUDIT=1 in the environment of this command. */
  readonly allowSelfAudit: boolean;
}

const missing = (s: RunSnapshot, f: RunFile): string | undefined =>
  hasContent(s, f) ? undefined : `${f} is missing: run the step that writes it first`;

/** Why <step> may not run now, or undefined when it may. */
export function refusal(step: StepName, s: RunSnapshot, options: GateOptions): string | undefined {
  const { key, meta, steps } = s;
  if (!inWorkflow(meta, step)) {
    return `${step} is not a step of the ${meta.get("WORKFLOW") ?? ""} workflow: ${stepsOf(meta).join(" ")}`;
  }
  const codeChanges = CODE_CHANGES;
  // Whether the folder is still there is the adapter's to check; the run must at least have one.
  if (step !== "intake" && step !== "worktree" && !meta.get("WORKTREE")) {
    return "no worktree yet: run 'rei-relay step <KEY> worktree'";
  }
  switch (step) {
    case "intake":
      return missing(s, "SOURCE.md");
    case "worktree":
      if (!taskReady(s.task, exists(s, "approved/task"))) {
        return `the task is not approved: review TASK.md, then 'rei-relay approve ${key} task'`;
      }
      if (meta.get("WORKTREE")) return `this run already has a worktree: ${meta.get("WORKTREE")}`;
      return undefined;
    case "analyze":
      return missing(s, "TASK.md");
    case "plan":
      if (!inWorkflow(meta, "analyze")) return undefined;
      return missing(s, "ANALYSIS.md") ?? (lastResult(steps, "analyze") === "pass" ? undefined : "the analysis is not ready");
    case "implement":
      if (!exists(s, "approved/plan")) return `the plan is not approved: 'rei-relay approve ${key} plan'`;
      if (newer(s, "TASK.md", "approved/plan")) {
        return `TASK.md changed after the plan was approved: rerun 'rei-relay step ${key} plan' and approve again`;
      }
      if (newer(s, "PLAN.md", "approved/plan")) {
        return `PLAN.md changed after it was approved: read it and run 'rei-relay approve ${key} plan' again`;
      }
      return undefined;
    case "verify":
      return undefined;
    case "scope":
      return missing(s, "PLAN.md");
    case "audit": {
      const self = selfAuditProblem(meta, options.allowSelfAudit);
      if (self) return self;
      if (!passedSince(steps, "verify", codeChanges)) return "verify has not passed since the last code change: run verify first";
      // A file outside the plan is a decision for the person (widen the plan or revert), not the auditor.
      if (inWorkflow(meta, "scope") && !passedSince(steps, "scope", codeChanges)) {
        return "scope has not passed since the last code change: run scope first";
      }
      return undefined;
    }
    case "fix":
      if (!auditAskedChanges(s.audit)) return "the last audit did not ask for changes";
      // One round only: if a second audit still fails, a person looks. Agents arguing in a loop burn time.
      if (lastResult(steps, "fix") !== undefined) return "fix already ran once: review AUDIT.md yourself";
      return undefined;
  }
}

/** A diff this big is audited worse and usually means the task should have been split. */
export function diffTooBig(size: number, max: number): string | undefined {
  return size <= max
    ? undefined
    : `the diff is ${size} chars, over ${max}: split the task (or raise RELAY_DIFF_MAX_CHARS in .rei-relay/config)`;
}
