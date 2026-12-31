// A file changed outside the plan is a question for a person, not a verdict: accept it with a
// reason, or revert it to the base. Before, the only answer was editing PLAN.md, which voids the
// approval and runs implement again from scratch, for a file nobody objected to.

import type { StepRecord } from "./run-files.js";

export const ACCEPT_STEP = "accept-scope";

const MAX_REASON = 300;

/** A reason on one line of steps.tsv: no tabs, no newlines, not a page long. */
const oneLine = (reason: string): string => reason.replace(/\s+/g, " ").trim().slice(0, MAX_REASON);

/** The detail of an accept-scope record: "<file>: <reason>". */
export const acceptDetail = (file: string, reason: string): string => `${file}: ${oneLine(reason)}`;

/** The files a person accepted outside the plan, each with the last reason given for it. */
export function acceptedOutside(steps: readonly StepRecord[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of steps) {
    if (s.step !== ACCEPT_STEP) continue;
    const at = s.detail.indexOf(": ");
    if (at > 0) out.set(s.detail.slice(0, at), s.detail.slice(at + 2));
  }
  return out;
}

/**
 * What the implementer said of each file it changed outside the plan, from the "## Outside the
 * plan" section its prompt asks for: "- `path`: why". Shown next to the file, where you decide.
 */
export function outsideReasons(summary: string): Map<string, string> {
  const out = new Map<string, string>();
  const section = /^##\s+Outside the plan\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(summary)?.[1] ?? "";
  for (const line of section.split("\n")) {
    const m = /^\s*[-*]\s+`?([^`\s:]+)`?\s*:\s*(.+)$/.exec(line);
    if (m) out.set(m[1] as string, (m[2] as string).trim());
  }
  return out;
}
