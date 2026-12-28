import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { agentProblem, agentOf, ignoredOf, resolveAgents, selfAuditProblem } from "./agents.js";
import { checkWorkflow, inWorkflow, parseKeyValues, stepsOf, workflowSteps } from "./workflow.js";

const check = (text: string) => checkWorkflow(parseKeyValues(text), "wf");
const WORKFLOWS = join(import.meta.dirname, "../../workflows");

describe("checkWorkflow", () => {
  it("accepts every built-in workflow", () => {
    for (const f of readdirSync(WORKFLOWS)) {
      expect(check(readFileSync(join(WORKFLOWS, f), "utf8")), f).toEqual({ warnings: [] });
    }
  });

  it("refuses dropping what makes a run trustworthy", () => {
    expect(check("").error).toBe("wf: no STEPS");
    expect(check("STEPS=intake worktree verify").error).toBe("wf: a workflow needs audit");
    expect(check("STEPS=intake worktree plan implement verify audit").error).toBe("wf: implement needs scope, to hold the code to a plan");
    expect(check("STEPS=intake worktree verify audit fix").error).toBe("wf: fix needs implement");
    expect(check("STEPS=intake worktree deploy verify audit").error).toBe("wf: unknown step 'deploy'");
  });

  it("warns about keys it does not know", () => {
    expect(check("STEPS=intake worktree verify audit\nTIMEOUT=5").warnings).toEqual(["wf: ignored TIMEOUT"]);
  });

  it("gives a run without STEPS every step, as before workflows", () => {
    expect(stepsOf(new Map())).toHaveLength(9);
    expect(inWorkflow(new Map([["STEPS", "intake worktree verify audit"]]), "plan")).toBe(false);
    expect(workflowSteps(parseKeyValues('STEPS="intake worktree verify audit"'))).toEqual(["intake", "worktree", "verify", "audit"]);
  });
});

describe("resolveAgents", () => {
  const all = ["intake", "analyze", "plan", "implement", "verify", "scope", "audit", "fix"];
  const sources = (env: Record<string, string>, wf: string, settings: Record<string, string>) => ({
    env,
    workflow: parseKeyValues(wf),
    settings: new Map(Object.entries(settings)),
  });

  it("uses the default split when nothing is set", () => {
    const { agents } = resolveAgents(all, sources({}, "", {}));
    expect(agents).toEqual({ intake: "rei", analyze: "rei", plan: "claude", implement: "claude", fix: "claude", audit: "rei" });
  });

  it("ranks the environment over the workflow over your config", () => {
    const s = sources({ RELAY_AGENT_AUDIT: "claude" }, "AGENT_AUDIT=rei\nAGENT_PLAN=rei", { RELAY_AGENT_PLAN: "claude", RELAY_AGENT_FIX: "rei" });
    const { agents } = resolveAgents(all, s);
    expect([agents.audit, agents.plan, agents.fix]).toEqual(["claude", "rei", "rei"]);
  });

  it("refuses a custom agent without a command for its mode, only for steps the workflow runs", () => {
    const s = sources({ RELAY_AGENT_IMPLEMENT: "codex" }, "", { RELAY_AGENT_CMD_CODEX_READ: "codex ask" });
    expect(resolveAgents(all, s).error).toBe("agent 'codex' for implement needs a command: set RELAY_AGENT_CMD_CODEX_EDIT in your config");
    expect(resolveAgents(["intake", "worktree", "verify", "audit"], s).error).toBeUndefined();
  });

  it("refuses a name that can't be a key", () => {
    expect(agentProblem("plan", "my agent", new Map())).toBe("agent 'my agent' for plan: names use a-z, 0-9, - and _");
  });
});

describe("selfAuditProblem", () => {
  it("refuses the implementer as auditor, but not in a workflow that never implements", () => {
    const meta = new Map([["AGENT_IMPLEMENT", "rei"], ["AGENT_AUDIT", "rei"]]);
    expect(selfAuditProblem(meta, false)).toMatch(/^rei did implement/);
    expect(selfAuditProblem(new Map([...meta, ["STEPS", "intake worktree verify audit"]]), false)).toBeUndefined();
  });

  it("reads old runs with the old split", () => {
    expect(agentOf(new Map(), "implement")).toBe("claude");
    expect(selfAuditProblem(new Map(), false)).toBeUndefined();
  });
});

describe("ignoredOf", () => {
  const meta = (m: Record<string, string>) => new Map(Object.entries(m));

  it("is what the worktree step recorded", () => {
    expect(ignoredOf(meta({ IGNORE: ".rei/ .pi/", AGENT_IMPLEMENT: "claude" }))).toEqual([".rei/", ".pi/"]);
    expect(ignoredOf(meta({ IGNORE: "", AGENT_INTAKE: "rei" }))).toEqual([]);
  });

  it("is REI's folder for a run from before it was recorded, when REI was in it", () => {
    expect(ignoredOf(meta({ AGENT_INTAKE: "rei" }))).toEqual([".rei/"]);
    const noRei = Object.fromEntries(["INTAKE", "ANALYZE", "PLAN", "IMPLEMENT", "FIX", "AUDIT"].map((s) => [`AGENT_${s}`, "claude"]));
    expect(ignoredOf(meta(noRei))).toEqual([]);
  });
});
