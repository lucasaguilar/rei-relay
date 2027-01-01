import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { changedSince, snapshot } from "./snapshot.js";

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function repo(): string {
  const d = mkdtempSync(join(tmpdir(), "rr-snap-"));
  dirs.push(d);
  const g = (...a: string[]) => execFileSync("git", ["-C", d, ...a], { stdio: "ignore" });
  g("init", "-q");
  writeFileSync(join(d, "a.txt"), "a\n");
  g("add", ".");
  g("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "a");
  return d;
}

// The page asks this at every redraw, so it must not move anything of the folder, and be quick.
describe("whether a folder changed since it was taken", () => {
  it("no right after the take; yes once a file changes or a new one appears", () => {
    const d = repo();
    writeFileSync(join(d, "a.txt"), "b\n");
    const take = snapshot(d, "refs/rei-relay/T") ?? "";
    expect(changedSince(d, take)).toBe(false);
    writeFileSync(join(d, "new.txt"), "n\n");
    expect(changedSince(d, take)).toBe(true);
  });

  // Failed under load (14 in 150): a file written twice within one tick of the disk's clock keeps
  // the stats of the first write, so git, trusting its index, reads the old content. Made certain
  // here: the file dated an hour back and its stats recorded, then edited and its stats put back.
  it("no right after the take even when git's file stats can't tell the edit apart", () => {
    const d = repo();
    const sh = (cmd: string, ...a: string[]) => execFileSync(cmd, a, { cwd: d, stdio: "ignore" });
    sh("git", "config", "core.trustctime", "false");
    sh("touch", "-t", "202001010000", "a.txt");
    sh("git", "update-index", "--refresh");
    // touch -r keeps the nanoseconds; a Date would round them off, and git would see the edit.
    const ref = join(mkdtempSync(join(tmpdir(), "rr-ref-")), "ref");
    dirs.push(dirname(ref));
    sh("touch", "-r", "a.txt", ref);
    writeFileSync(join(d, "a.txt"), "b\n");
    sh("touch", "-r", ref, "a.txt");
    const take = snapshot(d, "refs/rei-relay/T") ?? "";
    expect(changedSince(d, take)).toBe(false);
  });

  it("no when git can't tell: a warning must not come from a failure", () => {
    expect(changedSince(repo(), "0000000000000000000000000000000000000000")).toBe(false);
  });
});
