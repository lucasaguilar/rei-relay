// What rei-relay reads in the files agents write. Only fixed lines count (STATUS:, VERDICT:, the
// criteria section, the plan's Files): everything else an agent writes is for the person.

export type AnalysisStatus = "ready" | "blocked";

/** The last STATUS: line of an ANALYSIS.md, when it is exactly one rei-relay understands. */
export function analysisStatus(text: string | undefined): AnalysisStatus | undefined {
  const v = (text ?? "").split("\n").filter((l) => l.startsWith("STATUS:")).at(-1);
  return v === "STATUS: ready" ? "ready" : v === "STATUS: blocked" ? "blocked" : undefined;
}

export type Verdict = "pass" | "changes";

/** The last VERDICT: line of an AUDIT.md, when it is one rei-relay understands. */
export function auditVerdict(text: string | undefined): Verdict | undefined {
  const lines = (text ?? "").split("\n").filter((l) => l.startsWith("VERDICT:"));
  const v = lines.at(-1);
  return v === "VERDICT: pass" ? "pass" : v === "VERDICT: changes" ? "changes" : undefined;
}

/** True when any VERDICT: line asks for changes, as the fix gate has always read it. */
export const auditAskedChanges = (text: string | undefined): boolean => /^VERDICT: changes/m.test(text ?? "");

/** A task can be worked on when intake marked it ready or a person approved the draft. */
export const taskReady = (taskText: string | undefined, taskApproved: boolean): boolean =>
  /^STATUS: ready/m.test(taskText ?? "") || taskApproved;

/** Why intake's TASK.md is unusable, or undefined. */
export function taskProblem(taskText: string): string | undefined {
  if (!/^## Acceptance criteria/m.test(taskText)) return "no acceptance criteria section";
  if (!/^- \[ \]/m.test(taskText)) return "no acceptance criteria";
  return undefined;
}

/** The paths in backticks under '## Files', up to the next heading: what the code may touch. */
export function planFiles(planText: string): string[] {
  const files = new Set<string>();
  let inFiles = false;
  for (const line of planText.split("\n")) {
    if (line.startsWith("## ")) {
      inFiles = line.startsWith("## Files");
      continue;
    }
    if (!inFiles) continue;
    for (const m of line.matchAll(/`([^`]*)`/g)) files.add((m[1] as string).replace(/^\.\//, ""));
  }
  return [...files].sort();
}

/**
 * Files that are in the worktree but not the change: the node_modules link and an exported record
 * (.rei-relay/runs/), which rei-relay puts there, and <ignored>, the folders the run's agents said
 * are theirs (REI's .rei/). .rei-relay/config is not one of them: a task that edits the team's
 * rules must show up in scope.
 */
export const notTheChange = (file: string, ignored: readonly string[] = []): boolean =>
  file.startsWith(".rei-relay/runs/") || file === "node_modules" || ignored.some((p) => file.startsWith(p));

/** The changed files the plan did not list. */
export function outsidePlan(changed: readonly string[], planned: readonly string[]): string[] {
  const allowed = new Set(planned);
  return changed.filter((f) => !allowed.has(f));
}

/** The verify command when the run names none: a node project's own checks. */
export function defaultVerify(hasPackageJson: boolean, hasTsconfig: boolean): string | undefined {
  if (!hasPackageJson) return undefined;
  return hasTsconfig ? "npx tsc --noEmit && npm test" : "npm test";
}
