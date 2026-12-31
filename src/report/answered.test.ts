import { describe, expect, it } from "vitest";
import { READY_TASK, run } from "../domain/__fixtures__/run.js";
import { editableDocs } from "../domain/next-step.js";
import type { Controls, Links } from "./page.js";
import { runPage } from "./run-page.js";
import { text } from "./text.js";
import { stateOf } from "./view.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const history = ["intake pass", "worktree pass", "analyze blocked answer the questions in ANALYSIS.md, update TASK.md, rerun"];
// rei-chat-with-supabase: the questions were answered in TASK.md, by hand, after the analysis.
const answered = run({ key: "K", meta: { WORKTREE: "/wt" }, task: READY_TASK, history, files: { "SOURCE.md": 1, "ANALYSIS.md": 2, "TASK.md": 3 } });
const waiting = run({ key: "K", meta: { WORKTREE: "/wt" }, task: READY_TASK, history, files: { "SOURCE.md": 1, "TASK.md": 2, "ANALYSIS.md": 3 } });
const agent = { dir: "/wt", evidence: ".hub/runs/K/", viaHub: true, repo: "/repo" };
const controls: Controls = { key: "K", paired: true, running: false, canRun: true, editable: [{ file: "TASK.md", hash: "h" }], redo: ["analyze"] };
const draw = (c?: Controls) =>
  runPage({ dir: "/hub/p/runs/K", snapshot: answered, read: (f) => (f === "TASK.md" ? READY_TASK : ""), files: [], agent }, es, links, c)
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// The page said "answer the questions… update TASK.md" in red, and offered no editor, after the
// questions were answered: the person couldn't tell the run only needed analyze again.
describe("an analysis whose questions were answered in TASK.md", () => {
  it("says so, as the next thing to do, not as a failure", () => {
    const [cls, state] = stateOf(answered, es);
    expect(cls).toBe("warn");
    expect(state).toBe(es.state.answered("rei-relay run K"));
  });

  it("offers your agent the prompt for answering, not the one for a failure", () => {
    expect(draw()).toContain(es.agent.prompt.answer(agent.evidence));
  });

  it("keeps TASK.md yours to edit, answered or not, while the analysis is blocked", () => {
    expect(editableDocs(answered)).toContain("TASK.md");
    expect(editableDocs(waiting)).toContain("TASK.md");
  });

  it("puts TASK.md's editor in analyze's own panel, before an answer too", () => {
    const before = runPage({ dir: "/hub/p/runs/K", snapshot: waiting, read: () => READY_TASK, files: [], agent }, es, links, controls);
    expect(before.split('id="stage-analyze"')[1]?.split('<div class="stage-panel"')[0]).toContain('data-file="TASK.md"');
  });

  it("puts TASK.md's editor in analyze's own panel", () => {
    const panel = draw(controls).split('id="stage-analyze"')[1]?.split('<div class="stage-panel"')[0] ?? "";
    expect(panel).toContain('data-file="TASK.md"');
    expect(panel).toContain(es.controls.editFile("TASK.md"));
  });
});

// Seen by serve before any step records it: said on the page, so the person knows it counts.
describe("a document changed outside rei-relay, not recorded yet", () => {
  it("is said on the page, with when it will be recorded", () => {
    const html = runPage({ dir: "/hub/p/runs/K", snapshot: answered, read: () => "", files: [], editedOutside: ["TASK.md"] }, es, links)
      .replace(/&#39;/g, "'");
    expect(html).toContain(es.editedOutside("TASK.md"));
  });
});
