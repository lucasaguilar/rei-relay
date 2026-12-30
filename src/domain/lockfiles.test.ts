import { describe, expect, it } from "vitest";
import { lockfiles } from "./lockfiles.js";

// rei-chat-secrets: package-lock.json was 57977 of the diff's 60419 characters, and the audit refused.
describe("lockfiles, left out of the diff the auditor reads", () => {
  it("finds the package managers' lockfiles, at any depth", () => {
    expect(lockfiles([".env.example", "package-lock.json", "package.json", "web/yarn.lock", "Cargo.lock", "src/a.ts"]))
      .toEqual(["package-lock.json", "web/yarn.lock", "Cargo.lock"]);
  });

  it("not a file that only looks like one", () => {
    expect(lockfiles(["src/package-lock.json.ts", "docs/lock.md", "package.json"])).toEqual([]);
  });
});
