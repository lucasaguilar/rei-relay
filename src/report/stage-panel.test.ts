import { describe, expect, it } from "vitest";
import { READY_TASK, REVIEW, run } from "../domain/__fixtures__/run.js";
import type { Links } from "./page.js";
import { runPage } from "./run-page.js";
import { text } from "./text.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const panel = (html: string, name: string) => html.split(`id="stage-${name}"`)[1]?.split('<div class="stage-panel"')[0] ?? "";

describe("a stage's panel", () => {
  const snapshot = run({ key: "K", meta: { WORKTREE: "/wt", STEPS: REVIEW }, task: READY_TASK, history: ["intake pass", "worktree pass"] });
  const html = runPage({ dir: "/r/K", snapshot, read: () => "", files: [] }, es, links);

  it("points at the evidence of a step that ran", () => {
    expect(panel(html, "intake")).toContain(es.stages.evidence);
  });

  it("says a step that never ran has nothing yet, instead of pointing at evidence", () => {
    expect(panel(html, "audit")).not.toContain(es.stages.evidence);
    expect(panel(html, "audit")).toContain(es.stages.notYet);
  });
});
