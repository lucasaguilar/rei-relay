import { describe, expect, it } from "vitest";
import { CliAgents, claudeArgs } from "./agents.js";
import { USER_KEYS, PROJECT_KEYS, keyAllowed } from "../domain/config.js";

const allowed = (args: readonly string[]) => args.slice(args.indexOf("--allowedTools") + 1, args.indexOf("--disallowedTools"));

describe("the tools Claude may use", () => {
  it("implementing adds the commands of RELAY_CLAUDE_ALLOW, so an Angular project can run ng and npm install", () => {
    const args = claudeArgs("edit", "Bash(npx ng:*), Bash(npx ngc:*),Bash(npm install:*)");
    expect(allowed(args)).toEqual(expect.arrayContaining(["Bash(npx ng:*)", "Bash(npx ngc:*)", "Bash(npm install:*)", "Bash(npm test:*)"]));
    // Never allowed, whatever the setting says: the person commits and pushes.
    expect(args.slice(args.indexOf("--disallowedTools") + 1)).toContain("Bash(git push:*)");
  });

  it("without the setting, the built-in list only", () => {
    expect(allowed(claudeArgs("edit", undefined))).not.toContain("Bash(npx ng:*)");
    expect(allowed(claudeArgs("edit", " , "))).not.toContain("");
  });

  it("planning stays read-only: the setting does not reach it", () => {
    expect(claudeArgs("read", "Bash(npm install:*)")).not.toContain("Bash(npm install:*)");
  });

  it("is yours, never a project's: a cloned repo must not choose what runs on your machine", () => {
    expect(keyAllowed("RELAY_CLAUDE_ALLOW", USER_KEYS)).toBe(true);
    expect(keyAllowed("RELAY_CLAUDE_ALLOW", PROJECT_KEYS)).toBe(false);
  });
});

describe("an agent that isn't set up", () => {
  const agents = new CliAgents(new Map());

  it("REI without a config in the folder: names the folder, the file and the two ways to set it up", () => {
    const why = agents.explainFailure("rei", "rei: no configuration found for /w/X. Run `rei --config` in a terminal to set it up.", "/w/X");
    expect(why).toContain("/w/X");
    expect(why).toContain(".rei/.env");
    expect(why).toContain("rei --config");
  });

  it("any other failure keeps pointing at its log", () => {
    expect(agents.explainFailure("rei", "model not found", "/w/X")).toBeUndefined();
    expect(agents.explainFailure("claude", "no configuration found", "/w/X")).toBeUndefined();
  });
});
