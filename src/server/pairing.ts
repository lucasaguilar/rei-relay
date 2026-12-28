// Pairing a browser with rei-relay serve, so its buttons answer to a person and not to any local
// process. serve prints a code at its own terminal (an agent's shell has none, and can't read
// one it didn't open); typing it in the page gives that browser a session cookie.
// Like 'rei-relay approve', this stops habits, not a forger with your terminal.

import { randomBytes, timingSafeEqual } from "node:crypto";

// No 0/O, 1/I/L: the code is read off a screen and typed by hand.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
/** Wrong codes before pairing locks until serve restarts: 40 bits can't be guessed in 5 tries. */
export const MAX_FAILURES = 5;
export const COOKIE = "rei_relay_session";

const normalize = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

export class Pairing {
  readonly code: string;
  private readonly sessions = new Set<string>();
  private failures = 0;

  constructor(random: (n: number) => Buffer = randomBytes) {
    const chars = [...random(8)].map((b) => ALPHABET[b % ALPHABET.length]).join("");
    this.code = `${chars.slice(0, 4)}-${chars.slice(4)}`;
  }

  get locked(): boolean {
    return this.failures >= MAX_FAILURES;
  }

  /** A new session for a right code; undefined for a wrong one, or for any once locked. */
  pair(code: string): string | undefined {
    if (this.locked) return undefined;
    const a = Buffer.from(normalize(code));
    const b = Buffer.from(normalize(this.code));
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      this.failures++;
      return undefined;
    }
    const session = randomBytes(32).toString("hex");
    this.sessions.add(session);
    return session;
  }

  /** True when the request's Cookie header carries a session this server gave out. */
  knows(cookieHeader: string | undefined): boolean {
    for (const part of (cookieHeader ?? "").split(";")) {
      const [name, value] = part.trim().split("=");
      if (name === COOKIE && value && this.sessions.has(value)) return true;
    }
    return false;
  }
}

export const sessionCookie = (session: string): string => `${COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/`;
