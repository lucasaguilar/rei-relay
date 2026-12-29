// Which files of a change are its tests. The check that new tests fail without the change puts
// the code back as it was at the base and keeps these: a test that still passes tests nothing new.
// By name only, the conventions of the common test runners: a guess, so a missed test file only
// means the check doesn't run, never that it passes wrongly.

const PATTERNS: readonly RegExp[] = [
  /(^|\/)(tests?|__tests__|spec)\//, // a test folder: tests/, test/, __tests__/, spec/
  /\.(test|spec)\.[^/]+$/, // a.test.ts, a.spec.js, x.test.sh
  /(^|\/)test_[^/]+\.py$/, // pytest: test_models.py
  /_(test|spec)\.[^/.]+$/, // a_test.go, models_test.py, a_spec.rb
];

export const isTestFile = (file: string): boolean => PATTERNS.some((p) => p.test(file));

export function splitTests(files: readonly string[]): { tests: string[]; code: string[] } {
  return { tests: files.filter(isTestFile), code: files.filter((f) => !isTestFile(f)) };
}
