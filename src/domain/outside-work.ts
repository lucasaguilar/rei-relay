// A review of a folder judges work nobody in rei-relay wrote: no implementer's report, only the
// folder's commits and what isn't committed yet. The snapshot puts the latter in a commit of its
// own, and an auditor reading the range takes it for one of the person's commits: say which is which.

/** The subject of the commit the snapshot makes for work not committed yet (adapters/snapshot.ts). */
export const WIP_SUBJECT = "rei-relay: work in progress, as it was when reviewed";

export interface Commit {
  readonly sha: string;
  readonly subject: string;
}

/** The note that stands in for the implementer's report on a review of <folder>. */
export function outsideWork(folder: string, commits: readonly Commit[], wipFiles: readonly string[]): string {
  const own = commits.filter((c) => c.subject !== WIP_SUBJECT);
  const lines = [`None: the change was written outside rei-relay, in ${folder}. What the diff is made of:`];
  lines.push(own.length ? `Its commits since the base:\n${own.map((c) => `- ${c.sha} ${c.subject}`).join("\n")}` : "No commits since the base.");
  lines.push(wipFiles.length
    ? `Work not committed yet, in these files (rei-relay took it as it was; it is not a commit of theirs):\n${wipFiles.map((f) => `- ${f}`).join("\n")}`
    : "Nothing uncommitted.");
  return `${lines.join("\n")}\n`;
}
