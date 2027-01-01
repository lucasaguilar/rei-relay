import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

  it("no when git can't tell: a warning must not come from a failure", () => {
    expect(changedSince(repo(), "0000000000000000000000000000000000000000")).toBe(false);
  });
});
