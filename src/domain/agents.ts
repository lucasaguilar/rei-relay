// Who does each step. A step needs one of two things from an agent: an answer (read mode:
// intake, analyze, plan, audit) or edits to the worktree (edit mode: implement, fix). rei and
// claude are built in; any other name is a custom agent, a command per mode from the user config.

import type { Meta } from "./run-files.js";
import { inWorkflow, stepsOf } from "./workflow.js";

export const AGENT_STEPS = ["intake", "analyze", "plan", "implement", "fix", "audit"] as const;
export type AgentStep = (typeof AGENT_STEPS)[number];
export type Mode = "read" | "edit";
export const BUILT_IN_AGENTS: readonly string[] = ["rei", "claude"];

/** The key form of a name: AGENT_<STEP>, RELAY_AGENT_CMD_<NAME>_<MODE>. */
export const upper = (s: string): string => s.toUpperCase().replace(/-/g, "_");

export const defaultAgent = (step: string): string =>
  step === "plan" || step === "implement" || step === "fix" ? "claude" : "rei";

export const modeOf = (step: string): Mode => (step === "implement" || step === "fix" ? "edit" : "read");

export const customCommandKey = (agent: string, mode: Mode): string => `RELAY_AGENT_CMD_${upper(agent)}_${upper(mode)}`;

/** Why <agent> can't do <step>, or undefined when it can. */
export function agentProblem(step: string, agent: string, settings: ReadonlyMap<string, string>): string | undefined {
  if (BUILT_IN_AGENTS.includes(agent)) return undefined;
  if (!/^[a-z0-9_-]+$/.test(agent)) return `agent '${agent}' for ${step}: names use a-z, 0-9, - and _`;
  const key = customCommandKey(agent, modeOf(step));
  if (!settings.get(key)) return `agent '${agent}' for ${step} needs a command: set ${key} in your config`;
  return undefined;
}

export interface AgentSources {
  /** What the environment of the 'new' command said, before any config file was read. */
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly workflow: ReadonlyMap<string, string>;
  /** The user's settings (config files, plus the environment). */
  readonly settings: ReadonlyMap<string, string>;
}

/**
 * The run's agents, fixed when it starts so a run never changes hands halfway. Who wins: the
 * environment (this one command), then the workflow (this kind of run), then your config (your
 * usual choice), then the default. Only the workflow's steps are checked: review never implements.
 */
export function resolveAgents(
  steps: readonly string[],
  sources: AgentSources,
): { agents: Record<AgentStep, string>; error?: string } {
  const agents = {} as Record<AgentStep, string>;
  let error: string | undefined;
  for (const step of AGENT_STEPS) {
    const key = `AGENT_${upper(step)}`;
    const agent =
      sources.env[`RELAY_${key}`] || sources.workflow.get(key) || sources.settings.get(`RELAY_${key}`) || defaultAgent(step);
    agents[step] = agent;
    if (!error && steps.includes(step)) error = agentProblem(step, agent, sources.settings);
  }
  return error ? { agents, error } : { agents };
}

/** The agent recorded in the run; runs from before agents were recorded use the old split. */
export const agentOf = (meta: Meta, step: string): string => meta.get(`AGENT_${upper(step)}`) || defaultAgent(step);

/** Every agent the run's workflow calls, once each. */
export const agentsOfRun = (meta: Meta): string[] =>
  [...new Set(stepsOf(meta).filter((s) => (AGENT_STEPS as readonly string[]).includes(s)).map((s) => agentOf(meta, s)))];

/**
 * The worktree folders that belong to the run's agents, not to the change: what the worktree step
 * recorded as IGNORE. A run from before it has none recorded, and only REI kept files there then.
 */
export function ignoredOf(meta: Meta): string[] {
  const recorded = meta.get("IGNORE");
  if (recorded !== undefined) return recorded.split(" ").filter(Boolean);
  return agentsOfRun(meta).includes("rei") ? [".rei/"] : [];
}

/** An agent never audits its own work: the point of the audit is a second opinion. */
export function selfAuditProblem(meta: Meta, allowedByEnv: boolean): string | undefined {
  if (allowedByEnv || meta.get("SELF_AUDIT") === "allowed") return undefined;
  const auditor = agentOf(meta, "audit");
  for (const step of ["implement", "fix"]) {
    if (inWorkflow(meta, step) && agentOf(meta, step) === auditor) {
      return `${auditor} did ${step} and would audit it too: pick another auditor (RELAY_AGENT_AUDIT), or set RELAY_ALLOW_SELF_AUDIT=1`;
    }
  }
  return undefined;
}
