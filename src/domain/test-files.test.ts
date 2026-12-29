import { describe, expect, it } from "vitest";
import { isTestFile, splitTests } from "./test-files.js";

describe("isTestFile", () => {
  it("knows the usual test files, in any language", () => {
    for (const f of ["src/a.test.ts", "a.spec.js", "lib/x.test.sh", "tests/helpers.ts", "test/a.js",
      "src/__tests__/b.tsx", "spec/a_spec.rb", "pkg/a_test.go", "app/test_models.py", "app/models_test.py"]) {
      expect(isTestFile(f), f).toBe(true);
    }
  });

  it("leaves code alone, even code that talks about tests", () => {
    for (const f of ["src/a.ts", "src/testing.ts", "latest/a.ts", "contest.py", "docs/test-plan.md.txt", "src/attest.go"]) {
      expect(isTestFile(f), f).toBe(false);
    }
  });
});

describe("splitTests", () => {
  it("parts a change into its tests and its code", () => {
    expect(splitTests(["src/a.ts", "src/a.test.ts", "README.md"])).toEqual({ tests: ["src/a.test.ts"], code: ["src/a.ts", "README.md"] });
  });
});
