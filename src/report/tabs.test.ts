import { describe, expect, it } from "vitest";
import { READY_TASK, run } from "../domain/__fixtures__/run.js";
import type { RunSnapshot } from "../domain/snapshot.js";
import type { Controls, Links } from "./page.js";
import { runPage } from "./run-page.js";
import { text } from "./text.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const FILES: Record<string, string> = {
  "TASK.md": READY_TASK, "PLAN.md": "## Files\n- `a.ts`\n", "AUDIT.md": "VERDICT: pass\n",
  "change.diff": "diff --git a/a.ts b/a.ts\n+x\n", "verify.log": "all green\n", "changed-files.txt": "a.ts\nb.ts\n",
};
const draw = (snapshot: RunSnapshot, c?: Controls) =>
  runPage({ dir: "/r/K", snapshot, read: (f) => FILES[f] ?? "", files: Object.keys(FILES) }, es, links, c);
const panel = (html: string, tab: string) => html.split(`id="tab-${tab}"`)[1]?.split('<section class="tab-panel')[0] ?? "";
const opened = (html: string) => /<section class="tab-panel on"[^>]*id="tab-([a-z]+)"/.exec(html)?.[1];

const planned = run({ key: "K", meta: { WORKTREE: "/wt" }, task: READY_TASK, history: ["intake pass", "worktree pass", "analyze pass", "plan pass"], files: { "TASK.md": 1, "ANALYSIS.md": 2, "PLAN.md": 3 } });
const done = run({ key: "K", meta: { WORKTREE: "/wt" }, task: READY_TASK, audit: "VERDICT: pass\n",
  history: ["intake pass", "worktree pass", "analyze pass", "plan pass", "approve-plan pass", "implement pass", "verify pass", "scope pass", "audit pass"],
  files: { "TASK.md": 1, "ANALYSIS.md": 2, "PLAN.md": 3, "approved/plan": 4 } });
const failed = run({ key: "K", meta: { WORKTREE: "/wt" }, task: READY_TASK,
  history: ["intake pass", "worktree pass", "analyze pass", "plan pass", "approve-plan pass", "implement pass", "verify fail exited 1"],
  files: { "TASK.md": 1, "ANALYSIS.md": 2, "PLAN.md": 3, "approved/plan": 4 } });

// The page ran ten screens down: state, criteria, scope, steps, ten documents, the diff, the logs.
// What to do now stays on top; what is looked up goes in tabs.
describe("the run page's tabs", () => {
  it("put each kind of thing in its own tab", () => {
    const html = draw(done);
    expect(panel(html, "summary")).toContain(es.criteria);
    expect(panel(html, "summary")).toContain('id="scope"');
    expect(panel(html, "docs")).toContain('id="ev-PLAN.md"');
    expect(panel(html, "docs")).toContain('id="ev-AUDIT.md"');
    expect(panel(html, "change")).toContain('id="ev-change.diff"');
    expect(panel(html, "change")).toContain('id="ev-verify"');
    expect(panel(html, "history")).toContain(es.steps);
  });

  it("keep the state and the stages above them", () => {
    const html = draw(done);
    expect(html.indexOf('class="stages"')).toBeLessThan(html.indexOf('class="tabs"'));
  });

  it("open on the documents when the plan waits for you", () => {
    expect(opened(draw(planned, { key: "K", paired: true, running: false, approve: { gate: "plan", hash: "h" } }))).toBe("docs");
  });

  it("open on the change once the run is done", () => {
    expect(opened(draw(done))).toBe("change");
  });

  it("open on the summary otherwise", () => {
    expect(opened(draw(failed))).toBe("summary");
  });

  it("say on each tab whether there is something to look at", () => {
    const html = draw(failed);
    const tab = (id: string) => /<a [^>]*data-tab="([a-z]+)"[^>]*>(.*?)<\/a>/g;
    const labels = Object.fromEntries([...html.matchAll(tab(""))].map((m) => [m[1], m[2]]));
    expect(labels.change).toContain(">2<");
    expect(labels.history).toContain(">1<");
  });
});
