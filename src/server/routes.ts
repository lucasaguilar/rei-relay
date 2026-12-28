// What rei-relay serve answers, as a function from a request to a response, apart from the
// HTTP glue so it can be read (and tested) on its own. Read-only: GET and HEAD, nothing else.

import { createHash } from "node:crypto";
import { Refusal, type Context } from "../app/context.js";
import { indexPage, runPage } from "../app/report.js";

export interface Request {
  readonly method: string;
  readonly url: string;
  readonly host: string | undefined;
}

export interface Response {
  readonly status: number;
  readonly type: string;
  readonly body: string;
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

// Every open page asks for its version every two seconds and reloads when it changed. Polling,
// not a socket: it survives the server restarting, and a run's files change a few times a minute.
const LIVE_JS = `(() => {
  const me = document.currentScript, version = me.dataset.version, src = me.dataset.src;
  setInterval(async () => {
    try {
      const r = await fetch(src, { cache: "no-store" });
      if (r.ok && (await r.text()) !== version) location.reload();
    } catch { /* the server is restarting: ask again next time */ }
  }, 2000);
})();
`;

const html = (body: string): Response => ({ status: 200, type: "text/html; charset=utf-8", body });
const plain = (status: number, body: string): Response => ({ status, type: "text/plain; charset=utf-8", body: `${body}\n` });
const versionOf = (page: string): string => createHash("sha1").update(page).digest("hex");
// Bare, with no newline: the page compares it to its data-version as it is.
const version = (page: string): Response => ({ status: 200, type: "text/plain; charset=utf-8", body: versionOf(page) });

function live(page: string, versionUrl: string): string {
  const tag = `<script src="/live.js" data-version="${versionOf(page)}" data-src="${versionUrl}" defer></script>`;
  return page.replace("</body>", `${tag}</body>`);
}

/** The hosts a browser on this machine sends: anything else is another site reaching in. */
export const localHosts = (port: number): string[] => [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];

export function route(ctx: Context, req: Request, lang: string, port: number): Response {
  // DNS rebinding: a web page can point its own name at 127.0.0.1, but not change the Host it sends.
  if (!req.host || !localHosts(port).includes(req.host)) return plain(403, "rei-relay serve answers only to this machine");
  if (req.method !== "GET" && req.method !== "HEAD") return plain(405, "rei-relay serve is read-only");

  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/live.js") return { status: 200, type: "text/javascript; charset=utf-8", body: LIVE_JS };
  if (path === "/" || path === "/version") {
    const page = indexPage(ctx, lang);
    return path === "/" ? html(live(page, "/version")) : version(page);
  }
  const m = /^\/run\/([^/]+)(\/version)?$/.exec(path);
  if (m) {
    let key: string;
    try {
      key = decodeURIComponent(m[1] as string);
    } catch {
      return plain(400, "bad run key");
    }
    try {
      // The key is only looked up in the index, never used as a path: /run/..%2F.. finds nothing.
      const page = runPage(ctx, key, lang);
      return m[2] ? version(page) : html(live(page, `/run/${encodeURIComponent(key)}/version`));
    } catch (e) {
      if (e instanceof Refusal) return plain(404, e.message);
      throw e;
    }
  }
  return plain(404, "not found");
}
