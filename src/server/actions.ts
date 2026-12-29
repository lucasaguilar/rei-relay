// The POST side of rei-relay serve: pairing a browser, and the buttons. Every one of them is
// refused unless serve was started at a terminal, the request comes from serve's own page (Origin),
// carries JSON (a cross-site form can't), and, past pairing, a paired browser's session.

import { approveFromPage, saveFromPage, startRun } from "../app/actions.js";
import { addRepoFromPage, newRunFromPage } from "../app/new-from-page.js";
import { Refusal, type Context } from "../app/context.js";
import { sessionCookie, type Pairing } from "./pairing.js";
import type { Request, Response } from "./routes.js";

export interface ServerState {
  readonly port: number;
  readonly lang: string;
  /** Undefined when serve has no terminal to show a code on: then it is read-only. */
  readonly pairing: Pairing | undefined;
  /** Runs started from a page and still going, by key. */
  readonly running: Set<string>;
}

const json = (status: number, message: string, headers: Record<string, string> = {}): Response => ({
  status,
  type: "application/json; charset=utf-8",
  body: JSON.stringify({ message }),
  headers,
});

function bodyOf(req: Request): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(req.body ?? "");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}
const field = (body: Record<string, unknown>, name: string): string => (typeof body[name] === "string" ? (body[name] as string) : "");

export function post(ctx: Context, req: Request, path: string, state: ServerState): Response {
  const { pairing } = state;
  if (!pairing) return json(403, "the buttons are off: rei-relay serve was not started at a terminal");
  if (req.origin !== `http://${req.host}`) return json(403, "only rei-relay serve's own page may do this");
  if (!(req.contentType ?? "").startsWith("application/json")) return json(415, "send JSON");
  const body = bodyOf(req);
  if (!body) return json(400, "the body is not a JSON object");

  if (path === "/pair") {
    if (pairing.locked) return json(403, "too many wrong codes: restart rei-relay serve for a new one");
    const session = pairing.pair(field(body, "code"));
    if (!session) return json(403, "that is not the code rei-relay serve printed at its terminal");
    return json(200, "paired", { "Set-Cookie": sessionCookie(session) });
  }
  if (!pairing.knows(req.cookie)) return json(401, "pair this browser first, with the code at serve's terminal");

  if (path === "/repos") {
    try {
      return json(200, addRepoFromPage(ctx, field(body, "path")));
    } catch (e) {
      if (e instanceof Refusal) return json(409, e.message);
      throw e;
    }
  }
  if (path === "/new") {
    try {
      const key = newRunFromPage(ctx, {
        key: field(body, "key"), repo: field(body, "repo"), workflow: field(body, "workflow"),
        text: field(body, "text"), branch: field(body, "branch"),
        kind: field(body, "kind"), folder: field(body, "folder"), base: field(body, "base"),
      });
      return json(200, key);
    } catch (e) {
      if (e instanceof Refusal) return json(409, e.message);
      throw e;
    }
  }

  const m = /^\/run\/([^/]+)\/(approve|run|save)$/.exec(path);
  if (!m) return json(404, "not found");
  let key: string;
  try {
    key = decodeURIComponent(m[1] as string);
  } catch {
    return json(400, "bad run key");
  }
  try {
    if (m[2] === "save") {
      return json(200, saveFromPage(ctx, key, field(body, "file"), field(body, "text"), field(body, "hash")));
    }
    if (m[2] === "approve") {
      return json(200, approveFromPage(ctx, key, field(body, "gate"), field(body, "key"), field(body, "hash")));
    }
    if (state.running.has(key)) return json(409, `rei-relay run ${key} is already running from a page`);
    const message = startRun(ctx, key, () => state.running.delete(key));
    state.running.add(key);
    return json(200, message);
  } catch (e) {
    if (e instanceof Refusal) return json(409, e.message);
    throw e;
  }
}
