# rei-relay configuration and run index. Sourced by bin/relay.
#
# Each setting has one owner, so there is never a question of which file wins:
#   user    ~/.config/rei-relay/config   where runs and worktrees live, which agent does each step and
#                                    the commands of custom agents, the report's language
#   project <repo>/.rei-relay/config     the team's rules: the verify command, the diff limit
# An environment variable beats both, and a command-line flag beats the environment.

# RELAY_AGENT_CMD_* is a pattern: one key per custom agent and mode.
USER_KEYS="RELAY_RUNS_DIR RELAY_WORKTREES_DIR RELAY_REI RELAY_CLAUDE RELAY_LANG RELAY_ALLOW_SELF_AUDIT RELAY_NOTIFY
RELAY_AGENT_INTAKE RELAY_AGENT_ANALYZE RELAY_AGENT_PLAN RELAY_AGENT_IMPLEMENT RELAY_AGENT_FIX RELAY_AGENT_AUDIT
RELAY_AGENT_CMD_*"
PROJECT_KEYS="RELAY_VERIFY RELAY_DIFF_MAX_CHARS"

USER_CONFIG="${RELAY_CONFIG:-${XDG_CONFIG_HOME:-$HOME/.config}/rei-relay/config}"
STATE_DIR="${RELAY_STATE_DIR:-$HOME/.rei-relay}"
INDEX="$STATE_DIR/index.tsv"

# Reads KEY=value lines and sets the keys in <allowed> that the environment has not set.
# The file is parsed, never sourced: a project file arrives with a clone, and sourcing it would
# run whatever its author wrote. That is also why a project file cannot name the agent binaries.
load_config_file() {
  local file="$1" allowed line key value pattern ok
  [[ -f "$file" ]] || return 0
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
    if [[ ! "$line" =~ ^([A-Z_][A-Z0-9_]*)=(.*)$ ]]; then
      echo "rei-relay: $file: ignored a line that is not KEY=value" >&2; continue
    fi
    key="${BASH_REMATCH[1]}" value="${BASH_REMATCH[2]}"
    # Exact names, or a NAME_* pattern. set -f: a pattern must not expand against files here.
    ok=0; set -f
    for pattern in $2; do [[ "$key" == $pattern ]] && { ok=1; break; }; done
    set +f
    if [[ $ok -eq 0 ]]; then
      echo "rei-relay: $file: ignored $key (this file may set only: $(printf '%s' "$2" | tr '\n' ' '))" >&2; continue
    fi
    [[ -n "${!key+set}" ]] && continue
    # One pair of surrounding quotes is decoration, as in a .env file.
    [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]] && value="${BASH_REMATCH[1]}"
    printf -v "$key" '%s' "$value"
  done <"$file"
}

# Expands ~ and the placeholders {repo} (folder name), {root} (path) and {parent} (its parent).
expand_path() {
  local template="$1" repo="$2"
  template="${template/#\~/$HOME}"
  template="${template//\{repo\}/$(basename "$repo")}"
  template="${template//\{root\}/$repo}"
  echo "${template//\{parent\}/$(dirname "$repo")}"
}

index_add() {
  mkdir -p "$STATE_DIR"
  printf '%s\t%s\n' "$1" "$2" >>"$INDEX"
}

# The run directory for <key>, or nothing. The last entry wins, and one whose folder was
# deleted by hand is skipped rather than trusted.
index_lookup() {
  [[ -f "$INDEX" ]] || return 0
  local key dir found=""
  while IFS=$'\t' read -r key dir; do
    [[ "$key" == "$1" && -f "$dir/meta" ]] && found="$dir"
  done <"$INDEX"
  echo "$found"
}

# Every run in the index whose folder still exists, one "<key>\t<dir>" line each, in order.
index_list() {
  [[ -f "$INDEX" ]] || return 0
  local key dir
  while IFS=$'\t' read -r key dir; do
    [[ -f "$dir/meta" && "$(index_lookup "$key")" == "$dir" ]] && printf '%s\t%s\n' "$key" "$dir"
  done <"$INDEX"
}
