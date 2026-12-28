# rei-relay run: the steps of a run, one after another, until a gate, a failure or the end.
# Sourced by bin/relay.
#
# The next step is a function of the run's files, never an agent's choice: the same state always
# gives the same next step. That is why an agent driving rei-relay adds nothing here.
#
# Exit codes, for whoever calls it: 0 the run is done, 2 it waits for you, 1 a step failed.

# True when <step> ran (pass or fail) after every run of the <since> steps.
ran_since() {
  local run="$1" step="$2"; shift 2
  [[ -f "$run/steps.tsv" ]] || return 1
  awk -F'\t' -v s="$step" -v since=" $* " '
    $2 == s { p = NR }
    index(since, " " $2 " ") { c = NR }
    END { exit !(p > c) }
  ' "$run/steps.tsv"
}

plan_approved() {
  local run="$1"
  [[ -f "$run/approved/plan" && ! "$run/TASK.md" -nt "$run/approved/plan" && ! "$run/PLAN.md" -nt "$run/approved/plan" ]]
}

# Prints "step <name>", "wait <what you must do>", "stop <why>" or "done <what is left>".
next_step() {
  local run="$1" key; key="$(meta "$run" KEY)"
  [[ "$(last_result "$run" intake)" == pass ]] || { echo "step intake"; return; }
  task_ready "$run" || { echo "wait review TASK.md, then: rei-relay approve $key task"; return; }
  [[ -n "$(meta "$run" WORKTREE)" ]] || { echo "step worktree"; return; }

  if in_workflow "$run" analyze; then
    case "$(last_result "$run" analyze)" in
      pass) [[ "$run/TASK.md" -nt "$run/ANALYSIS.md" ]] && { echo "step analyze"; return; } ;;
      # Blocked until you answer: an edited TASK.md is the answer.
      blocked) [[ "$run/TASK.md" -nt "$run/ANALYSIS.md" ]] && { echo "step analyze"; return; }
        echo "wait answer the questions in ANALYSIS.md in TASK.md, then: rei-relay run $key"; return ;;
      *) echo "step analyze"; return ;;
    esac
  fi

  if in_workflow "$run" plan; then
    if ! passed_since "$run" plan analyze || [[ "$run/TASK.md" -nt "$run/PLAN.md" ]]; then
      echo "step plan"; return
    fi
    plan_approved "$run" || { echo "wait review PLAN.md, then: rei-relay approve $key plan"; return; }
  fi
  if in_workflow "$run" implement; then
    passed_since "$run" implement approve-plan || { echo "step implement"; return; }
  fi
  passed_since "$run" verify implement fix || { echo "step verify"; return; }
  if in_workflow "$run" scope; then
    passed_since "$run" scope implement fix || { echo "step scope"; return; }
  fi

  if passed_since "$run" audit implement fix verify scope; then
    if in_workflow "$run" implement; then echo "done the audit passed after the last code change: review the diff and commit"
    else echo "done the audit passed: the branch is ready for your review"; fi
    return
  fi
  ran_since "$run" audit implement fix verify scope || { echo "step audit"; return; }
  # The audit judged this code and failed. One fix round, then a person decides.
  if grep -q '^VERDICT: changes' "$run/AUDIT.md" 2>/dev/null; then
    if in_workflow "$run" fix && [[ -z "$(last_result "$run" fix)" ]]; then echo "step fix"; return; fi
    echo "stop the audit asked for changes: review AUDIT.md yourself"; return
  fi
  echo "stop the audit did not finish: see logs/audit.err, then: rei-relay run $key"
}

cmd_run() {
  local key="${1:-}"; [[ -n "$key" ]] || die "run: usage: rei-relay run <KEY>"
  local run; run="$(find_run "$key")"
  local next step="" last="" n=0
  while :; do
    next="$(next_step "$run")"
    case "$next" in
      "wait "*) echo "rei-relay: waiting for you: ${next#wait }"; return 2 ;;
      "done "*) echo "rei-relay: done: ${next#done }"; return 0 ;;
      "stop "*) echo "rei-relay: stopped: ${next#stop }"; return 1 ;;
    esac
    step="${next#step }"
    # A step that didn't pass comes back as the next step. Running it again would give the same
    # answer from the same files, so stop and say so; 'rei-relay run' again is the retry.
    if [[ "$step" == "$last" ]]; then
      echo "rei-relay: stopped: $step did not pass, see $run/steps.tsv and logs/$step.err; then: rei-relay run $key"
      return 1
    fi
    n=$((n + 1)); [[ $n -le 30 ]] || die "run: over 30 steps in one run, which no workflow needs"
    last="$step"
    # In a subshell: a step refuses with die, which must end the step, not the whole run.
    ( cmd_step "$key" "$step" ) || true
  done
}
