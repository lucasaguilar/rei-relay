import { describe, expect, it } from "vitest";
import { READY_TASK, REVIEW, run } from "../domain/__fixtures__/run.js";
import type { Controls, Links } from "./page.js";
import { runPage } from "./run-page.js";
import { text } from "./text.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const snapshot = run({ key: "K", meta: { WORKTREE: "/wt", STEPS: REVIEW, WORKING: "/w/TURN" }, task: READY_TASK,
  history: ["intake pass", "worktree pass", "verify pass", "audit fail"] });
// Whether to offer it is app/retake.ts' call (retakeOffered): the page draws what Controls says.
const draw = (c: Controls) => runPage({ dir: "/r/K", snapshot, read: () => "", files: [] }, es, links, c);

describe("taking a reviewed folder again", () => {
  it("offers it on a review of a folder, naming the folder", () => {
    const html = draw({ key: "K", paired: true, running: false, retake: "/w/TURN" });
    expect(html).toContain('data-action="retake"');
    expect(html).toContain("/w/TURN");
  });

  it("offers it next to the run button too: after a fix you take it, then run", () => {
    const html = draw({ key: "K", paired: true, running: false, canRun: true, retake: "/w/TURN" });
    expect(html).toContain('data-action="run"');
    expect(html).toContain('data-action="retake"');
  });

  it("not while the run moves, nor on a run that reviews no folder", () => {
    expect(draw({ key: "K", paired: true, running: true, retake: "/w/TURN" })).not.toContain('data-action="retake"');
    expect(draw({ key: "K", paired: true, running: false })).not.toContain('data-action="retake"');
  });
});
