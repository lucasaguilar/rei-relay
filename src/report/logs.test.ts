import { describe, expect, it } from "vitest";
import { run } from "../domain/__fixtures__/run.js";
import { failedLog, logTail } from "./logs.js";

// A failed step names its log ("see logs/intake.err"); the page shows why from it, so the person
// doesn't go looking for a file to learn that a server wasn't running.
describe("failedLog", () => {
  it("is the log the last failed step names", () => {
    expect(failedLog(run({ history: ["intake fail rei failed, see logs/intake.err"] }))).toBe("logs/intake.err");
  });

  it("is verify's own log, which lives beside the run's files", () => {
    expect(failedLog(run({ history: ["verify fail 'npm test' exited 1, see verify.log"] }))).toBe("verify.log");
  });

  it("is nothing once the step passed again, or when the failure names no log", () => {
    expect(failedLog(run({ history: ["intake fail rei failed, see logs/intake.err", "intake pass"] }))).toBeUndefined();
    expect(failedLog(run({ history: ["verify fail tests failed"] }))).toBeUndefined();
    expect(failedLog(run({ history: ["verify fail see meta"] }))).toBeUndefined();
  });

  it("never names a path outside the run's logs", () => {
    expect(failedLog(run({ history: ["intake fail see logs/../meta"] }))).toBeUndefined();
  });
});

describe("logTail", () => {
  it("keeps the last lines that say something: no colours, blanks or the shell's job lines", () => {
    const log = "\u001b[33m⚠️  cannot reach lmstudio\u001b[0m\n\nrei: cannot run here\n[1]-  Exit 1                  \"$@\"\n";
    expect(logTail(log)).toBe("⚠️  cannot reach lmstudio\nrei: cannot run here");
  });

  it("keeps only the end of a long log", () => {
    const log = Array.from({ length: 50 }, (_, i) => `line ${i}`).join("\n");
    expect(logTail(log, 3)).toBe("line 47\nline 48\nline 49");
  });
});
