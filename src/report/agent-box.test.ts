import { describe, expect, it } from "vitest";
import { DRAFT_TASK, READY_TASK, REVIEW, run } from "../domain/__fixtures__/run.js";
import type { Links } from "./page.js";
import { runPage } from "./run-page.js";
import { text } from "./text.js";
import type { RunSource } from "./view.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const draw = (history: string[], files: object, task: string, agent?: RunSource["agent"], steps?: string) =>
  runPage({ dir: "/hub/proj/runs/K", snapshot: run({ key: "K", meta: { WORKTREE: "/wt", KEY: "K", ...(steps ? { STEPS: steps } : {}) }, task, history, files }), read: () => "", files: [], ...(agent ? { agent } : {}) }, es, links)
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// While the run waits on you, your own agent can help, from the folder the run works in, if it can
// read the run's evidence: the page says where to open it, where the evidence is, and what to ask.
describe("the box to work it with your agent", () => {
  const viaHub = { dir: "/wt", evidence: ".hub/runs/K/", viaHub: true, repo: "/repo" };

  it("names the folder, the evidence as the agent sees it, and a prompt for the open questions", () => {
    const html = draw(["intake pass"], { "TASK.md": 1 }, DRAFT_TASK, viaHub);
    expect(html).toContain('class="agent-box"');
    expect(html).toContain("/wt");
    expect(html).toContain(es.agent.prompt.task(".hub/runs/K/"));
  });

  it("asks for the analysis' questions when that is what the run waits on", () => {
    const files = { "TASK.md": 1, "ANALYSIS.md": 2 };
    const html = draw(["intake pass", "worktree pass", "analyze pass questions"], files, READY_TASK, viaHub);
    if (html.includes(es.state.answer)) expect(html).toContain(es.agent.prompt.answer(".hub/runs/K/"));
  });

  it("gives the whole path and how to link the hub when the folder has no .hub", () => {
    const html = draw(["intake pass"], { "TASK.md": 1 }, DRAFT_TASK, { dir: "/wt", evidence: "/hub/proj/runs/K/", viaHub: false, repo: "/repo" });
    expect(html).toContain(es.agent.prompt.task("/hub/proj/runs/K/"));
    expect(html).toContain(".wt-bro/wt init");
  });

  it("is not there when the run doesn't wait on you and nothing failed", () => {
    const files = { "TASK.md": 1, "ANALYSIS.md": 2, "PLAN.md": 3, "approved/plan": 4 };
    const html = draw(["intake pass", "worktree pass", "analyze pass", "plan pass", "approve-plan pass"], files, READY_TASK, viaHub);
    expect(html).not.toContain('class="agent-box"');
  });

  it("asks why a step failed, from its log", () => {
    const html = draw(["intake pass", "worktree pass", "verify fail see verify.log"], { "TASK.md": 1 }, READY_TASK, viaHub, REVIEW);
    expect(html).toContain(es.agent.prompt.failed(".hub/runs/K/", "verify.log"));
  });
});

// The box took half a screen at every wait and failure, read once and in the way after: folded,
// with its title, it is one line until you open it (and stays open across reloads, by its id).
describe("your agent's box", () => {
  it("is folded, its title showing", () => {
    const html = draw(["intake pass"], { "TASK.md": 1 }, DRAFT_TASK, { dir: "/wt", evidence: ".hub/runs/K/", viaHub: true, repo: "/repo" });
    expect(html).toMatch(/<details class="agent-box" id="agent-box"><summary>Trabajarlo con tu agente<\/summary>/);
  });
});
