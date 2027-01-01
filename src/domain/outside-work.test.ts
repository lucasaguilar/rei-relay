import { describe, expect, it } from "vitest";
import { outsideWork, WIP_SUBJECT } from "./outside-work.js";

describe("what the auditor is told about work written outside rei-relay", () => {
  it("lists the folder's commits, and names the work not committed yet as such, not as a commit", () => {
    const note = outsideWork("/w/GATE", [
      { sha: "f0f5c2d", subject: "fix(gates): confirm commands inside subshells" },
      { sha: "f63aa3b", subject: WIP_SUBJECT },
    ], ["src/a.ts", "src/a.test.ts"]);
    expect(note).toContain("/w/GATE");
    expect(note).toContain("f0f5c2d fix(gates): confirm commands inside subshells");
    expect(note).not.toContain("f63aa3b");
    expect(note).toContain("not committed yet");
    expect(note).toContain("src/a.test.ts");
  });

  it("says when everything is committed", () => {
    expect(outsideWork("/w/X", [{ sha: "a1", subject: "feat: x" }], [])).toContain("Nothing uncommitted");
  });
});
