# rei-relay agents: who does each step, and how each agent is called. Sourced by bin/relay.
#
# A step needs one of two things from an agent: an answer (read mode: intake, analyze, plan,
# audit) or edits to the worktree (edit mode: implement, fix). Each agent is an adapter that knows
# how to run in both modes. Built in: rei and claude. Any other name is a custom agent: a command
# you define, which gets the prompt on stdin and answers on stdout.

AGENT_STEPS="intake analyze plan implement fix audit"

upper() { echo "$1" | tr 'a-z-' 'A-Z_'; }

default_agent() {
  case "$1" in plan | implement | fix) echo claude ;; *) echo rei ;; esac
}

mode_of() {
  case "$1" in implement | fix) echo edit ;; *) echo read ;; esac
}

# The command a custom agent runs in <mode>: RELAY_AGENT_CMD_<NAME>_READ or _EDIT.
custom_cmd() {
  local var; var="RELAY_AGENT_CMD_$(upper "$1")_$(upper "$2")"
  echo "${!var:-}"
}

# Fails, with the reason, when <agent> can't do <step>.
check_agent() {
  local step="$1" agent="$2" mode; mode="$(mode_of "$1")"
  case "$agent" in
    rei | claude) return 0 ;;
    *[!a-z0-9_-]* | "") die "agent '$agent' for $step: names use a-z, 0-9, - and _" ;;
  esac
  [[ -n "$(custom_cmd "$agent" "$mode")" ]] \
    || die "agent '$agent' for $step needs a command: set RELAY_AGENT_CMD_$(upper "$agent")_$(upper "$mode") in your config"
}

# Called before the config files load: once they do, a value from the environment and one from
# your config look the same, and the two rank on either side of the workflow.
snapshot_env_agents() {
  local step var
  for step in $AGENT_STEPS; do
    var="RELAY_AGENT_$(upper "$step")"
    printf -v "ENV_AGENT_$(upper "$step")" '%s' "${!var:-}"
  done
}

# Fixes the run's agents when it starts, so a run never changes hands halfway through. Who wins:
# the environment (this one command), then the workflow (this kind of run), then your config (your
# usual choice), then the default. Only the workflow's steps are checked: review never implements.
record_agents() {
  local wf="$1" steps="$2" step agent var env
  for step in $AGENT_STEPS; do
    env="ENV_AGENT_$(upper "$step")"; var="RELAY_AGENT_$(upper "$step")"
    agent="${!env:-}"
    [[ -n "$agent" ]] || agent="$(wf_get "$wf" "AGENT_$(upper "$step")")"
    [[ -n "$agent" ]] || agent="${!var:-$(default_agent "$step")}"
    has_word "$steps" "$step" && check_agent "$step" "$agent"
    echo "AGENT_$(upper "$step")=$agent"
  done
}

# Runs from before agents were recorded fall back to the old fixed assignment.
agent_of() {
  local a; a="$(meta "$1" "AGENT_$(upper "$2")")"
  echo "${a:-$(default_agent "$2")}"
}

# Runs <step>'s agent in <workspace> with the prompt in <prompt-file>; its answer goes to <out>.
# Returns the agent's exit code.
run_step_agent() {
  local run="$1" step="$2" out="$3" ws="$4" prompt="$5" agent mode cmd
  agent="$(agent_of "$run" "$step")"; mode="$(mode_of "$step")"
  case "$agent" in
    rei)
      local sub=(ask)
      [[ "$mode" == edit ]] && sub=(agent)
      # The audit runs under REI's diff-auditor role: a posture for judging a diff, read-only.
      [[ "$step" == audit ]] && sub=(plan --role diff-auditor)
      # --workspace makes REI read that folder's config and work on its files.
      (cd "$ws" && run_agent "$run" "$step" "$out" "$REI" "${sub[@]}" --workspace "$ws" --no-input "$(cat "$prompt")")
      ;;
    claude)
      if [[ "$mode" == read ]]; then
        (cd "$ws" && run_agent "$run" "$step" "$out" "$CLAUDE" -p --permission-mode dontAsk \
          --allowedTools "${PLAN_TOOLS[@]}" <"$prompt")
      else
        (cd "$ws" && run_agent "$run" "$step" "$out" "$CLAUDE" -p --permission-mode acceptEdits \
          --allowedTools "${IMPLEMENT_TOOLS[@]}" --disallowedTools "${DENIED_TOOLS[@]}" <"$prompt")
      fi
      ;;
    *)
      cmd="$(custom_cmd "$agent" "$mode")"
      [[ -n "$cmd" ]] || die "agent '$agent' has no $mode command (RELAY_AGENT_CMD_$(upper "$agent")_$(upper "$mode"))"
      # A custom agent is trusted like any program you run: it can do whatever its command does.
      # rei-relay still checks its work the same way: verify, scope and an audit by another agent.
      (cd "$ws" && run_agent "$run" "$step" "$out" env RELAY_MODE="$mode" RELAY_STEP="$step" \
        RELAY_WORKSPACE="$ws" RELAY_PROMPT_FILE="$prompt" bash -c "$cmd" <"$prompt")
      ;;
  esac
}

# An agent never audits its own work: the point of the audit is a second opinion.
check_independent_audit() {
  local run="$1" auditor; auditor="$(agent_of "$run" audit)"
  [[ "${RELAY_ALLOW_SELF_AUDIT:-}" == 1 || "$(meta "$run" SELF_AUDIT)" == allowed ]] && return 0
  local step
  for step in implement fix; do
    in_workflow "$run" "$step" || continue
    [[ "$(agent_of "$run" "$step")" != "$auditor" ]] \
      || die "$auditor did $step and would audit it too: pick another auditor (RELAY_AGENT_AUDIT), or set RELAY_ALLOW_SELF_AUDIT=1"
  done
}
