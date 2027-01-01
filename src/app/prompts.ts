// The prompts in prompts/<name>.md, with {{NAME}} placeholders filled in order. A value may itself
// hold text like {{PLAN}} (a diff full of templates, say): it is filled in place, in the order the
// values come, as the shell version did.

import { join } from "node:path";
import { languageNote } from "../domain/language.js";
import { Refusal, type Context } from "./context.js";

export function fill(template: string, values: ReadonlyArray<readonly [string, string]>): string {
  let text = template;
  for (const [name, value] of values) text = text.split(`{{${name}}}`).join(value);
  return text;
}

/** Renders prompts/<name>.md into the run's logs/<name>.prompt and returns that path. */
export function writePrompt(
  ctx: Context,
  run: ReturnType<Context["openRun"]>,
  name: string,
  values: ReadonlyArray<readonly [string, string]>,
): string {
  const template = ctx.files.read(join(ctx.paths.home, "prompts", `${name}.md`));
  if (template === undefined) throw new Refusal(`prompts/${name}.md is missing from rei-relay`);
  const file = `logs/${name}.prompt`;
  // Every agent of the run writes in its language: one place, so no prompt is left out.
  run.write(file, fill(template, values) + languageNote(run.meta().get("LANG")));
  return run.path(file);
}
