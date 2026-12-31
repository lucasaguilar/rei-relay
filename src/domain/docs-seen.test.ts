import { describe, expect, it } from "vitest";
import { editedOutside, seenText } from "./docs-seen.js";

const hash = (t: string) => `h(${t})`;
const docs = (task?: string, plan?: string) => (f: string) => (f === "TASK.md" ? task : f === "PLAN.md" ? plan : undefined);

// TASK.md answered by hand at 14:34 left no line in steps.tsv: the gates saw it by its date, the
// history never said a person had changed the contract.
describe("documents changed outside rei-relay", () => {
  it("are the ones whose text differs from what rei-relay last saw", () => {
    const seen = seenText(docs("task v1", "plan v1"), hash);
    expect(editedOutside(seen, docs("task v2", "plan v1"), hash)).toEqual(["TASK.md"]);
  });

  it("include one that appeared since", () => {
    const seen = seenText(docs("task v1"), hash);
    expect(editedOutside(seen, docs("task v1", "a plan written by hand"), hash)).toEqual(["PLAN.md"]);
  });

  it("are none before rei-relay has seen anything: an older run has nothing to compare with", () => {
    expect(editedOutside(undefined, docs("task v2"), hash)).toEqual([]);
  });

  it("are none when the text is the same, whatever the file's date", () => {
    const seen = seenText(docs("task v1", "plan v1"), hash);
    expect(editedOutside(seen, docs("task v1", "plan v1"), hash)).toEqual([]);
  });
});
