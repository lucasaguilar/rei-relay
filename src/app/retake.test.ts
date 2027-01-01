import { describe, expect, it } from "vitest";
import { run } from "../domain/__fixtures__/run.js";
import { retakeOffered } from "./retake.js";

const steps = (history: string[]) => run({ history }).steps;

describe("when a review's folder is offered to be taken again", () => {
  it("not before anything judged the take: the first run takes it as it is then anyway", () => {
    expect(retakeOffered(steps([]))).toBe(false);
    expect(retakeOffered(steps(["intake pass", "worktree pass"]))).toBe(false);
  });

  it("once verify or the audit judged it, passed or failed", () => {
    expect(retakeOffered(steps(["intake pass", "worktree pass", "verify fail"]))).toBe(true);
    expect(retakeOffered(steps(["intake pass", "worktree pass", "verify pass", "audit fail"]))).toBe(true);
  });
});
