import { describe, expect, it } from "vitest";
import { run } from "./__fixtures__/run.js";
import { lastResult, passedSince, ranSince } from "./history.js";

const steps = (...h: string[]) => run({ history: h }).steps;

describe("lastResult", () => {
  it("is the result of the step's last run, or undefined", () => {
    expect(lastResult(steps("audit fail", "audit pass"), "audit")).toBe("pass");
    expect(lastResult(steps("verify pass"), "audit")).toBeUndefined();
  });
});

describe("passedSince", () => {
  it("needs a pass after every run of the steps that change the code", () => {
    expect(passedSince(steps("implement pass", "verify pass"), "verify", ["implement", "fix"])).toBe(true);
    expect(passedSince(steps("implement pass", "verify pass", "fix pass"), "verify", ["implement", "fix"])).toBe(false);
  });

  it("does not count an earlier pass", () => {
    expect(passedSince(steps("verify pass", "implement pass", "verify fail"), "verify", ["implement"])).toBe(false);
  });

  it("is voided by a later failure of the same check, even on the same code", () => {
    // Something changed that the history can't see (a file edited by hand): the newest answer wins.
    expect(passedSince(steps("implement pass", "verify pass", "verify fail"), "verify", ["implement"])).toBe(false);
    expect(passedSince(steps("implement pass", "verify fail", "verify pass"), "verify", ["implement"])).toBe(true);
  });

  it("is true for any pass when the steps it depends on never ran", () => {
    expect(passedSince(steps("verify pass"), "verify", ["implement", "fix"])).toBe(true);
    expect(passedSince(steps(), "verify", ["implement"])).toBe(false);
  });
});

describe("ranSince", () => {
  it("counts a failure too", () => {
    expect(ranSince(steps("verify pass", "audit fail"), "audit", ["verify"])).toBe(true);
    expect(ranSince(steps("audit fail", "verify pass"), "audit", ["verify"])).toBe(false);
  });
});
