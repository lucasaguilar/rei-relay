import { describe, expect, it } from "vitest";
import { lockLine, parseLock } from "./run-lock.js";

describe("run lock", () => {
  it("reads back the line it writes", () => {
    const h = { pid: 4711, since: "2026-12-28T14:02:00Z", what: "rei-relay run" };
    expect(parseLock(lockLine(h))).toEqual(h);
  });

  it("names no holder for an empty or foreign file", () => {
    expect(parseLock("")).toBeUndefined();
    expect(parseLock("not a lock")).toBeUndefined();
    expect(parseLock("12x\t2026\trun\n")).toBeUndefined();
  });
});
