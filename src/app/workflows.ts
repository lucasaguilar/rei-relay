// Finding workflow files: yours in ~/.config/rei-relay/workflows/ first (one with a built-in's
// name replaces it), then the built-in ones. A project can't define workflows: they pick programs.

import { join } from "node:path";
import { parseKeyValues, validName } from "../domain/workflow.js";
import { Refusal, type Context } from "./context.js";

export interface WorkflowFile {
  readonly name: string;
  readonly path: string;
  readonly values: ReadonlyMap<string, string>;
}

const dirs = (ctx: Context): string[] => [ctx.paths.userWorkflows, join(ctx.paths.home, "workflows")];

export function findWorkflow(ctx: Context, name: string): WorkflowFile {
  if (!validName(name)) throw new Refusal(`workflow names use a-z, 0-9, - and _: '${name}'`);
  for (const dir of dirs(ctx)) {
    const path = join(dir, `${name}.conf`);
    const text = ctx.files.read(path);
    if (text !== undefined) return { name, path, values: parseKeyValues(text) };
  }
  throw new Refusal(`unknown workflow '${name}' (see: rei-relay workflows)`);
}

export function listWorkflows(ctx: Context): WorkflowFile[] {
  const seen = new Map<string, WorkflowFile>();
  for (const dir of dirs(ctx)) {
    for (const entry of ctx.files.list(dir)) {
      if (!entry.endsWith(".conf")) continue;
      const name = entry.slice(0, -".conf".length);
      if (seen.has(name)) continue;
      const path = join(dir, entry);
      seen.set(name, { name, path, values: parseKeyValues(ctx.files.read(path) ?? "") });
    }
  }
  return [...seen.values()];
}

export function workflowsListing(ctx: Context): string[] {
  const pad = (s: string) => s.padEnd(10);
  return listWorkflows(ctx).flatMap((wf) => [
    `${pad(wf.name)} ${wf.values.get("DESCRIPTION") ?? ""}`,
    `${pad("")} steps: ${wf.values.get("STEPS") ?? ""}`,
  ]);
}
