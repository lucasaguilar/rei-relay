# rei-relay workflows: which steps a run takes and who does them. Sourced by bin/relay.
#
# A workflow is a KEY=value file, read and never sourced, like the config files:
#   DESCRIPTION       one line for 'rei-relay workflows'
#   STEPS             the steps it runs, in order
#   AGENT_<STEP>      who does that step (rei, claude or a custom agent)
#   ALLOW_SELF_AUDIT  1 lets the auditor be the agent that implemented
#   BRANCH            required: the run audits an existing branch (rei-relay new --branch)
# Built-in workflows live in rei-relay's workflows/; yours in ~/.config/rei-relay/workflows/, and one of
# yours with a built-in's name replaces it. A project can't define workflows: they pick programs.

ALL_STEPS="intake worktree analyze plan implement verify scope audit fix"
WORKFLOW_KEYS="DESCRIPTION STEPS ALLOW_SELF_AUDIT BRANCH AGENT_INTAKE AGENT_ANALYZE AGENT_PLAN AGENT_IMPLEMENT AGENT_FIX AGENT_AUDIT"
USER_WORKFLOWS="$(dirname "$USER_CONFIG")/workflows"
DEFAULT_WORKFLOW=full

workflow_file() {
  local name="$1" dir
  [[ "$name" =~ ^[a-z0-9_-]+$ ]] || die "workflow names use a-z, 0-9, - and _: '$name'"
  for dir in "$USER_WORKFLOWS" "$RELAY_HOME/workflows"; do
    [[ -f "$dir/$name.conf" ]] && { echo "$dir/$name.conf"; return; }
  done
  die "unknown workflow '$name' (see: rei-relay workflows)"
}

wf_get() { sed -n "s/^$2=//p" "$1" | tail -1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }

has_word() { [[ " $1 " == *" $2 "* ]]; }

# Refuses a workflow that would skip what makes a run trustworthy: every run ends in verify and an
# audit, and code written by an agent is always held to a plan and its files.
check_workflow() {
  local file="$1" steps key s; steps="$(wf_get "$file" STEPS)"
  [[ -n "$steps" ]] || die "$file: no STEPS"
  for key in $(sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' "$file"); do
    has_word "$WORKFLOW_KEYS" "$key" || echo "rei-relay: $file: ignored $key" >&2
  done
  for s in $steps; do has_word "$ALL_STEPS" "$s" || die "$file: unknown step '$s'"; done
  for s in intake worktree verify audit; do has_word "$steps" "$s" || die "$file: a workflow needs $s"; done
  if has_word "$steps" implement; then
    for s in plan scope; do has_word "$steps" "$s" || die "$file: implement needs $s, to hold the code to a plan"; done
  fi
  if has_word "$steps" fix; then has_word "$steps" implement || die "$file: fix needs implement"; fi
  return 0
}

# Runs from before workflows had every step.
steps_of() { local s; s="$(meta "$1" STEPS)"; echo "${s:-$ALL_STEPS}"; }
in_workflow() { has_word "$(steps_of "$1")" "$2"; }

cmd_workflows() {
  local f name dir seen=" "
  for dir in "$USER_WORKFLOWS" "$RELAY_HOME/workflows"; do
    for f in "$dir"/*.conf; do
      [[ -f "$f" ]] || continue
      name="$(basename "$f" .conf)"
      has_word "$seen" "$name" && continue
      seen="$seen$name "
      printf '%-10s %s\n' "$name" "$(wf_get "$f" DESCRIPTION)"
      printf '%-10s steps: %s\n' "" "$(wf_get "$f" STEPS)"
    done
  done
}
