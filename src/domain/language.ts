// The language of a run's documents, picked when the run starts (English by default). rei-relay
// reads fixed lines in what the agents write, so a translated marker would stop a gate: the note
// asks for the prose in the run's language and names every marker to keep as it is.

export const RUN_LANGS = ["en", "es"] as const;

/** The run's language: the one it was given, else the RELAY_LANG setting, else English;
 *  undefined for one rei-relay doesn't know. */
export function runLang(given: string | undefined, setting: string | undefined): string | undefined {
  const lang = given || setting || "en";
  return (RUN_LANGS as readonly string[]).includes(lang) ? lang : undefined;
}

const NAMES: Record<string, string> = { es: "Spanish" };

/** What every prompt of a run in <lang> ends with; nothing for English, the prompts' own language. */
export function languageNote(lang: string | undefined): string {
  const name = NAMES[lang ?? ""];
  if (!name) return "";
  return `

## Language

Write the prose of the document you produce (TASK.md, ANALYSIS.md, PLAN.md, IMPLEMENT.md, FIX.md,
AUDIT.md) in ${name}. rei-relay reads some of it, so keep these exactly as they are, in English:
- the STATUS: and VERDICT: lines and their values (draft, ready, blocked, pass, changes);
- the headings the format above names, such as ## Acceptance criteria, ## Out of scope, ## Files
  and ## Outside the plan;
- the criteria's "- [ ] ACn:" start, and each criterion's mark in an audit: yes, partly or no;
- file paths.
Code, code comments and commit messages follow the repository's own conventions, not this
language.
`;
}
