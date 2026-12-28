# rei-relay notifications: tell the person when 'rei-relay run' waits for them, stops or is done,
# so they don't have to watch the terminal. Sourced by bin/rei-relay.
#
# RELAY_NOTIFY (user config or environment, never a project's: it names a command):
#   auto       the default: macOS Notification Center, or notify-send on Linux when installed
#   off        no notifications
#   <command>  yours, run with bash -c, for anything else: Windows (WSL, Git Bash), a phone
#              through ntfy, a chat. It gets RELAY_OUTCOME (waiting, done or stopped), RELAY_KEY,
#              RELAY_NOTIFY_TITLE and RELAY_NOTIFY_MESSAGE in its environment.

notify() {
  local outcome="$1" key="$2" message="$3" how="${RELAY_NOTIFY:-auto}"
  local title="rei-relay · $key"
  # A notification is a courtesy: whatever happens to it, the run's result and exit code stand.
  case "$how" in
    off) return 0 ;;
    auto)
      case "$(uname -s)" in
        # The text goes in as arguments, never into the script: a task's text could hold quotes
        # that would otherwise become AppleScript.
        Darwin) osascript -e 'on run argv' -e 'display notification (item 2 of argv) with title (item 1 of argv)' \
          -e 'end run' "$title" "$message" ;;
        Linux) command -v notify-send >/dev/null && notify-send "$title" "$message" ;;
      esac
      ;;
    *)
      RELAY_OUTCOME="$outcome" RELAY_KEY="$key" RELAY_NOTIFY_TITLE="$title" RELAY_NOTIFY_MESSAGE="$message" \
        bash -c "$how"
      ;;
  esac >/dev/null 2>&1 || true
}
