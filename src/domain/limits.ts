// How long an agent or the verify command may run. A hung one would hold its run, and its lock,
// forever: fine while someone watches, not when nobody does. Given in minutes, which is how people
// think of an agent's work; 0 means no limit, for whoever wants to wait.

const MINUTES = /^\d+(?:\.\d+)?$/;

export function limitProblem(name: string, raw: string | undefined): string | undefined {
  if (raw === undefined || raw === "" || MINUTES.test(raw)) return undefined;
  return `${name} is '${raw}': it takes a number of minutes (0 for no limit)`;
}

/** Seconds, from minutes; undefined for no limit. At least 1: a limit stops a command, never skips it. */
export function limitSeconds(raw: string | undefined, defaultMinutes: number): number | undefined {
  const minutes = raw === undefined || raw === "" ? defaultMinutes : Number(raw);
  return minutes === 0 ? undefined : Math.max(1, Math.round(minutes * 60));
}

export const forHumans = (seconds: number): string => (seconds < 120 ? `${seconds}s` : `${Math.round(seconds / 60)} min`);

export const AGENT_LIMIT = { name: "RELAY_AGENT_TIMEOUT", defaultMinutes: 60 } as const;
export const VERIFY_LIMIT = { name: "RELAY_VERIFY_TIMEOUT", defaultMinutes: 30 } as const;
