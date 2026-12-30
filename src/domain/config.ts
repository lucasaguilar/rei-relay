// Settings and their owners. Each key has one owner, so there is never a question of which file
// wins: the user (where runs live, which agent does each step, commands to run) or the project
// (the team's rules). An environment variable beats both, and a command-line flag beats that.
//
// Files are parsed, never run: a project file arrives with a clone, and running it would run
// whatever its author wrote. That is also why a project can't name agents or commands.

/** RELAY_AGENT_CMD_* is a pattern: one key per custom agent and mode. */
export const USER_KEYS: readonly string[] = [
  "RELAY_RUNS_DIR", "RELAY_WORKTREES_DIR", "RELAY_REI", "RELAY_CLAUDE", "RELAY_CLAUDE_ALLOW", "RELAY_LANG",
  "RELAY_ALLOW_SELF_AUDIT", "RELAY_NOTIFY", "RELAY_REPOS", "RELAY_CHECK_NEW_TESTS", "RELAY_AGENT_TIMEOUT", "RELAY_VERIFY_TIMEOUT",
  "RELAY_AGENT_INTAKE", "RELAY_AGENT_ANALYZE", "RELAY_AGENT_PLAN", "RELAY_AGENT_IMPLEMENT",
  "RELAY_AGENT_FIX", "RELAY_AGENT_AUDIT",
  "RELAY_AGENT_CMD_*",
];
export const PROJECT_KEYS: readonly string[] = ["RELAY_VERIFY", "RELAY_DIFF_MAX_CHARS"];

export function keyAllowed(key: string, allowed: readonly string[]): boolean {
  return allowed.some((pattern) =>
    pattern.endsWith("*") ? key.startsWith(pattern.slice(0, -1)) : key === pattern,
  );
}

export interface ParsedConfig {
  readonly values: ReadonlyMap<string, string>;
  /** One line per thing ignored, for the person to see: a setting dropped silently is a trap. */
  readonly warnings: readonly string[];
}

export function parseConfig(text: string, allowed: readonly string[], label: string): ParsedConfig {
  const values = new Map<string, string>();
  const warnings: string[] = [];
  for (const line of text.split("\n")) {
    if (/^\s*(#|$)/.test(line)) continue;
    const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line);
    if (!m) {
      warnings.push(`${label}: ignored a line that is not KEY=value`);
      continue;
    }
    const key = m[1] as string;
    let value = m[2] as string;
    if (!keyAllowed(key, allowed)) {
      warnings.push(`${label}: ignored ${key} (this file may set only: ${allowed.join(" ")})`);
      continue;
    }
    // The first value of a key wins, as when the shell version kept what was already set.
    if (values.has(key)) continue;
    // One pair of surrounding quotes is decoration, as in a .env file.
    const quoted = /^"(.*)"$/.exec(value) ?? /^'(.*)'$/.exec(value);
    if (quoted) value = quoted[1] as string;
    values.set(key, value);
  }
  return { values, warnings };
}

/**
 * The settings in effect: the environment first, then the files in the order given. Only keys a
 * file may set come from it; the environment may set any.
 */
export function mergeSettings(
  env: Readonly<Record<string, string | undefined>>,
  ...files: readonly ParsedConfig[]
): Map<string, string> {
  const merged = new Map<string, string>();
  for (const file of files) for (const [k, v] of file.values) if (!merged.has(k)) merged.set(k, v);
  // A key the environment sets, even to "", hides the files' value, as in the shell version.
  for (const [k, v] of Object.entries(env)) if (k.startsWith("RELAY_") && v !== undefined) merged.set(k, v);
  return merged;
}

const trimSlashes = (p: string): string => (p.length > 1 ? p.replace(/\/+$/, "") : p);
export const basename = (p: string): string => trimSlashes(p).split("/").pop() ?? "";
export function dirname(p: string): string {
  const t = trimSlashes(p);
  const i = t.lastIndexOf("/");
  return i < 0 ? "." : i === 0 ? "/" : t.slice(0, i);
}

/** Expands ~ and the placeholders {repo} (folder name), {root} (path) and {parent} (its parent). */
export function expandPath(template: string, repo: string, home: string): string {
  return template
    .replace(/^~/, home)
    .split("{repo}").join(basename(repo))
    .split("{root}").join(repo)
    .split("{parent}").join(dirname(repo));
}
