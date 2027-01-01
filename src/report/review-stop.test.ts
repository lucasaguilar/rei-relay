import { describe, expect, it } from "vitest";
import { READY_TASK, REVIEW, run } from "../domain/__fixtures__/run.js";
import type { Links } from "./page.js";
import { runPage } from "./run-page.js";
import { text } from "./text.js";
import type { RunSource } from "./view.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const stopped = run({
  key: "K", meta: { KEY: "K", WORKTREE: "/w/TURN-relay", STEPS: REVIEW, WORKING: "/w/TURN" }, task: READY_TASK,
  audit: "VERDICT: changes", history: ["intake pass", "worktree pass", "verify pass", "audit fail changes requested"],
  files: { "TASK.md": 1, "AUDIT.md": 2 },
});
const draw = (extra: Partial<RunSource> = {}) =>
  runPage({ dir: "/r/K", snapshot: stopped, read: () => "", files: [], ...extra }, es, links).replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// A review the audit stopped, as Lucas met it on GATE-MERGE-BASE (2027-01-01).
describe("a review the audit stopped", () => {
  it("says where to fix and how to take it again in the page's language", () => {
    const html = draw();
    expect(html).toContain(es.state.stopped(es.state.auditFixIn("/w/TURN", "rei-relay retake K")));
    expect(html).not.toContain("the audit asked for changes");
  });

  // He fixed the tests in his folder, then "Rehacer audit" judged the old take again: nothing said
  // his folder had moved on since the take.
  it("warns when the folder changed since the take: redoing the audit would judge the old one", () => {
    expect(draw({ folderChanged: "/w/TURN" })).toContain(es.folderChanged("/w/TURN", "rei-relay retake K"));
    expect(draw()).not.toContain(es.folderChanged("/w/TURN", "rei-relay retake K"));
  });

  it("not while a step runs: the take may be moving", () => {
    expect(draw({ folderChanged: "/w/TURN", busy: true })).not.toContain(es.folderChanged("/w/TURN", "rei-relay retake K"));
  });

  it("asks your agent about the findings, in your folder, where the fixes go", () => {
    const html = draw({ agent: { dir: "/w/TURN", evidence: ".hub/runs/K/", viaHub: true, repo: "/repo" } });
    expect(html).toContain(es.agent.prompt.review(".hub/runs/K/"));
  });
});
