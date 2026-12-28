import { describe, expect, it } from "vitest";
import { expandPath, mergeSettings, parseConfig, PROJECT_KEYS, USER_KEYS } from "./config.js";

describe("parseConfig", () => {
  it("reads KEY=value, skips comments and strips one pair of quotes", () => {
    const c = parseConfig('# mine\n\nRELAY_LANG=es\nRELAY_RUNS_DIR="~/hub/{repo}/runs"\n', USER_KEYS, "user");
    expect(Object.fromEntries(c.values)).toEqual({ RELAY_LANG: "es", RELAY_RUNS_DIR: "~/hub/{repo}/runs" });
    expect(c.warnings).toEqual([]);
  });

  it("ignores, and says so, a key the file does not own and a line that isn't KEY=value", () => {
    const c = parseConfig("RELAY_VERIFY=true\nRELAY_REI=/evil\nexport X=1\n", PROJECT_KEYS, "project");
    expect(Object.fromEntries(c.values)).toEqual({ RELAY_VERIFY: "true" });
    expect(c.warnings).toEqual([
      "project: ignored RELAY_REI (this file may set only: RELAY_VERIFY RELAY_DIFF_MAX_CHARS)",
      "project: ignored a line that is not KEY=value",
    ]);
  });

  it("accepts a custom agent's command through the RELAY_AGENT_CMD_* pattern, never in a project file", () => {
    const line = 'RELAY_AGENT_CMD_CODEX_EDIT=codex exec -q "$RELAY_PROMPT_FILE"\n';
    expect(parseConfig(line, USER_KEYS, "user").values.get("RELAY_AGENT_CMD_CODEX_EDIT")).toBe('codex exec -q "$RELAY_PROMPT_FILE"');
    expect(parseConfig(line, PROJECT_KEYS, "project").values.size).toBe(0);
  });

  it("keeps the first value of a repeated key", () => {
    expect(parseConfig("RELAY_LANG=en\nRELAY_LANG=es\n", USER_KEYS, "u").values.get("RELAY_LANG")).toBe("en");
  });
});

describe("mergeSettings", () => {
  it("lets the environment beat the files, and earlier files beat later ones", () => {
    const user = parseConfig("RELAY_LANG=es\nRELAY_NOTIFY=off\n", USER_KEYS, "u");
    const project = parseConfig("RELAY_VERIFY=npm test\n", PROJECT_KEYS, "p");
    const merged = mergeSettings({ RELAY_NOTIFY: "", PATH: "/bin" }, user, project);
    expect(Object.fromEntries(merged)).toEqual({ RELAY_LANG: "es", RELAY_NOTIFY: "", RELAY_VERIFY: "npm test" });
  });
});

describe("expandPath", () => {
  it("expands ~ and the repo placeholders", () => {
    expect(expandPath("~/hub/{repo}/runs", "/code/rei", "/home/me")).toBe("/home/me/hub/rei/runs");
    expect(expandPath("{parent}/worktrees/{repo}", "/code/rei", "/home/me")).toBe("/code/worktrees/rei");
    expect(expandPath("{root}/.rei-relay/runs", "/code/rei", "/home/me")).toBe("/code/rei/.rei-relay/runs");
  });
});
