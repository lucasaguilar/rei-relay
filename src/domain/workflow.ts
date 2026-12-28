// Workflows: which steps a run takes and who does them. A workflow is a KEY=value file:
//   DESCRIPTION       one line for 'rei-relay workflows'
//   STEPS             the steps it runs, in order
//   AGENT_<STEP>      who does that step (rei, claude or a custom agent)
//   ALLOW_SELF_AUDIT  1 lets the auditor be the agent that implemented
//   BRANCH            required: the run audits an existing branch (rei-relay new --branch)

import type { Meta } from "./run-files.js";

export const ALL_STEPS = [
  "intake", "worktree", "analyze", "plan", "implement", "verify", "scope", "audit", "fix",
] as const;
export type StepName = (typeof ALL_STEPS)[number];

export const WORKFLOW_KEYS: readonly string[] = [
  "DESCRIPTION", "STEPS", "ALLOW_SELF_AUDIT", "BRANCH",
  "AGENT_INTAKE", "AGENT_ANALYZE", "AGENT_PLAN", "AGENT_IMPLEMENT", "AGENT_FIX", "AGENT_AUDIT",
];
export const DEFAULT_WORKFLOW = "full";

export const isStepName = (s: string): s is StepName => (ALL_STEPS as readonly string[]).includes(s);
export const validName = (name: string): boolean => /^[a-z0-9_-]+$/.test(name);

/** KEY=value lines; the last value of a key wins; one pair of surrounding quotes is decoration. */
export function parseKeyValues(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of text.split("\n")) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2] as string;
    const quoted = /^"(.*)"$/.exec(value) ?? /^'(.*)'$/.exec(value);
    if (quoted) value = quoted[1] as string;
    values.set(m[1] as string, value);
  }
  return values;
}

const words = (s: string | undefined): string[] => (s ?? "").split(/\s+/).filter(Boolean);

export interface WorkflowCheck {
  readonly error?: string;
  readonly warnings: readonly string[];
}

/**
 * Refuses a workflow that would skip what makes a run trustworthy: every run ends in verify and
 * an audit, and code written by an agent is always held to a plan and its files.
 */
export function checkWorkflow(values: ReadonlyMap<string, string>, label: string): WorkflowCheck {
  const warnings = [...values.keys()].filter((k) => !WORKFLOW_KEYS.includes(k)).map((k) => `${label}: ignored ${k}`);
  const fail = (error: string): WorkflowCheck => ({ error: `${label}: ${error}`, warnings });
  const steps = words(values.get("STEPS"));
  if (steps.length === 0) return fail("no STEPS");
  for (const s of steps) if (!isStepName(s)) return fail(`unknown step '${s}'`);
  for (const s of ["intake", "worktree", "verify", "audit"]) if (!steps.includes(s)) return fail(`a workflow needs ${s}`);
  if (steps.includes("implement")) {
    for (const s of ["plan", "scope"]) if (!steps.includes(s)) return fail(`implement needs ${s}, to hold the code to a plan`);
  }
  if (steps.includes("fix") && !steps.includes("implement")) return fail("fix needs implement");
  return { warnings };
}

export const workflowSteps = (values: ReadonlyMap<string, string>): StepName[] =>
  words(values.get("STEPS")).filter(isStepName);

/** A run's steps; runs from before workflows had every step. */
export function stepsOf(meta: Meta): readonly string[] {
  const steps = words(meta.get("STEPS"));
  return steps.length > 0 ? steps : ALL_STEPS;
}

export const inWorkflow = (meta: Meta, step: string): boolean => stepsOf(meta).includes(step);
