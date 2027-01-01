import { describe, expect, it } from "vitest";
import { READY_TASK, REVIEW, run } from "../domain/__fixtures__/run.js";
import type { Links } from "./page.js";
import { runPage } from "./run-page.js";
import { stages } from "./stages.js";
import { text } from "./text.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const snapshot = run({ key: "K", meta: { STEPS: REVIEW }, task: READY_TASK, history: ["intake fail rei failed, see logs/intake.err"] });
const draw = (busy: boolean) =>
  runPage({ dir: "/r/K", snapshot, busy, read: (f) => (f === "logs/intake.err" ? "rei: no configuration found" : ""), files: ["logs/intake.err"] }, es, links);

describe("a step that failed, running again", () => {
  it("shows the failure while nothing runs", () => {
    expect(draw(false)).toContain("rei failed, see logs/intake.err");
  });

  it("hides the last failure while the step runs again: it may not fail this time", () => {
    // The history keeps it: only the top of the page, which says where the run stands, drops it.
    const html = draw(true).split('<ol class="stages"')[0] ?? "";
    expect(html).not.toContain("rei failed, see logs/intake.err");
    expect(html).not.toContain("no configuration found");
  });

  it("and the running stage doesn't carry the old failure as its detail", () => {
    expect(stages(snapshot, true).find((s) => s.name === "intake")?.detail).toBe("");
  });
});
