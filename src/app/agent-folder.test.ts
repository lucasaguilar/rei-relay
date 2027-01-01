import { describe, expect, it } from "vitest";
import { agentFolder } from "./report.js";

const there = (...dirs: string[]) => (d: string) => dirs.includes(d);

// Your agent opens where your work is. For a review that is your own folder: the run's copy is
// rei-relay's, replaced whole at every take, so a fix made there would be lost.
describe("where the page tells you to open your agent", () => {
  it("your folder on a review of a folder, even once the copy exists", () => {
    const meta = new Map([["REPO", "/repo"], ["WORKTREE", "/w/T-relay"], ["WORKING", "/w/T"]]);
    expect(agentFolder(meta, there("/w/T-relay", "/w/T"))).toBe("/w/T");
  });

  it("the run's worktree on a run the agents implement", () => {
    const meta = new Map([["REPO", "/repo"], ["WORKTREE", "/w/K"]]);
    expect(agentFolder(meta, there("/w/K"))).toBe("/w/K");
  });

  it("the repo before there is a worktree, or once it is gone", () => {
    expect(agentFolder(new Map([["REPO", "/repo"], ["WORKTREE", "/w/K"]]), there())).toBe("/repo");
  });
});
