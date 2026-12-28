// rei-relay serve: the report as a local page that follows the runs while they move. The HTTP
// glue only: what each request gets is in routes.ts, and the pages are app/report.ts's.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Context } from "../app/context.js";
import { route, SECURITY_HEADERS } from "./routes.js";

export interface ServeOptions {
  readonly port: number;
  readonly lang: string;
}

/** Listens on 127.0.0.1 only: the runs hold your code and your tickets, not the network's. */
export function serve(ctx: Context, options: ServeOptions): Server {
  let port = options.port;
  const server = createServer((req, res) => {
    let answer;
    try {
      answer = route(ctx, { method: req.method ?? "", url: req.url ?? "/", host: req.headers.host }, options.lang, port);
    } catch (e) {
      // One broken run must not take the server down for the others.
      answer = { status: 500, type: "text/plain; charset=utf-8", body: `rei-relay: ${(e as Error).message}\n` };
    }
    res.writeHead(answer.status, { ...SECURITY_HEADERS, "Content-Type": answer.type });
    res.end(req.method === "HEAD" ? undefined : answer.body);
  });
  server.on("error", (e: NodeJS.ErrnoException) => {
    ctx.output.err(
      e.code === "EADDRINUSE" ? `rei-relay: port ${options.port} is in use: pick another with --port` : `rei-relay: ${e.message}`,
    );
    process.exitCode = 1;
  });
  server.listen(options.port, "127.0.0.1", () => {
    port = (server.address() as AddressInfo).port; // --port 0 picks a free one
    ctx.output.out(`rei-relay: serving http://127.0.0.1:${port}/ (read-only; Ctrl-C to stop)`);
  });
  return server;
}
