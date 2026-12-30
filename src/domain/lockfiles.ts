// A package manager's lockfile is generated, and long: one dependency added to package.json can
// change thousands of lines in package-lock.json. The auditor can't judge those lines, and they
// push the diff over its limit. It reads package.json, where the change is written by hand, and is
// told which lockfiles changed. Scope still counts them: they must be in the plan.

const NAMES = new Set([
  "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb",
  "Cargo.lock", "poetry.lock", "uv.lock", "Pipfile.lock", "Gemfile.lock", "composer.lock", "go.sum",
  "Podfile.lock", "Package.resolved", "flake.lock", "mix.lock", "pubspec.lock",
]);

/** The lockfiles among <files>, in their order. */
export function lockfiles(files: readonly string[]): string[] {
  return files.filter((f) => NAMES.has(f.slice(f.lastIndexOf("/") + 1)));
}
