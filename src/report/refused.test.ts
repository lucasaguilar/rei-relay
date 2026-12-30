import { describe, expect, it } from "vitest";
import { READY_TASK, run } from "../domain/__fixtures__/run.js";
import type { Links } from "./page.js";
import { runPage } from "./run-page.js";
import { text } from "./text.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const history = ["intake pass", "worktree pass", "analyze pass", "plan pass", "approve-plan pass", "implement pass", "verify pass", "scope pass"];
const snapshot = run({ key: "K", meta: { WORKTREE: "/wt" }, task: READY_TASK, history, files: { "SOURCE.md": 1, "TASK.md": 2, "ANALYSIS.md": 3, "PLAN.md": 4, "approved/plan": 5 } });
const MSG = "the diff is 60419 chars, over 60000: split the task";
const draw = (refused: string) =>
  runPage({ dir: "/r/K", snapshot, read: (f) => (f === "refused.txt" ? refused : ""), files: [] }, es, links).replace(/&#39;/g, "'");

// A step whose own rule said no never ran, so steps.tsv has no line for it: the page said
// "next step: audit, run it" while running it was refused again and again, said only in a log.
describe("a step that was refused before it started", () => {
  it("says so, and why, where the run's state is", () => {
    const html = draw(`${history.length}\taudit\t${MSG}\n`);
    expect(html).toContain(es.refused("audit", MSG));
  });

  it("not once another step ran after it", () => {
    expect(draw(`${history.length - 1}\taudit\t${MSG}\n`)).not.toContain(MSG);
  });
});
