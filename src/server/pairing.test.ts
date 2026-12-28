import { describe, expect, it } from "vitest";
import { COOKIE, MAX_FAILURES, Pairing } from "./pairing.js";

describe("Pairing", () => {
  it("makes a code that is easy to read off a screen", () => {
    expect(new Pairing().code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  });

  it("gives a session for the right code, typed loosely, and knows it after", () => {
    const p = new Pairing();
    const session = p.pair(` ${p.code.toLowerCase().replace("-", "")} `);
    expect(session).toMatch(/^[0-9a-f]{64}$/);
    expect(p.knows(`other=1; ${COOKIE}=${session}`)).toBe(true);
  });

  it("knows no session it didn't give out", () => {
    const p = new Pairing();
    expect(p.knows(`${COOKIE}=deadbeef`)).toBe(false);
    expect(p.knows(undefined)).toBe(false);
  });

  it(`locks after ${MAX_FAILURES} wrong codes, even for the right one`, () => {
    const p = new Pairing();
    for (let i = 0; i < MAX_FAILURES; i++) expect(p.pair("WRONG-CODE")).toBeUndefined();
    expect(p.locked).toBe(true);
    expect(p.pair(p.code)).toBeUndefined();
  });
});
