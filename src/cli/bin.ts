// The executable's entry point, apart from main.ts so that importing main runs nothing.
// exitCode, not process.exit(): output still on its way to a pipe gets written first.
import { main } from "./main.js";

process.exitCode = main(process.argv.slice(2));
