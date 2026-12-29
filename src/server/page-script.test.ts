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
