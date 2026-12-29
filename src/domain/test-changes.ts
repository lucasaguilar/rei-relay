// Changes to a project's tests that let a verify pass without testing more: read from the change's
// full diff, by pattern, with no model. A focused test (.only) always fails verify: the other tests
// didn't run, and it is never meant to be committed. The rest may be right (a task can ask to drop
// a flaky test), so they are notes: the auditor must weigh each one against the task.

import { isTestFile } from "./test-files.js";

export interface TestChanges {
  /** "file: marker" for each test focused with .only, fit or fdescribe. */
  readonly focused: string[];
  /** One line per thing to look at: a skip added, a test file deleted, fewer cases, test setup. */
  readonly notes: string[];
}

// Anchored at the start of the line: a real one begins its statement. One further in sits in a
// string or a comment, as in the tests of a linter or of a test runner, and focuses nothing.
const FOCUS = /^\s*(?:(?:it|test|describe|context|suite)\.only|fit|fdescribe|fcontext)\s*\(/;
const SKIP = new RegExp(`^\\s*(?:${[
  /(?:it|test|describe|context|suite)\.(?:skip|todo)\s*\(/.source, // vitest, jest, mocha
  /(?:xit|xtest|xdescribe|xcontext)\s*\(/.source, // jasmine, jest
  /@pytest\.mark\.(?:skip|skipif|xfail)\b/.source, // pytest
  /t\.Skip(?:Now|f)?\s*\(/.source, // go
  /@(?:Disabled|Ignore)\b/.source, // junit
].join("|")})`);
const CASE = /^\s*(?:(?:it|test|specify)(?:\.\w+)?\s*\(|def test_|func Test|@Test\b)/;
// What decides which tests verify runs, and how: the runner's config and the scripts.
const SETUP = /(?:^|\/)(?:tsconfig[^/]*\.json|(?:vitest|vite|jest|playwright|karma|cypress)\.config\.[^/]+|\.mocharc[^/]*|pytest\.ini|tox\.ini|conftest\.py|setup\.cfg|pyproject\.toml|jest\.setup\.[^/]+)$/;
// In package.json only what touches the scripts or a test runner, not every dependency bump.
const PACKAGE_TEST_LINE = /"(?:scripts|test[^"]*|pretest|posttest|jest|vitest|mocha|ava|tap)"/;

interface FileDiff {
  readonly path: string;
  readonly deleted: boolean;
  readonly added: string[];
  readonly removed: string[];
}

function files(diff: string): FileDiff[] {
  const out: { path: string; deleted: boolean; added: string[]; removed: string[] }[] = [];
  for (const line of diff.split("\n")) {
    const head = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (head) {
      // A new file diffed against /dev/null names /dev/null first: its path is the second one.
      out.push({ path: head[2] as string, deleted: false, added: [], removed: [] });
      continue;
    }
    const f = out[out.length - 1];
    if (!f) continue;
    if (line.startsWith("deleted file mode")) f.deleted = true;
    else if (line.startsWith("+++ ") || line.startsWith("--- ")) continue;
    else if (line.startsWith("+")) f.added.push(line.slice(1));
    else if (line.startsWith("-")) f.removed.push(line.slice(1));
  }
  return out;
}

const markerOf = (line: string, re: RegExp): string => (re.exec(line)?.[0] ?? "").trim().replace(/\s+\($/, "(");

export function testChanges(diff: string): TestChanges {
  const focused: string[] = [];
  const notes: string[] = [];
  for (const f of files(diff)) {
    if (SETUP.test(f.path) || (/(?:^|\/)package\.json$/.test(f.path) && [...f.added, ...f.removed].some((l) => PACKAGE_TEST_LINE.test(l)))) {
      notes.push(`${f.path}: changed, and it decides what verify runs`);
      continue;
    }
    if (!isTestFile(f.path)) continue;
    if (f.deleted) {
      notes.push(`${f.path}: test file deleted`);
      continue;
    }
    for (const line of f.added) {
      if (FOCUS.test(line)) focused.push(`${f.path}: ${markerOf(line, FOCUS)}`);
      else if (SKIP.test(line)) notes.push(`${f.path}: skips a test (${line.trim().slice(0, 80)})`);
    }
    const removed = f.removed.filter((l) => CASE.test(l)).length;
    const added = f.added.filter((l) => CASE.test(l)).length;
    if (removed > added) {
      const n = removed - added;
      notes.push(`${f.path}: ${n} fewer test case${n === 1 ? "" : "s"} (${removed} removed, ${added} added)`);
    }
  }
  return { focused, notes };
}
