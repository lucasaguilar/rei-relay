// A run's logs as the page shows them: why the last step failed, read from the log it names.

import type { RunSnapshot } from "../domain/snapshot.js";

/** The run's logs/ folder holds only plain names: this keeps a step's detail from naming more. */
export const LOG_NAME = /^[A-Za-z0-9][\w.-]*$/;

// verify writes its log beside the run's files; every other step writes into logs/.
const ROOT_LOGS = ["verify.log"];

/** The log the last step names when it failed ("see logs/intake.err"), as a path in the run. */
export function failedLog(s: RunSnapshot): string | undefined {
  const last = s.steps.at(-1);
  if (!last || last.result === "pass") return undefined;
  const path = /\bsee (\S+?)[,.;)]?(?:\s|$)/.exec(last.detail)?.[1] ?? "";
  if (ROOT_LOGS.includes(path)) return path;
  const name = path.startsWith("logs/") ? path.slice(5) : "";
  return name && LOG_NAME.test(name) && !name.includes("..") ? path : undefined;
}

// \u001b[..m colours, and the line bash prints when a background job ends ("[1]- Exit 1  ...").
export const LOG_COLOUR = /\u001b\[[0-9;]*[A-Za-z]/g;
const JOB_LINE = /^\[\d+\][-+]?\s+(Exit|Done|Killed|Terminated)\b/;

/** The last <lines> lines of <log> that say something. */
export function logTail(log: string, lines = 12): string {
  return log.replace(LOG_COLOUR, "").split("\n").map((l) => l.trimEnd())
    .filter((l) => l.trim() && !JOB_LINE.test(l)).slice(-lines).join("\n");
}
