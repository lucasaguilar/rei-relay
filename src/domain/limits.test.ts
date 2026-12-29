import { describe, expect, it } from "vitest";
import { forHumans, limitProblem, limitSeconds } from "./limits.js";

describe("limits", () => {
  it("are minutes, with a default when unset and none at 0", () => {
    expect(limitSeconds(undefined, 60)).toBe(3600);
    expect(limitSeconds("", 60)).toBe(3600);
    expect(limitSeconds("10", 60)).toBe(600);
    expect(limitSeconds("0.04", 60)).toBe(2);
    expect(limitSeconds("0", 60)).toBeUndefined();
  });

  it("are never under a second, so a tiny one still runs the command", () => {
    expect(limitSeconds("0.001", 60)).toBe(1);
  });

  it("refuse what is not a number of minutes, saying what they take", () => {
    expect(limitProblem("RELAY_AGENT_TIMEOUT", "soon")).toMatch(/RELAY_AGENT_TIMEOUT.*minutes/);
    expect(limitProblem("RELAY_AGENT_TIMEOUT", "-5")).toBeDefined();
    expect(limitProblem("RELAY_AGENT_TIMEOUT", "1e9")).toBeDefined();
    expect(limitProblem("RELAY_AGENT_TIMEOUT", "90")).toBeUndefined();
    expect(limitProblem("RELAY_AGENT_TIMEOUT", undefined)).toBeUndefined();
  });

  it("are said in seconds when short, and in minutes when long", () => {
    expect(forHumans(2)).toBe("2s");
    expect(forHumans(3600)).toBe("60 min");
  });
});
