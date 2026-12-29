// New tests must fail without the change: a test that passes on the base's code tests nothing the
// change did. Once verify passed, the change's code is set aside (its tests stay) and the same
// verify command runs twice on the base's code:
//   1. without the new tests: it must pass, or the base fails on its own and proves nothing;
//   2. with them: it must FAIL. If it passes, verify fails: the tests don't test the change.
// Then the change is put back, and its fingerprint must be what verify saw.

import { ignoredOf } from "../domain/agents.js";
import { limitSeconds, VERIFY_LIMIT } from "../domain/limits.js";
import { testChanges } from "../domain/test-changes.js";
import { splitTests } from "../domain/test-files.js";
import { TIMED_OUT, type Exit, type RunStore } from "../ports/index.js";
import { setting, type Context } from "./context.js";
import { treeNow } from "./tree.js";


export interface NewTestsCheck {
  readonly ok: boolean;
  /** For the step's line, when there is something to say. */
  readonly detail?: string;
  /** For the auditor, after verify's own summary. */
  readonly summary: string;
}

const named = (files: readonly string[]): string =>
  files.length <= 5 ? files.join(", ") : `${files.slice(0, 5).join(", ")} and ${files.length - 5} more`;

/**
 * Changes to the tests that let verify pass without testing more. A focused test fails verify;
 * the rest are for the auditor to weigh, since a task may ask for them.
 */
export function lookAtTestChanges(ctx: Context, run: RunStore, wt: string): NewTestsCheck {
  const meta = run.meta();
  const { focused, notes } = testChanges(ctx.vcs.fullDiff(wt, meta.get("BASE_SHA") ?? "", ignoredOf(meta)));
  const listed = notes.length === 0 ? "" : `Test changes to look at, each must be what the task asks for:\n${notes.map((n) => `- ${n}\n`).join("")}`;
  if (focused.length > 0) {
    const why = `a test is focused, so the others didn't run: ${focused.join(", ")}`;
    return { ok: false, detail: why, summary: `Focused tests: ${focused.join(", ")}\n${listed}` };
  }
  const n = notes.length;
  return n === 0 ? { ok: true, summary: "" } : { ok: true, detail: `${n} test change${n === 1 ? "" : "s"} to look at`, summary: listed };
}

/** How long the verify command may run, on the change's code or the base's. */
export const verifyLimit = (ctx: Context): number | undefined =>
  limitSeconds(setting(ctx, VERIFY_LIMIT.name), VERIFY_LIMIT.defaultMinutes);

/** Where a change waits while the check runs on the base's code. */
const asideDir = (run: RunStore): string => run.path("aside");

/**
 * A check killed in the middle leaves the base's code in the worktree. Every command that touches
 * the run calls this first: it puts the change back, before anything reads or judges the code.
 */
export function putBackAside(ctx: Context, run: RunStore): void {
  const wt = run.meta().get("WORKTREE");
  if (!wt || !ctx.files.exists(asideDir(run))) return;
  ctx.vcs.putBack(wt, asideDir(run));
  ctx.vcs.discardAside(asideDir(run));
  ctx.output.err("rei-relay: put back the change that a check killed in the middle had set aside");
}

export function checkNewTests(ctx: Context, run: RunStore, command: string, wt: string): NewTestsCheck {
  if (setting(ctx, "RELAY_CHECK_NEW_TESTS") === "0") {
    return { ok: true, summary: "New tests: not checked (RELAY_CHECK_NEW_TESTS=0)." };
  }
  const meta = run.meta();
  const base = meta.get("BASE_SHA") ?? "";
  const { tests, code } = splitTests(ctx.vcs.changedFiles(wt, base, ignoredOf(meta)));
  if (tests.length === 0) return { ok: true, summary: "No test files changed: nothing shows that the change is tested." };
  if (code.length === 0) return { ok: true, summary: `Only tests changed (${named(tests)}): nothing to fail without.` };

  const before = treeNow(ctx, run);
  const dir = asideDir(run);
  // The same limit as verify's: the base's code may hang where the change's didn't.
  const limit = verifyLimit(ctx);
  let onBase: Exit;
  let withTests: Exit;
  ctx.vcs.setAside(wt, base, [...tests, ...code], dir);
  try {
    onBase = ctx.shell.run(command, wt, run.path("verify-base.log"), limit);
    ctx.vcs.putBack(wt, dir, tests);
    withTests = ctx.shell.run(command, wt, run.path("verify-new-tests.log"), limit);
  } finally {
    ctx.vcs.putBack(wt, dir);
  }
  // Only once the code is the code verify saw do the copies go: else they are how to recover it.
  if (treeNow(ctx, run) !== before) {
    const why = `the worktree differs from before the check of the new tests (did the verify command write files?): the change is kept in ${dir}`;
    return { ok: false, detail: why, summary: `New tests: ${why}.` };
  }
  ctx.vcs.discardAside(dir);

  const which = `New tests (${named(tests)})`;
  // A run stopped by the limit says nothing either way: hung is neither a pass nor a fail.
  if (onBase === TIMED_OUT || withTests === TIMED_OUT) {
    return {
      ok: true,
      detail: "the new tests are unproven: verify on the base's code did not finish in time",
      summary: `${which}: unproven, verify on the base's code did not finish within ${VERIFY_LIMIT.name}.`,
    };
  }
  if (onBase !== 0) {
    return {
      ok: true,
      detail: "the base fails verify on its own: the new tests are unproven",
      summary: `${which}: unproven, the base fails verify on its own (exit ${onBase}, see verify-base.log).`,
    };
  }
  if (withTests === 0) {
    return {
      ok: false,
      detail: `the new tests pass without the change: they don't test it (${named(tests)})`,
      summary: `${which}: they PASS without the change, so they don't test it.`,
    };
  }
  return {
    ok: true,
    detail: "the new tests fail without the change",
    summary: `${which}: they fail without the change (exit ${withTests}) and pass with it.`,
  };
}
