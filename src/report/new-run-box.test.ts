import { describe, expect, it } from "vitest";
import { indexPage } from "./index-page.js";
import type { Links } from "./page.js";
import { text } from "./text.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const html = indexPage([], es, links, {
  paired: true, workflows: [{ name: "full", description: "the whole flow" }], recent: [], home: "/h",
});
const actionOf = (doing: string) => html.split('<div class="nr-choice').find((a) => a.includes(`data-do="${doing}"`)) ?? "";

// Both options sat in one shared box under both buttons, so on "do it" the base looked like it
// mattered, while a task always starts from the folder's own branch and never reads it.
describe("the new run's options", () => {
  it("put the base under 'review what is done', the only action that reads it", () => {
    expect(actionOf("review")).toContain('id="nr-base"');
    expect(actionOf("do")).not.toContain('id="nr-base"');
  });

  it("put the workflow under 'do it'", () => {
    expect(actionOf("do")).toContain('id="nr-workflow"');
    expect(actionOf("review")).not.toContain('id="nr-workflow"');
  });
});

// Stacked one under the other, the two buttons read as steps of one flow: they are two different
// jobs, one checks work already done, the other has the agents write it.
describe("the two ways to start", () => {
  it("are two cards side by side, each saying what it is for", () => {
    expect(html).toContain('<div class="nr-choices">');
    expect(actionOf("review")).toContain(es.newRun.reviewTitle);
    expect(actionOf("review")).toContain(es.newRun.reviewWhat);
    expect(actionOf("do")).toContain(es.newRun.doTitle);
    expect(actionOf("do")).toContain(es.newRun.doWhat);
  });
});
