import { describe, expect, it } from "vitest";
import { DRAFT_TASK, READY_TASK, run } from "../domain/__fixtures__/run.js";
import { page, type Links } from "./page.js";
import { runPage } from "./run-page.js";
import { text } from "./text.js";

const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const draw = (history: string[], files = {}, task = READY_TASK, more: { busy?: boolean; read?: (f: string) => string } = {}) =>
  runPage({ dir: "/runs/K", snapshot: run({ meta: { WORKTREE: "/wt" }, task, history, files }), read: more.read ?? (() => ""), files: [], ...(more.busy ? { busy: true } : {}) }, text("es"), links);

// Each wait says what to do there, in the page itself: a person who never read the README must
// know what to do with a draft task's open questions.
describe("what to do while a run waits", () => {
  it("says how to settle a task's open questions before approving it", () => {
    const html = draw(["intake pass"], { "TASK.md": 1 }, DRAFT_TASK).replace(/\s+/g, " ");
    expect(html).toContain(text("es").help.title);
    for (const line of text("es").help.task) expect(html).toContain(line);
  });

  it("says what to look at in a plan", () => {
    const html = draw(["intake pass", "worktree pass", "analyze pass", "plan pass"], { "TASK.md": 1, "ANALYSIS.md": 2, "PLAN.md": 3 });
    for (const line of text("es").help.plan) expect(html).toContain(line);
  });

  it("says nothing when the run doesn't wait for you", () => {
    const html = draw(["intake pass", "worktree pass", "analyze pass", "plan pass", "approve-plan pass"], { "TASK.md": 1, "ANALYSIS.md": 2, "PLAN.md": 3, "approved/plan": 4 });
    expect(html).not.toContain(text("es").help.title);
  });
});

// A rule like `.controls textarea{display:block}` beats the browser's own [hidden] rule: the
// editor's box showed open, under an "Edit" button, with no Save to press.
describe("the page's CSS", () => {
  it("never shows what is hidden", () => {
    expect(page(text("en"), "t", "")).toMatch(/\[hidden\]\{display:none ?!important\}/);
  });
});

// Something running must show, always: a run that waits on a step looks the same as one stuck.
describe("a run moving now", () => {
  it("says so at the top, with the step it is on", () => {
    const html = draw(["intake pass", "worktree pass"], { "TASK.md": 1 }, READY_TASK, { busy: true });
    expect(html).toContain(text("es").running("analyze"));
  });

  it("says nothing of the kind when nothing runs", () => {
    expect(draw(["intake pass", "worktree pass"], { "TASK.md": 1 })).not.toContain('class="running"');
  });
});

describe("verify's output on the page", () => {
  it("leaves the terminal's colours out", () => {
    const read = (f: string) => (f === "verify-summary.txt" ? "\u001b[31m× should render title\u001b[39m" : "");
    const html = draw(["intake pass", "worktree pass", "verify fail see verify.log"], { "TASK.md": 1 }, READY_TASK, { read });
    expect(html).toContain("× should render title");
    expect(html).not.toContain("\u001b");
  });
});
