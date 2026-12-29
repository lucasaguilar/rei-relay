import { describe, expect, it } from "vitest";
import { testChanges } from "./test-changes.js";

// A unified diff of one file, as 'git diff' writes it.
const file = (path: string, lines: string[], how: "changed" | "new" | "deleted" = "changed") =>
  [`diff --git a/${path} b/${path}`,
    how === "new" ? "new file mode 100644" : how === "deleted" ? "deleted file mode 100644" : "index 1..2 100644",
    `--- ${how === "new" ? "/dev/null" : `a/${path}`}`, `+++ ${how === "deleted" ? "/dev/null" : `b/${path}`}`,
    "@@ -1,3 +1,3 @@", ...lines].join("\n");

describe("testChanges", () => {
  it("finds a test focused with .only, which makes the others not run", () => {
    const c = testChanges(file("src/a.test.ts", ['+  it.only("works", () => {', "   expect(1).toBe(1);"]));
    expect(c.focused).toEqual(["src/a.test.ts: it.only("]);
    expect(fit("src/b.spec.js", "+fdescribe('x', () => {})")).toEqual(["src/b.spec.js: fdescribe("]);
  });

  it("finds tests skipped, in the common runners", () => {
    for (const line of ['+  it.skip("x", f)', "+xit('x', f)", '+  test.todo("later")', "+@pytest.mark.skip(reason='slow')", "+\tt.Skip(\"flaky\")", "+  @Disabled"]) {
      expect(testChanges(file("tests/a.py", [line])).notes, line).toHaveLength(1);
    }
  });

  it("finds a deleted test file, and fewer test cases than before", () => {
    expect(testChanges(file("src/old.test.ts", ['-it("a", f)'], "deleted")).notes).toEqual(["src/old.test.ts: test file deleted"]);
    const fewer = testChanges(file("src/a.test.ts", ['-  it("a", f)', '-  it("b", f)', '+  it("c", f)']));
    expect(fewer.notes).toEqual(["src/a.test.ts: 1 fewer test case (2 removed, 1 added)"]);
  });

  it("finds changes to what decides which tests verify runs", () => {
    expect(testChanges(file("vitest.config.ts", ["+  exclude: ['src/**']"])).notes).toEqual(["vitest.config.ts: changed, and it decides what verify runs"]);
    expect(testChanges(file("package.json", ['-    "test": "vitest run",', '+    "test": "true",'])).notes).toHaveLength(1);
    expect(testChanges(file("package.json", ['+    "left-pad": "1.0.0",'])).notes).toEqual([]);
  });

  it("leaves alone a test that only talks about them, in a string or a comment", () => {
    const talk = ['+  expect(lint("it.only(x)")).toBe(1);', "+# it.only(\"x\")", "+  // fit( is jasmine's", '+  const s = "it.skip(";'];
    expect(testChanges(file("tests/lint.test.ts", talk))).toEqual({ focused: [], notes: [] });
  });

  it("leaves alone what only looks like it: code, removed skips, comments in code files", () => {
    expect(testChanges(file("src/a.ts", ["+const only = it.only;", "+xit()"])).notes).toEqual([]);
    expect(testChanges(file("src/a.ts", ["+const only = it.only(1);"])).focused).toEqual([]);
    expect(testChanges(file("src/a.test.ts", ['-  it.skip("x", f)', '+  it("x", f)'])).notes).toEqual([]);
    expect(testChanges(file("src/a.test.ts", ['+  it("new", f)'], "new"))).toEqual({ focused: [], notes: [] });
  });
});

const fit = (path: string, line: string) => testChanges(file(path, [line])).focused;
