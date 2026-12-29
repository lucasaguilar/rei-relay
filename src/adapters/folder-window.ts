// The system's own folder window, opened by serve. A page can't do it: a browser never tells a page
// where a folder is, only what is in it, and rei-relay needs the path to run git there. serve only
// answers to 127.0.0.1, so the window opens on the screen of the person who pressed the button.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

/** Resolves to the folder picked, or "" when the window was cancelled. */
export type FolderWindow = (start: string) => Promise<string>;

const onPath = (program: string): boolean =>
  (process.env.PATH ?? "").split(delimiter).some((dir) => dir && existsSync(join(dir, program)));

// Strings go to the script as arguments, never inside its text: a folder named with a quote
// must not become code.
function command(start: string): [string, string[]] | undefined {
  if (process.platform === "darwin") {
    return ["osascript", [
      "-e", "on run argv",
      "-e", 'POSIX path of (choose folder with prompt "rei-relay: the folder to work in" default location (POSIX file (item 1 of argv)))',
      "-e", "end run", start,
    ]];
  }
  if (process.platform === "win32") {
    return ["powershell", ["-NoProfile", "-STA", "-Command",
      "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; " +
      "$d.SelectedPath = $args[0]; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }", start]];
  }
  // Linux and the rest: zenity, when there is a screen to show it on.
  if ((process.env.DISPLAY || process.env.WAYLAND_DISPLAY) && onPath("zenity")) {
    return ["zenity", ["--file-selection", "--directory", "--title=rei-relay: the folder to work in", `--filename=${start}/`]];
  }
  return undefined;
}

/** Undefined when this machine has no folder window serve can open: the page's browser stays. */
export function folderWindow(): FolderWindow | undefined {
  if (!command("")) return undefined;
  return (start) =>
    new Promise((resolve) => {
      const [program, args] = command(start) as [string, string[]];
      // No time limit: the person may take a while to find the folder. Cancelling exits non-zero.
      execFile(program, args, { encoding: "utf8" }, (error, stdout) => {
        const picked = error ? "" : stdout.trim();
        // osascript ends a folder with "/"; the rest of rei-relay names folders without one.
        resolve(picked.length > 1 ? picked.replace(/[\\/]+$/, "") : picked);
      });
    });
}
