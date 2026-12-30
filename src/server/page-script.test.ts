import { describe, expect, it } from "vitest";
import { PAGE_JS } from "./page-script.js";

// PAGE_JS is a template literal: a backslash written once in the source is gone by the time the
// browser runs it (`\w` arrives as `w`), and the page showed "{where} · rama {branch}" unfilled.
// So run the regexes the browser actually gets, not the ones the source seems to hold.
const line = (start: string) => {
  const found = PAGE_JS.split("\n").find((l) => l.trim().startsWith(start));
  if (!found) throw new Error(`no line starting with ${start}`);
  return found.trim();
};

describe("page script", () => {
  it("fills the form's templates", () => {
    const fill = new Function(`${line("const fill =")} return fill;`)() as (s: string, v: object) => string;
    expect(fill("{where} · {commits}", { where: "repo x", commits: 2 })).toBe("repo x · 2");
  });

  it("takes the run's name from a key in the request", () => {
    const src = line("const m =").replace(/^const m = /, "").replace(/\.exec\(text\.value\);$/, "");
    const re = new Function(`return ${src};`)() as RegExp;
    expect(re.exec("Fix login (PROJ-123) today")?.[0]).toBe("PROJ-123");
  });
});

// The form's helpers live inside `if (form) { ... }`; the click handler is outside it. A helper
// used there by name threw ReferenceError on click, after the button was disabled: the page froze
// with no message. Whatever the handler needs from the form must be declared before the block.
describe("the new-run form block", () => {
  it("leaves nothing the rest of the script uses by name", () => {
    const start = PAGE_JS.indexOf("  if (form) {\n");
    const end = PAGE_JS.indexOf("\n  }\n", start);
    expect(start).toBeGreaterThan(0);
    const block = PAGE_JS.slice(start, end), after = PAGE_JS.slice(end);
    const names = [...block.matchAll(/(?:const|let)\s+([^=;]+?)\s*=/g)]
      .flatMap((m) => (m[1] as string).split(",").map((n) => n.trim()))
      .filter((n) => /^[A-Za-z_$][\w$]*$/.test(n));
    const declaredInBlock = names.filter((n) => !new RegExp(`(?:const|let)[^;]*\\b${n}\\b`).test(PAGE_JS.slice(0, start)));
    // A name the rest declares for itself (the handler's own key, msg) is its own, not the form's.
    const ownAfter = (n: string) => new RegExp(`(?:const|let)[^;]*\\b${n}\\b\\s*=`).test(after);
    const leaked = declaredInBlock.filter((n) => !ownAfter(n) && new RegExp(`\\b${n}\\b`).test(after));
    expect(leaked).toEqual([]);
  });
});

// A browser inside another app (Orca's pane, an editor's preview) may never show prompt(): it
// returns null at once, and the Approve button did nothing at all. Everything is asked in the page.
describe("the page script's dialogs", () => {
  it("uses none of the browser's own", () => {
    expect(PAGE_JS).not.toMatch(/\b(prompt|confirm|alert)\(/);
  });
});

// rei-chat-secrets, 2026-12-30: a stage was an anchor, which scrolled the bar off the screen.
describe("a stage's panel", () => {
  it("opens in place: the click is the script's, not a jump to an anchor", () => {
    expect(PAGE_JS).toMatch(/closest\('\.stage a\[href\^="#stage-"\]/);
    expect(PAGE_JS).toContain("e.preventDefault()");
  });
});
