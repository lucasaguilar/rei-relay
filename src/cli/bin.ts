// The executable's entry point, apart from main.ts so that importing main runs nothing.
// exitCode, not process.exit(): output still on its way to a pipe gets written first.
import { main } from "./main.js";

// A reader that stopped early (`rei-relay status | head`) closed the pipe. Nobody is left to read
// the rest, so end quietly, as any command-line tool does, instead of crashing on the write.
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (e: NodeJS.ErrnoException) => {
    if (e.code === "EPIPE") process.exit(0);
    throw e;
  });
}

process.exitCode = main(process.argv.slice(2));
