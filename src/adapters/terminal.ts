// The person: desktop notifications, and the terminal where only a person can approve.

import { closeSync, openSync, readSync, writeSync } from "node:fs";
import { spawnSync } from "node:child_process";
import type { Approver, Notifier, Outcome } from "../ports/index.js";

/**
 * RELAY_NOTIFY: auto (macOS Notification Center, notify-send on Linux), off, or a command of yours,
 * run with bash -c, for anything else. A notification is a courtesy: whatever happens to it, the
 * run's result and exit code stand.
 */
export class DesktopNotifier implements Notifier {
  constructor(private readonly how: string) {}

  notify(outcome: Outcome, key: string, message: string): void {
    const title = `rei-relay · ${key}`;
    const quiet = { stdio: "ignore" as const };
    try {
      if (this.how === "off") return;
      if (this.how === "auto") {
        if (process.platform === "darwin") {
          // The text goes in as arguments, never into the script: a task's text could hold quotes
          // that would otherwise become AppleScript.
          spawnSync("osascript", ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)",
            "-e", "end run", title, message], quiet);
        } else if (process.platform === "linux") {
          spawnSync("notify-send", [title, message], quiet);
        }
        return;
      }
      spawnSync("bash", ["-c", this.how], {
        ...quiet,
        env: { ...process.env, RELAY_OUTCOME: outcome, RELAY_KEY: key, RELAY_NOTIFY_TITLE: title, RELAY_NOTIFY_MESSAGE: message },
      });
    } catch {
      // Same as a notifier that exits non-zero: ignored.
    }
  }
}

/**
 * Approving is a person's decision. Agents run commands with no terminal at all, so asking for the
 * key at one stops an agent that drives rei-relay from approving its own work by habit or by
 * mistake. It is not a lock: an agent set on it could write the approval file itself.
 */
export const ttyApprover: Approver = {
  hasTerminal() {
    if (!process.stdin.isTTY) return false;
    try {
      closeSync(openSync("/dev/tty", "r"));
      return true;
    } catch {
      return false;
    }
  },

  tell(message) {
    const out = openSync("/dev/tty", "w");
    writeSync(out, message);
    closeSync(out);
  },

  ask(prompt) {
    const out = openSync("/dev/tty", "w");
    writeSync(out, prompt);
    closeSync(out);
    // One line, read byte by byte: reading ahead would swallow what the person types next.
    const fd = openSync("/dev/tty", "r");
    const byte = Buffer.alloc(1);
    let line = "";
    try {
      while (readSync(fd, byte, 0, 1, null) === 1) {
        const ch = byte.toString("utf8");
        if (ch === "\n") break;
        line += ch;
      }
    } finally {
      closeSync(fd);
    }
    return line.replace(/\r$/, "");
  },
};
