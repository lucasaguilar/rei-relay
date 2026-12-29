// rei-relay serve: the report as a local page that follows the runs while they move, and, for a
// paired browser, the buttons. The HTTP glue only: what each request gets is in routes.ts.

import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Context } from "../app/context.js";
import type { ServerState } from "./actions.js";
import { folderWindow } from "../adapters/folder-window.js";
import { Pairing } from "./pairing.js";
import { route, SECURITY_HEADERS, type Response } from "./routes.js";

export interface ServeOptions {
  readonly port: number;
  readonly lang: string;
}

/** The biggest a page sends is a document it edits or a pasted ticket: past this it isn't ours. */
const MAX_BODY = 1024 * 1024;

function readBody(req: IncomingMessage, done: (body: string | undefined) => void): void {
  if (req.method !== "POST") return done("");
  let body = "";
  req.setEncoding("utf8");
  req.on("data", (chunk: string) => {
    body += chunk;
    if (body.length > MAX_BODY) {
      req.destroy();
      done(undefined);
    }
  });
  req.on("end", () => done(body));
}

/** Listens on 127.0.0.1 only: the runs hold your code and your tickets, not the network's. */
export function serve(ctx: Context, options: ServeOptions): Server {
  // Buttons only for a person at this terminal: the code goes to the terminal itself, never to
  // stdout, so a process that started serve and reads its output doesn't get it.
  const pairing = ctx.approver.hasTerminal() ? new Pairing() : undefined;
  const state: { -readonly [K in keyof ServerState]: ServerState[K] } = {
    port: options.port, lang: options.lang, pairing, running: new Set(), folderWindow: folderWindow(), choosing: false,
  };
  const server = createServer((req, res) => {
    readBody(req, async (body) => {
      let answer: Response;
      if (body === undefined) answer = { status: 413, type: "text/plain; charset=utf-8", body: "too big\n" };
      else {
        try {
          // Awaited: the folder window answers when the person has picked, and the server goes on
          // serving the other requests meanwhile.
          answer = await route(ctx, {
            method: req.method ?? "", url: req.url ?? "/", host: req.headers.host, origin: req.headers.origin,
            cookie: req.headers.cookie, contentType: req.headers["content-type"], body,
          }, state);
        } catch (e) {
          // One broken run must not take the server down for the others.
          answer = { status: 500, type: "text/plain; charset=utf-8", body: `rei-relay: ${(e as Error).message}\n` };
        }
      }
      if (res.headersSent || res.destroyed) return;
      res.writeHead(answer.status, { ...SECURITY_HEADERS, ...answer.headers, "Content-Type": answer.type });
      res.end(req.method === "HEAD" ? undefined : answer.body);
    });
  });
  server.on("error", (e: NodeJS.ErrnoException) => {
    ctx.output.err(
      e.code === "EADDRINUSE" ? `rei-relay: port ${options.port} is in use: pick another with --port` : `rei-relay: ${e.message}`,
    );
    process.exitCode = 1;
  });
  server.listen(options.port, "127.0.0.1", () => {
    state.port = (server.address() as AddressInfo).port; // --port 0 picks a free one
    ctx.output.out(`rei-relay: serving http://127.0.0.1:${state.port}/ (Ctrl-C to stop)`);
    if (pairing) {
      ctx.output.out("rei-relay: buttons: pair your browser with the code shown at this terminal");
      ctx.approver.tell(`rei-relay: pairing code: ${pairing.code}\n`);
    } else {
      ctx.output.out("rei-relay: read-only: not started at a terminal, so no buttons");
    }
  });
  return server;
}
