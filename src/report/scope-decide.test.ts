import { describe, expect, it } from "vitest";
import { READY_TASK, run } from "../domain/__fixtures__/run.js";
import type { Controls, Links } from "./page.js";
import { runPage } from "./run-page.js";
import { text } from "./text.js";

const es = text("es");
const links: Links = { live: true, run: (k) => `/run/${k}`, index: () => "/", log: (k, _d, n) => `/run/${k}/log/${n}` };
const FILES: Record<string, string> = {
  "PLAN.md": "## Files\n- `a.ts`\n", "changed-files.txt": "a.ts\nangular.json\nsrc/app/app.spec.ts\n",
  "IMPLEMENT.md": "## Outside the plan\n- `angular.json`: supabase-js pushes the bundle past 500 kB\n- `src/app/app.spec.ts`: the title test failed on the base\n",
};
const snapshot = run({ key: "K", meta: { WORKTREE: "/wt" }, task: READY_TASK,
  history: ["intake pass", "worktree pass", "plan pass", "approve-plan pass", "implement pass", "verify pass", "scope fail outside the plan: angular.json src/app/app.spec.ts", "accept-scope pass angular.json: the bundle grew"],
  files: { "TASK.md": 1, "PLAN.md": 2, "approved/plan": 3 } });
const draw = (c?: Controls) =>
  runPage({ dir: "/r/K", snapshot, read: (f) => FILES[f] ?? "", files: Object.keys(FILES) }, es, links, c).replace(/&#39;/g, "'");
const row = (html: string, file: string) => html.split(`<code>${file}</code>`)[1]?.split("</tr>")[0] ?? "";

describe("the scope table, for files outside the plan", () => {
  it("shows what the implementer said about each still to decide", () => {
    expect(row(draw(), "src/app/app.spec.ts")).toContain("the title test failed on the base");
  });

  it("shows an accepted one as accepted, with your reason", () => {
    const r = row(draw(), "angular.json");
    expect(r).toContain(es.scopeDecide.accepted);
    expect(r).toContain("the bundle grew");
  });

  it("offers to accept or revert the ones still to decide, in a paired page", () => {
    const c: Controls = { key: "K", paired: true, running: false, scope: ["src/app/app.spec.ts"] };
    const r = row(draw(c), "src/app/app.spec.ts");
    expect(r).toContain('data-action="accept-scope"');
    expect(r).toContain('data-action="revert"');
    expect(row(draw(c), "angular.json")).not.toContain('data-action="accept-scope"');
  });
});
