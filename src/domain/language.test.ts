import { describe, expect, it } from "vitest";
import { languageNote, runLang } from "./language.js";

// Lucas, 2027-01-01: a run started in Spanish gets its documents in Spanish; English by default.
describe("the language a run's documents are written in", () => {
  it("English adds nothing: the prompts are already in English", () => {
    expect(languageNote("en")).toBe("");
    expect(languageNote(undefined)).toBe("");
  });

  it("Spanish asks for the prose in Spanish, and names what rei-relay reads, to keep as it is", () => {
    const note = languageNote("es");
    expect(note).toMatch(/Spanish/);
    for (const kept of ["STATUS:", "VERDICT:", "## Acceptance criteria", "## Files", "## Outside the plan", "- [ ] AC", "yes, partly or no"]) {
      expect(note).toContain(kept);
    }
    // The repository's own conventions win: REI keeps its code and comments in English.
    expect(note).toMatch(/comments/);
  });

  it("a run takes the language it is given, else the setting, else English; none for an unknown one", () => {
    expect(runLang(undefined, undefined)).toBe("en");
    expect(runLang(undefined, "es")).toBe("es");
    expect(runLang("en", "es")).toBe("en");
    expect(runLang("fr", undefined)).toBeUndefined();
  });
});
