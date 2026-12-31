import { describe, expect, it } from "vitest";
import type { StepRecord } from "./run-files.js";
import { acceptDetail, acceptedOutside, outsideReasons } from "./scope-decisions.js";

const step = (step: string, detail = ""): StepRecord => ({ at: "t", step, result: "pass", seconds: 0, detail });

// rei-chat-with-supabase: angular.json changed outside the plan for a good reason. Accepting it
// meant editing PLAN.md, approving again, and implementing the whole task again.
describe("files accepted outside the plan", () => {
  it("are read from the history, with the person's reason", () => {
    const steps = [step("scope"), step("accept-scope", acceptDetail("angular.json", "supabase-js\tgrows\nthe bundle"))];
    expect(acceptedOutside(steps)).toEqual(new Map([["angular.json", "supabase-js grows the bundle"]]));
  });

  it("keep the last reason given for a file", () => {
    const steps = [step("accept-scope", acceptDetail("a.ts", "first")), step("accept-scope", acceptDetail("a.ts", "second"))];
    expect(acceptedOutside(steps).get("a.ts")).toBe("second");
  });
});

// The implementer may need a file the plan didn't list: it says which and why, in its summary.
describe("the implementer's reasons for files outside the plan", () => {
  it("are read from its Outside the plan section", () => {
    const summary = "Done.\n\n## Outside the plan\n- `angular.json`: supabase-js pushes the bundle past 500 kB\n- src/x.ts: a shared type\n\n## Tests\n- `a.spec.ts`: covers AC1\n";
    expect(outsideReasons(summary)).toEqual(new Map([
      ["angular.json", "supabase-js pushes the bundle past 500 kB"],
      ["src/x.ts", "a shared type"],
    ]));
  });

  it("are none when there is no such section", () => {
    expect(outsideReasons("## Tests\n- `a.spec.ts`: covers AC1\n").size).toBe(0);
  });
});
