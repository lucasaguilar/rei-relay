// The documents a person may change: TASK.md (the contract) and PLAN.md. rei-relay keeps a
// fingerprint of each as it last saw them, written by its own steps or saved from a page, in
// docs-seen. A text that differs from it was changed outside rei-relay, by hand or by an agent,
// and the history says so, the way a change to the code made by hand is noticed.

export const WATCHED = ["TASK.md", "PLAN.md"] as const;

type Read = (file: string) => string | undefined;
type Hash = (text: string) => string;

/** What docs-seen holds for the documents as they are now: "<file>\t<fingerprint>" lines. */
export function seenText(read: Read, hash: Hash): string {
  return WATCHED.flatMap((f) => {
    const text = read(f);
    return text === undefined ? [] : [`${f}\t${hash(text)}\n`];
  }).join("");
}

/** The documents changed since rei-relay last saw them. None for a run that never recorded any. */
export function editedOutside(seen: string | undefined, read: Read, hash: Hash): string[] {
  if (seen === undefined) return [];
  const was = new Map(seen.split("\n").filter(Boolean).map((l) => l.split("\t") as [string, string]));
  return WATCHED.filter((f) => {
    const text = read(f);
    return text !== undefined && was.get(f) !== hash(text);
  });
}
