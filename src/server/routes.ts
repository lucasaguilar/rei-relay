// What rei-relay serve answers, as a function from a request to a response, apart from the
// HTTP glue so it can be read on its own. GET draws pages; POST (actions.ts) is the buttons.

import { createHash } from "node:crypto";
import { controlsFor } from "../app/actions.js";
import { Refusal, type Context } from "../app/context.js";
import { newRunForm } from "../app/new-from-page.js";
import { indexPage, logPage, runPage, serverLinks } from "../app/report.js";
import { post, type ServerState } from "./actions.js";
import { PAGE_JS } from "./page-script.js";

export interface Request {
  readonly method: string;
  readonly url: string;
  readonly host: string | undefined;
  readonly origin?: string | undefined;
  readonly cookie?: string | undefined;
  readonly contentType?: string | undefined;
  readonly body?: string;
}

export interface Response {
  readonly status: number;
  readonly type: string;
  readonly body: string;
  readonly headers?: Readonly<Record<string, string>>;
}

// The pages hold every word an agent wrote, so nothing runs on them but our own script, and they
// reach nothing but this server. Text is escaped anyway: this is the second lock, not the first.
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; " +
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

const html = (body: string): Response => ({ status: 200, type: "text/html; charset=utf-8", body });
const plain = (status: number, body: string): Response => ({ status, type: "text/plain; charset=utf-8", body: `${body}\n` });
const versionOf = (page: string): string => createHash("sha1").update(page).digest("hex");
// Bare, with no newline: the page compares it to its data-version as it is.
const version = (page: string): Response => ({ status: 200, type: "text/plain; charset=utf-8", body: versionOf(page) });

function live(page: string, versionUrl: string): string {
  const tag = `<script src="/page.js" data-version="${versionOf(page)}" data-src="${versionUrl}" defer></script>`;
  return page.replace("</body>", `${tag}</body>`);
}

/** The hosts a browser on this machine sends: anything else is another site reaching in. */
export const localHosts = (port: number): string[] => [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];

export function route(ctx: Context, req: Request, state: ServerState): Response | Promise<Response> {
  // DNS rebinding: a web page can point its own name at 127.0.0.1, but not change the Host it sends.
  if (!req.host || !localHosts(state.port).includes(req.host)) return plain(403, "rei-relay serve answers only to this machine");
  const path = new URL(req.url, "http://localhost").pathname;
  if (req.method === "POST") return post(ctx, req, path, state);
  if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "rei-relay serve takes GET, and POST from its own page");

  if (path === "/page.js") return { status: 200, type: "text/javascript; charset=utf-8", body: PAGE_JS };
  if (path === "/" || path === "/version") {
    const form = state.pairing ? { ...newRunForm(ctx, state.pairing.knows(req.cookie)), choose: !!state.folderWindow } : undefined;
    const page = indexPage(ctx, state.lang, serverLinks, form);
    return path === "/" ? html(live(page, "/version")) : version(page);
  }
  const lg = /^\/run\/([^/]+)\/log\/([^/]+)(\/version)?$/.exec(path);
  if (lg) {
    try {
      const [key, name] = [decodeURIComponent(lg[1] as string), decodeURIComponent(lg[2] as string)];
      const page = logPage(ctx, key, name, state.lang);
      return lg[3] ? version(page) : html(live(page, `/run/${encodeURIComponent(key)}/log/${encodeURIComponent(name)}/version`));
    } catch (e) {
      if (e instanceof Refusal || e instanceof URIError) return plain(404, e instanceof Refusal ? e.message : "not found");
      throw e;
    }
  }
  const m = /^\/run\/([^/]+)(\/version)?$/.exec(path);
  if (!m) return plain(404, "not found");
  let key: string;
  try {
    key = decodeURIComponent(m[1] as string);
  } catch {
    return plain(400, "bad run key");
  }
  try {
    // The key is only looked up in the index, never used as a path: /run/..%2F.. finds nothing.
    // A read-only serve draws no buttons at all; a paired browser sees the ones that apply now.
    const controls = state.pairing
      ? controlsFor(ctx, key, state.pairing.knows(req.cookie), state.running.has(key))
      : undefined;
    const page = runPage(ctx, key, state.lang, serverLinks, controls);
    return m[2] ? version(page) : html(live(page, `/run/${encodeURIComponent(key)}/version`));
  } catch (e) {
    if (e instanceof Refusal) return plain(404, e.message);
    throw e;
  }
}
