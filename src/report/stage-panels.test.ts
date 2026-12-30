import { describe, expect, it } from "vitest";
import { READY_TASK, run } from "../domain/__fixtures__/run.js";
import type { Controls, Links } from "./page.js";
import { runPage } from "./run-page.js";
import { text } from "./text.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
// rei-chat-secrets: the implementer was denied npm, changed nothing, and scope said so.
const snapshot = run({
  key: "K",
  meta: { WORKTREE: "/wt" },
  task: READY_TASK,
  history: ["intake pass", "worktree pass", "analyze pass", "plan pass", "approve-plan pass", "implement pass", "verify pass", "scope fail nothing changed"],
  files: { "SOURCE.md": 1, "TASK.md": 2, "ANALYSIS.md": 3, "PLAN.md": 4, "approved/plan": 5 },
});
const read = (f: string) => (f === "PLAN.md" ? "## Files\n`a.ts`\n" : f === "IMPLEMENT.md" ? "I stopped before changing anything.\n" : "");
const files = ["PLAN.md", "IMPLEMENT.md"];
const draw = (c?: Controls) =>
  runPage({ dir: "/hub/p/runs/K", snapshot, read, files }, es, links, c).replace(/&quot;/g, '"').replace(/&#39;/g, "'");

describe("each stage, clicked", () => {
  it("is a link to its own panel, below the bar", () => {
    const html = draw();
    expect(html).toContain('href="#stage-implement"');
    expect(html).toContain('id="stage-implement"');
  });

  it("says the exact command to run that step again and go on, for a terminal", () => {
    expect(draw()).toContain("rei-relay run K --from implement");
  });

  it("offers no command where running again is not allowed: intake would write over your TASK.md", () => {
    expect(draw()).not.toContain("--from intake");
    expect(draw()).not.toContain("--from worktree");
  });

  it("links to the step's evidence, open where it is", () => {
    const html = draw();
    expect(html).toContain('href="#ev-IMPLEMENT.md"');
    expect(html).toContain('id="ev-IMPLEMENT.md"');
  });

  it("has the button in a paired page, only for the steps serve says may run again", () => {
    const c: Controls = { key: "K", paired: true, running: false, canRun: true, redo: ["implement", "verify"] };
    const html = draw(c);
    expect(html).toContain('data-action="redo" data-step="implement"');
    expect(html).not.toContain('data-step="analyze"');
  });

  it("no button while the run moves, nor in a page that isn't paired", () => {
    expect(draw({ key: "K", paired: true, running: true, redo: ["implement"] })).not.toContain('data-action="redo"');
    expect(draw({ key: "K", paired: false, running: false })).not.toContain('data-action="redo"');
  });
});

describe("the agent box, when scope found nothing changed", () => {
  it("asks about what the implementer wrote, and names each file once", () => {
    const html = runPage({ dir: "/hub/p/runs/K", snapshot, read, files, agent: { dir: "/wt", evidence: ".hub/runs/K/", viaHub: true, repo: "/r" } }, es, links)
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    const ask = /<pre class="prompt">([^<]*)<\/pre>/.exec(html)?.[1] ?? "";
    expect(ask).toContain(".hub/runs/K/IMPLEMENT.md");
    expect(ask.split(".hub/runs/K/steps.tsv").length - 1).toBe(1);
  });
});
