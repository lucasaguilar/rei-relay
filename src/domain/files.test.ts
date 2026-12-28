// The run files, the index and the lines read from agents' files: the text formats rei-relay shares
// with runs written by the shell version.

import { describe, expect, it } from "vitest";
import { keyProblem } from "./run-index.js";
import {
  analysisStatus, auditAskedChanges, auditVerdict, defaultVerify, notTheChange, outsidePlan, planFiles,
  taskProblem, taskReady,
} from "./agent-output.js";
import { indexLine, listRuns, lookupRun, parseIndex } from "./run-index.js";
import { parseMeta, parseSteps, stepLine } from "./run-files.js";

describe("meta and steps.tsv", () => {
  it("keeps the last value of a key, and '=' inside a value", () => {
    const m = parseMeta("KEY=A\nVERIFY=npm test && x=1\nKEY=B\n");
    expect(m.get("KEY")).toBe("B");
    expect(m.get("VERIFY")).toBe("npm test && x=1");
  });

  it("reads and writes steps.tsv the same way", () => {
    const line = stepLine({ at: "2026-12-28T00:00:00Z", step: "verify", result: "fail", seconds: 3, detail: "a\tb\nc" });
    expect(line).toBe("2026-12-28T00:00:00Z\tverify\tfail\t3\ta b c\n");
    expect(parseSteps(line)).toEqual([{ at: "2026-12-28T00:00:00Z", step: "verify", result: "fail", seconds: 3, detail: "a b c" }]);
  });
});

describe("the run index", () => {
  const entries = parseIndex(indexLine({ key: "A", dir: "/runs/A1" }) + "B\t/runs/B\n" + "A\t/runs/A2\n" + "A\t/gone\n");
  const isRun = (dir: string) => dir !== "/gone";

  it("finds a key's last folder that still exists", () => {
    expect(lookupRun(entries, "A", isRun)).toBe("/runs/A2");
    expect(lookupRun(entries, "C", isRun)).toBeUndefined();
  });

  it("lists each run once, in order", () => {
    expect(listRuns(entries, isRun).map((e) => e.dir)).toEqual(["/runs/B", "/runs/A2"]);
  });
});

describe("lines read from agents' files", () => {
  it("reads the analysis status only from an exact last STATUS line", () => {
    expect(analysisStatus("x\nSTATUS: blocked\nSTATUS: ready\n")).toBe("ready");
    expect(analysisStatus("STATUS: ready-ish")).toBeUndefined();
    expect(analysisStatus(undefined)).toBeUndefined();
  });

  it("reads the audit verdict from the last VERDICT line", () => {
    expect(auditVerdict("VERDICT: changes\nVERDICT: pass")).toBe("pass");
    expect(auditVerdict("verdict: pass")).toBeUndefined();
    expect(auditAskedChanges("VERDICT: changes\nVERDICT: pass")).toBe(true);
  });

  it("knows a task is ready from intake or from your approval", () => {
    expect(taskReady("STATUS: ready", false)).toBe(true);
    expect(taskReady("STATUS: draft", true)).toBe(true);
    expect(taskReady("STATUS: draft", false)).toBe(false);
  });

  it("refuses a TASK.md without criteria", () => {
    expect(taskProblem("# x")).toBe("no acceptance criteria section");
    expect(taskProblem("## Acceptance criteria\nnone")).toBe("no acceptance criteria");
    expect(taskProblem("## Acceptance criteria\n- [ ] AC1: x")).toBeUndefined();
  });

  it("takes the plan's files only from its Files section", () => {
    const plan = "## Approach\nTouch `src/x.ts`.\n## Files\n- `./src/b.ts`\n- `src/a.ts` and `src/a.ts`\n## Steps\n1. `src/c.ts`\n";
    expect(planFiles(plan)).toEqual(["src/a.ts", "src/b.ts"]);
  });

  it("leaves rei-relay's own files out of the change, but not the team's config", () => {
    const files = [".rei/.env", ".rei-relay/runs/K/TASK.md", "node_modules", ".rei-relay/config", "src/a.ts"];
    expect(files.filter((f) => !notTheChange(f))).toEqual([".rei/.env", ".rei-relay/config", "src/a.ts"]);
    // An agent's own folder is out only when the run's agents declared it.
    expect(files.filter((f) => !notTheChange(f, [".rei/"]))).toEqual([".rei-relay/config", "src/a.ts"]);
    expect(outsidePlan(["src/a.ts", "src/z.ts"], ["src/a.ts"])).toEqual(["src/z.ts"]);
  });

  it("falls back to a node project's own checks", () => {
    expect(defaultVerify(true, true)).toBe("npx tsc --noEmit && npm test");
    expect(defaultVerify(true, false)).toBe("npm test");
    expect(defaultVerify(false, true)).toBeUndefined();
  });
});


describe("keyProblem", () => {
  it("takes the keys tickets have", () => {
    for (const k of ["REI-123", "PROJ_9", "v1.2-fix", "a"]) expect(keyProblem(k)).toBeUndefined();
  });

  it("refuses anything that could be a path or break a line", () => {
    for (const k of ["", "../x", "a/b", ".hidden", "a..b", "a\tb", "-x", "x".repeat(65)]) expect(keyProblem(k)).toBeDefined();
  });
});
