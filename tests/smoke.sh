#!/usr/bin/env bash
# End-to-end checks of rei-relay's gates with fake agents: no model, no network, a scratch repo.
# Run: tests/smoke.sh   (exit 0 = all pass)
set -euo pipefail

RELAY="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/bin/rei-relay"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/pickbin" "$T/state" "$T/home"
# A fake HOME: the tests must never read or write the real user's rei-relay config, index or runs.
export HOME="$T/home"

# Fake REI: a ready task, a ready analysis, and an audit that asks for changes until state/audit-pass exists.
cat >"$T/bin/rei" <<EOF
#!/usr/bin/env bash
prompt="\${@: -1}"
echo "\$1" >>"$T/state/rei-subcommands"
[[ "\$prompt" == "Turn the source"* ]] && pwd -P >"$T/state/intake-cwd"
case "\$prompt" in
  "Implement the approved plan"*) date +%s%N >>a.txt; echo "rei implemented" ;;
  "Turn the source"*NOCONFIG*) echo "rei: no configuration found for \$(pwd). Run \\\`rei --config\\\` in a terminal to set it up." >&2; exit 1 ;;
  "Turn the source"*CANTREACH*) printf '\\033[33m⚠️  cannot reach lmstudio server\\033[0m\\n' >&2; exit 1 ;;
  "Turn the source"*DRAFTME*) printf '# K: t\n\nSTATUS: draft\n\n## Acceptance criteria\n- [ ] AC1: a.txt exists\n' ;;
  "Turn the source"*) printf '# K: t\n\nSTATUS: ready\n\n## Acceptance criteria\n- [ ] AC1: a.txt exists\n' ;;
  "You are analyzing"*) printf 'ok\nSTATUS: ready\n' ;;
  "Write an implementation plan"*) printf '## Files\n- \`a.txt\`\n' ;;
  "Audit this"*) [[ -f "$T/state/audit-pass" ]] && echo 'VERDICT: pass' || echo 'VERDICT: changes' ;;
esac
EOF
# Fake Claude: a plan that lists a.txt; implement and fix write it.
cat >"$T/bin/claude" <<'EOF'
#!/usr/bin/env bash
cat >/dev/null
if [[ " $* " == *" dontAsk "* ]]; then printf '## Files\n- `a.txt`\n'; else date +%s%N >>a.txt; echo done; fi
EOF
cat >"$T/bin/mock-agent" <<EOF
#!/usr/bin/env bash
cat >"$T/state/mock-prompt"
echo "mode=\$RELAY_MODE step=\$RELAY_STEP"
[[ "\$RELAY_MODE" == edit ]] && date +%s%N >>a.txt
true
EOF
chmod +x "$T/bin/"*

git -C "$T" init -q repo
git -C "$T/repo" -c user.email=t@t -c user.name=t commit -q --allow-empty -m init

export RELAY_REI="$T/bin/rei" RELAY_CLAUDE="$T/bin/claude"
export RELAY_RUNS_DIR="$T/runs" RELAY_WORKTREES_DIR="$T/worktrees"
# No real desktop notifications from the tests; the notification tests turn them on one by one.
export RELAY_NOTIFY=off

# A person at a terminal: script(1) gives rei-relay a pseudo-terminal, and the answer is typed once
# rei-relay is waiting for it. Agents have no terminal, which is what approve checks.
approve() {
  local key="$1" gate="$2" answer="${3:-$1}"
  # rei-relay may answer before the typing ends (a refusal does): the typist must not die of SIGPIPE.
  # The checks look at what approve left behind, not at this status.
  (trap '' PIPE; sleep 0.3; printf '%s\n' "$answer" 2>/dev/null; sleep 0.3) \
    | script -q /dev/null "$RELAY" approve "$key" "$gate" | tr -d '\r' || true
}

failures=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; failures=$((failures + 1)); }
# A refusal is a gate saying no: the step exits non-zero AND leaves no line in steps.tsv.
# A step that ran and failed (an audit asking for changes) is not a refusal.
lines() { wc -l <"$T/runs/$1/steps.tsv" | tr -d ' '; }
expect_refused() {
  local name="$1" key="$2" before; shift
  before="$(lines "$key")"
  if "$RELAY" step "$@" >"$T/out" 2>&1; then bad "$name (it passed)"
  elif [[ "$(lines "$key")" != "$before" ]]; then bad "$name (it ran: $(tail -1 "$T/out"))"
  else ok "$name"; fi
}
expect_ran() {
  local name="$1" key="$2" before; shift
  before="$(lines "$key")"
  "$RELAY" step "$@" >"$T/out" 2>&1 || true
  if [[ "$(lines "$key")" != "$before" ]]; then ok "$name"; else bad "$name ($(tail -1 "$T/out"))"; fi
}
expect_pass() {
  local name="$1"; shift
  if "$RELAY" step "$@" >"$T/out" 2>&1; then ok "$name"; else bad "$name ($(tail -1 "$T/out"))"; fi
}

# A run up to the first audit, which asks for changes.
start_run() {
  local key="$1"
  "$RELAY" new "$key" --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" >/dev/null
  for s in intake worktree analyze plan; do "$RELAY" step "$key" "$s" >/dev/null; done
  approve "$key" plan >/dev/null
  for s in implement verify scope; do "$RELAY" step "$key" "$s" >/dev/null; done
  "$RELAY" step "$key" audit >/dev/null 2>&1 || true
}

echo "# a happy path still works"
start_run HAPPY
touch "$T/state/audit-pass"
expect_pass "audit passes after implement, verify, scope" HAPPY audit
rm "$T/state/audit-pass"

check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
P="$T/runs/HAPPY/logs/audit.prompt"
check "the auditor gets verify's result" '[[ -f $P ]] && grep -q "test -f a.txt" "$P" && grep -q "exit 0" "$P"'
check "the auditor gets the implementer's report, marked unverified" \
  'grep -q "^done$" "$P" && grep -qi "not verified" "$P"'
# Any auditor, not only REI (whose own role asks for it): the verdict line is what audit reads.
check "the auditor is told how to mark each criterion, as the page reads it" 'grep -qx "    AC1: yes, .*" "$P"'
check "the auditor is told the exact verdict line audit reads" \
  'grep -qx "    VERDICT: pass" "$P" && grep -qx "    VERDICT: changes" "$P"'

echo "# after fix, audit needs a new verify and scope"
start_run FIX
"$RELAY" step FIX fix >/dev/null
expect_refused "audit right after fix is refused" FIX audit
"$RELAY" step FIX verify >/dev/null
expect_refused "audit after fix + verify only is refused" FIX audit
"$RELAY" step FIX scope >/dev/null
expect_ran "audit after fix + verify + scope runs" FIX audit

echo "# implement run again invalidates the checks"
start_run REIMPL
"$RELAY" step REIMPL implement >/dev/null
expect_refused "audit after a second implement is refused" REIMPL audit

echo "# editing TASK.md after approving the plan voids the approval"
"$RELAY" new STALE --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" >/dev/null
for s in intake worktree analyze plan; do "$RELAY" step STALE "$s" >/dev/null; done
approve STALE plan >/dev/null
sleep 1
echo "- [ ] AC2: also b.txt" >>"$T/runs/STALE/TASK.md"
# Refused, and the edit made by hand is recorded first: the only new line in the history.
before="$(lines STALE)"
check "implement after TASK.md changed is refused, with the edit by hand recorded" \
  '! "$RELAY" step STALE implement >"$T/out" 2>&1 && grep -q "TASK.md changed after the plan was approved" "$T/out" && [[ "$(lines STALE)" == "$((before + 1))" ]] && tail -1 "$T/runs/STALE/steps.tsv" | grep -q "^[^	]*	edit-task	pass	0	by hand, outside rei-relay$"'

echo "# export copies the record into the worktree, without private files"
WT_HAPPY="$T/worktrees/HAPPY"
echo "see $HOME/private/notes" >>"$T/runs/HAPPY/NOTES.md"
"$RELAY" export HAPPY >"$T/out" 2>&1 || true
E="$WT_HAPPY/.rei-relay/runs/HAPPY"
check "export writes TASK, PLAN, AUDIT, steps.tsv, NOTES" \
  '[[ -f $E/TASK.md && -f $E/PLAN.md && -f $E/AUDIT.md && -f $E/steps.tsv && -f $E/NOTES.md ]]'
check "export leaves out meta and logs" '[[ ! -e $E/meta && ! -e $E/logs ]]'
check "export replaces the home directory with ~" \
  '! grep -rqF "$HOME" "$E" && grep -qF "~/private/notes" "$E/NOTES.md"'
expect_pass "scope ignores the exported record" HAPPY scope
mkdir -p "$WT_HAPPY/.rei-relay" && echo "RELAY_VERIFY=true" >"$WT_HAPPY/.rei-relay/config"
expect_ran "scope still sees a change to .rei-relay/config" HAPPY scope
check "... and fails on it" '[[ "$(tail -1 "$T/runs/HAPPY/steps.tsv" | cut -f3)" == fail ]]'
rm "$WT_HAPPY/.rei-relay/config"

echo "# each agent sets up its own worktree: rei-relay knows none of them"
# No .gitignore here: what keeps .rei/ out of a change is only what the run's agents declared.
git -C "$T" init -q agentrepo
git -C "$T/agentrepo" -c user.email=t@t -c user.name=t commit -q --allow-empty -m init
mkdir -p "$T/agentrepo/.rei" && printf 'REI_WORKSPACE_PATH=/the/main/checkout\nMODEL=x\n' >"$T/agentrepo/.rei/.env"
"$RELAY" new USESREI --repo "$T/agentrepo" --text "add a.txt" --verify "test -f a.txt" >/dev/null
"$RELAY" step USESREI intake >/dev/null; "$RELAY" step USESREI worktree >/dev/null
W="$(sed -n 's/^WORKTREE=//p' "$T/runs/USESREI/meta")"
check "a run that uses REI gives its worktree REI's config, minus the main checkout's path" \
  'grep -qx "MODEL=x" "$W/.rei/.env" && ! grep -q REI_WORKSPACE_PATH "$W/.rei/.env"'
check "... and records REI's folder as not part of the change" 'grep -qx "IGNORE=.rei/" "$T/runs/USESREI/meta"'
echo x >"$W/a.txt" && printf '## Files\n- `a.txt`\n' >"$T/runs/USESREI/PLAN.md"
"$RELAY" step USESREI scope >/dev/null 2>&1 || true
check "... so scope leaves REI's files out" 'tail -1 "$T/runs/USESREI/steps.tsv" | grep -q "pass.*1 files, all in the plan"'
(
  export RELAY_AGENT_CMD_TASKER_READ="printf '# K: t\n\nSTATUS: ready\n\n## Acceptance criteria\n- [ ] AC1: a.txt exists\n'"
  export RELAY_AGENT_INTAKE=tasker RELAY_AGENT_ANALYZE=tasker RELAY_AGENT_AUDIT=tasker
  "$RELAY" new NOREI --repo "$T/agentrepo" --text "add a.txt" --verify "test -f a.txt" >/dev/null
  "$RELAY" step NOREI intake >/dev/null; "$RELAY" step NOREI worktree >/dev/null
)
W="$(sed -n 's/^WORKTREE=//p' "$T/runs/NOREI/meta")"
check "a run that doesn't use REI gets none of it" '[[ -d $W && ! -e $W/.rei ]] && ! grep -q "^IGNORE=.*\.rei/" "$T/runs/NOREI/meta"'
mkdir -p "$W/.rei" && echo "{}" >"$W/.rei/state.json" && echo x >"$W/a.txt"
printf '## Files\n- `a.txt`\n' >"$T/runs/NOREI/PLAN.md"
"$RELAY" step NOREI scope >/dev/null 2>&1 || true
check "... so a .rei/ file there is part of the change, like any other" 'tail -1 "$T/runs/NOREI/steps.tsv" | grep -q "outside the plan: .rei/state.json"'

echo "# a file outside the plan: accepted with a reason, or reverted to the base, by a person"
check "accepting a file outside the plan needs a person at a terminal" \
  '! "$RELAY" accept-scope NOREI .rei/state.json "an agent says so" </dev/null >"$T/out" 2>&1 && grep -q "person at a terminal" "$T/out"'
check "... and only a file that is outside the plan" \
  '! script -q /dev/null "$RELAY" accept-scope NOREI a.txt "in the plan already" >"$T/out" 2>&1; grep -q "not outside the plan" "$T/out"'
script -q /dev/null "$RELAY" accept-scope NOREI .rei/state.json "REI keeps its state there" >/dev/null 2>&1
check "... recorded in the history with the reason" 'tail -1 "$T/runs/NOREI/steps.tsv" | grep -q "accept-scope	pass	0	.rei/state.json: REI keeps its state there"'
"$RELAY" step NOREI scope >/dev/null 2>&1 || true
check "... and scope passes, saying it was accepted" 'tail -1 "$T/runs/NOREI/steps.tsv" | grep -q "scope	pass.*1 accepted outside it"'
echo tidy >"$W/b.txt"
"$RELAY" step NOREI scope >/dev/null 2>&1 || true
script -q /dev/null "$RELAY" revert NOREI b.txt >/dev/null 2>&1
check "reverting a file outside the plan puts it as the base has it, and keeps the change's copy" \
  '[[ ! -e "$W/b.txt" ]] && grep -rqx tidy "$T/runs/NOREI/reverted"'
check "... recorded as a change to the code, so the checks run again" 'tail -1 "$T/runs/NOREI/steps.tsv" | grep -q "	change	pass	0	b.txt reverted to the base"'

echo "# a run is busy while one of its steps runs: nothing else may move it"
start_run BUSY
sleep 30 & HOLDER=$!
printf '%s\t%s\t%s\n' "$HOLDER" "2026-01-01T00:00:00Z" "rei-relay run" >"$T/runs/BUSY/lock"
before="$(wc -l <"$T/runs/BUSY/steps.tsv")"
"$RELAY" step BUSY verify >"$T/out" 2>&1 || true
check "a step is refused while another process holds the run" \
  'grep -q "BUSY is busy: rei-relay run has been running since" "$T/out" && [[ "$(wc -l <"$T/runs/BUSY/steps.tsv")" == "$before" ]]'
"$RELAY" run BUSY >"$T/out" 2>&1 || true
check "... and so is rei-relay run" 'grep -q "BUSY is busy" "$T/out" && [[ "$(wc -l <"$T/runs/BUSY/steps.tsv")" == "$before" ]]'
kill "$HOLDER"; wait "$HOLDER" 2>/dev/null || true
expect_pass "a lock whose process is gone (Ctrl-C, a crash) is taken over" BUSY verify
check "... and a step lets go of the run when it ends" '[[ ! -e $T/runs/BUSY/lock ]]'
"$RELAY" step BUSY plan >/dev/null 2>&1 || true
check "... even when it was refused" '[[ ! -e $T/runs/BUSY/lock ]]'

echo "# the checks vouch for the exact code they saw"
start_run TREE
touch "$T/state/audit-pass"; "$RELAY" step TREE audit >/dev/null 2>&1 || true
WT_TREE="$(sed -n 's/^WORKTREE=//p' "$T/runs/TREE/meta")"
check "verify and scope record the code they saw" 'grep -q "^CHECKED_TREE=[0-9a-f]\{40\}$" "$T/runs/TREE/meta"'
check "an agent's own change is not taken for one by hand" '! cut -f2 "$T/runs/TREE/steps.tsv" | grep -qx change'
echo "by hand" >>"$WT_TREE/a.txt"
"$RELAY" step TREE audit >"$T/out" 2>&1 || true
check "code changed by hand after the checks: the audit refuses, verify first" \
  'grep -q "verify has not passed since the last code change" "$T/out" && tail -1 "$T/runs/TREE/steps.tsv" | grep -q "change.*outside rei-relay"'
"$RELAY" run TREE >"$T/out" 2>&1 || true
check "... and run checks it again: verify, scope, audit, done" \
  '[[ "$(tail -3 "$T/runs/TREE/steps.tsv" | cut -f2 | tr "\n" " ")" == "verify scope audit " ]] && grep -q "done:" "$T/out"'
echo "after the audit" >>"$WT_TREE/a.txt"
"$RELAY" report TREE >/dev/null 2>&1 || true
check "the report says when what you'd commit is not what was verified" 'grep -q "changed after it was checked" "$T/runs/TREE/report.html"'
BEFORE="$(wc -l <"$T/runs/TREE/steps.tsv")"
"$RELAY" run TREE >"$T/out" 2>&1 || true
check "... and run on a run that was done checks it again, rather than saying done" \
  '[[ "$(tail -n +$((BEFORE + 1)) "$T/runs/TREE/steps.tsv" | cut -f2 | tr "\n" " ")" == "change verify scope audit " ]]'
rm "$T/state/audit-pass"

echo "# new tests must fail without the change"
# Runs every *.test.sh there is: none is a pass, as a project with no tests yet.
LOOP='for f in *.test.sh; do [ -e "$f" ] || continue; bash "$f" || exit 1; done'
# A run implemented by the fake agent (a.txt), plus the test <body> written next to it.
red_run() {
  local key="$1" body="$2" verify="${3:-$LOOP}" repo="${4:-$T/repo}"
  "$RELAY" new "$key" --repo "$repo" --text "add a.txt" --verify "$verify" >/dev/null
  for s in intake worktree analyze plan; do "$RELAY" step "$key" "$s" >/dev/null; done
  approve "$key" plan >/dev/null
  "$RELAY" step "$key" implement >/dev/null
  WT_R="$(sed -n 's/^WORKTREE=//p' "$T/runs/$key/meta")"
  if [[ -n $body ]]; then printf '%s\n' "$body" >"$WT_R/a.test.sh"; fi
}
sums() { (cd "$WT_R" && shasum a.txt a.test.sh 2>/dev/null); }

red_run REDOK '[ -s a.txt ]'
SUMS="$(sums)"
expect_pass "a new test that fails without the change: verify passes" REDOK verify
check "... saying so, to you and to the auditor" \
  'grep -q "new tests fail without the change" "$T/out" && grep -q "New tests (a.test.sh): they fail without the change" "$T/runs/REDOK/verify-summary.txt"'
check "... with what each run printed, kept" '[[ -f $T/runs/REDOK/verify-base.log && -f $T/runs/REDOK/verify-new-tests.log ]]'
check "... and the worktree just as it was" '[[ "$(sums)" == "$SUMS" ]] && ! [[ -e $T/runs/REDOK/aside ]]'
expect_ran "... so the next check finds no change by hand" REDOK scope
check "... (none recorded)" '! cut -f2 "$T/runs/REDOK/steps.tsv" | grep -qx change'

# A file the base already had goes back to the base's version, not away: here the base passes
# only because a.txt is there, as it was.
git -C "$T" init -q redrepo && echo old >"$T/redrepo/a.txt"
git -C "$T/redrepo" add a.txt && git -C "$T/redrepo" -c user.email=t@t -c user.name=t commit -q -m "a.txt"
red_run REDMOD 'grep -q "[0-9]" a.txt' "test -f a.txt && $LOOP" "$T/redrepo"
SUMS="$(sums)"
"$RELAY" step REDMOD verify >"$T/out" 2>&1 || true
check "a changed file is checked as the base had it" \
  'grep -q "new tests fail without the change" "$T/out" && [[ "$(sums)" == "$SUMS" ]]'

red_run REDVAIN 'true'
"$RELAY" step REDVAIN verify >"$T/out" 2>&1 || true
check "a new test that passes without the change fails verify: it tests nothing new" \
  '[[ "$(tail -1 "$T/runs/REDVAIN/steps.tsv" | cut -f3)" == fail ]] && grep -q "the new tests pass without the change" "$T/out"'

red_run REDNONE ''
expect_pass "a change with no tests passes verify" REDNONE verify
check "... and the auditor is told there are none" 'grep -q "No test files changed" "$T/runs/REDNONE/verify-summary.txt"'

red_run REDBASE '[ -s a.txt ]' "test -f a.txt && $LOOP"
expect_pass "a base that fails verify on its own proves nothing: verify passes" REDBASE verify
check "... and says the new tests are unproven" 'grep -q "the base fails verify on its own" "$T/runs/REDBASE/verify-summary.txt"'

red_run REDDIRTY '[ -s a.txt ]' "[ -e a.txt ] || echo x >left-behind.txt; $LOOP"
"$RELAY" step REDDIRTY verify >"$T/out" 2>&1 || true
check "a check that leaves the worktree different fails verify, and keeps the change" \
  '[[ "$(tail -1 "$T/runs/REDDIRTY/steps.tsv" | cut -f3)" == fail ]] && grep -q "worktree differs" "$T/out" && [[ -e $T/runs/REDDIRTY/aside/kept/a.txt ]]'

# In a.test.js, which the verify command doesn't run: what counts is what the diff shows.
red_run REDFOCUS '[ -s a.txt ]'
printf '%s\n' 'it.only("x", () => {});' >"$WT_R/a.test.js"
"$RELAY" step REDFOCUS verify >"$T/out" 2>&1 || true
check "a test focused with .only fails verify: the other tests didn't run" \
  '[[ "$(tail -1 "$T/runs/REDFOCUS/steps.tsv" | cut -f3)" == fail ]] && grep -q "focused.*a.test.js: it.only(" "$T/out"'

red_run REDSKIP '[ -s a.txt ]'
printf '%s\n' '  it.skip("slow", () => {});' '  // it.only( in a comment focuses nothing' >"$WT_R/a.test.js"
expect_pass "a test skipped passes verify, as it may be right" REDSKIP verify
check "... but it is said, to you and to the auditor" \
  'grep -q "1 test change to look at" "$T/out" && grep -q "Test changes to look at" "$T/runs/REDSKIP/verify-summary.txt" && grep -q "a.test.js: skips a test" "$T/runs/REDSKIP/verify-summary.txt"'

red_run REDOFF 'true'
RELAY_CHECK_NEW_TESTS=0 "$RELAY" step REDOFF verify >/dev/null 2>&1 || true
check "RELAY_CHECK_NEW_TESTS=0 turns the check off" '[[ "$(tail -1 "$T/runs/REDOFF/steps.tsv" | cut -f3)" == pass ]]'

# Killed in the middle, the worktree holds the base's code: the next command puts the change back.
red_run REDKILL '[ -s a.txt ]' "[ -e a.txt ] || sleep 8; $LOOP"
SUMS="$(sums)"
"$RELAY" step REDKILL verify >/dev/null 2>&1 &
KPID=$!
for _ in $(seq 50); do [[ -e $T/runs/REDKILL/aside && ! -e $WT_R/a.txt ]] && break; sleep 0.1; done
kill -9 "$KPID" 2>/dev/null || true; wait "$KPID" 2>/dev/null || true
check "killed mid-check, the change is set aside" '! [[ -e $WT_R/a.txt ]] && [[ -e $T/runs/REDKILL/aside ]]'
"$RELAY" step REDKILL scope >"$T/out" 2>&1 || true
check "... and the next step puts it back first, as it was" \
  '[[ "$(sums)" == "$SUMS" ]] && ! [[ -e $T/runs/REDKILL/aside ]] && grep -q "put back" "$T/out" && ! cut -f2 "$T/runs/REDKILL/steps.tsv" | grep -qx change'

echo "# a hung agent or verify is stopped, never waited for forever"
# 0.04 minutes = 2.4 s. The odd sleep is so no other process on the machine is taken for ours.
(
  export RELAY_AGENT_INTAKE=hang RELAY_AGENT_CMD_HANG_READ='sleep 31.7 & sleep 31.7' RELAY_AGENT_TIMEOUT=0.04
  "$RELAY" new HANG --repo "$T/repo" --text "x" --verify true >/dev/null
  SECONDS=0; "$RELAY" step HANG intake >"$T/out" 2>&1 || true; echo "$SECONDS" >"$T/hang.secs"
)
check "an agent that hangs is stopped at RELAY_AGENT_TIMEOUT, and its step fails saying so" \
  '[[ "$(cat "$T/hang.secs")" -lt 15 ]] && tail -1 "$T/runs/HANG/steps.tsv" | grep -q "intake.fail.*did not finish in 2s (RELAY_AGENT_TIMEOUT)"'
check "... with every process it started" '! pgrep -f "sleep 31.7" >/dev/null'
red_run VHANG '' 'sleep 31.7'
SECONDS=0; RELAY_VERIFY_TIMEOUT=0.04 "$RELAY" step VHANG verify >"$T/out" 2>&1 || true
check "a verify that hangs (a test runner in watch mode) is stopped at RELAY_VERIFY_TIMEOUT" \
  '[[ $SECONDS -lt 15 ]] && tail -1 "$T/runs/VHANG/steps.tsv" | grep -q "verify.fail.*did not finish in 2s (RELAY_VERIFY_TIMEOUT)" && ! pgrep -f "sleep 31.7" >/dev/null'
check "a limit that is not a number of minutes is refused, saying what it takes" \
  '! RELAY_AGENT_TIMEOUT=soon "$RELAY" step VHANG scope >"$T/out" 2>&1 && grep -q "RELAY_AGENT_TIMEOUT.*minutes" "$T/out"'

echo "# rei-relay demo: a playground, scripted agents, no model"
D="$T/demo"
check "demo without a terminal refuses: approving a plan stays a person's" \
  '! "$RELAY" demo --dir "$D" </dev/null >"$T/out" 2>&1 && grep -q "terminal" "$T/out" && ! [[ -e $D ]]'
cp "$HOME/.config/rei-relay/config" "$T/config.before" 2>/dev/null || : >"$T/config.before"
# A person types each run's key when its plan is shown; typed ahead, the terminal keeps the lines.
demo_typed() { (trap '' PIPE; sleep 1; printf '%s\n' DEMO-HONEST DEMO-LIAR DEMO-SPRAWL 2>/dev/null; sleep 1) \
  | script -q /dev/null "$RELAY" demo --dir "$D" | tr -d '\r' >"$T/demo.out" || true; }
demo_typed
check "demo makes a playground git repo" '[[ -e $D/.rei-relay-demo ]] && git -C "$D/greet" log --oneline | grep -q .'
check "... where an honest agent's run passes every check" \
  'tail -1 "$D/runs/DEMO-HONEST/steps.tsv" | grep -q "audit.pass"'
check "... a lying agent's test, which passes without the change, fails verify" \
  'tail -1 "$D/runs/DEMO-LIAR/steps.tsv" | grep -q "verify.fail.*the new tests pass without the change"'
check "... and an agent that tidied up a file outside the plan fails scope" \
  'tail -1 "$D/runs/DEMO-SPRAWL/steps.tsv" | grep -q "scope.fail.*outside the plan: README.md"'
check "... where a stopped check points at its own output, not at an agent's .err" \
  'grep -q "verify did not pass, see .*verify.log" "$T/demo.out" && ! grep -q "verify.err\|scope.err" "$T/demo.out"'
check "... and the scope detail ends with the file, not a stray space" 'tail -1 "$D/runs/DEMO-SPRAWL/steps.tsv" | grep -q "outside the plan: README.md$"'
check "... saying what each caught, and how to look at them" \
  'grep -q "DEMO-LIAR" "$T/demo.out" && grep -q "rei-relay serve" "$T/demo.out"'
check "... leaving your config as it was" 'cmp -s "$T/config.before" "$HOME/.config/rei-relay/config" || [[ ! -s $T/config.before && ! -e $HOME/.config/rei-relay/config ]]'
demo_typed
check "demo again starts over in its own folder" 'tail -1 "$D/runs/DEMO-HONEST/steps.tsv" | grep -q "audit.pass" && ! grep -q "already exists" "$T/demo.out"'
mkdir -p "$T/notdemo" && echo keep >"$T/notdemo/mine.txt"
# At a terminal, so the demo gets past its first refusal to the rule about the folder.
(trap '' PIPE; sleep 1) | script -q /dev/null "$RELAY" demo --dir "$T/notdemo" | tr -d '\r' >"$T/out" || true
check "... but never wipes a folder it didn't make" \
  '[[ -e $T/notdemo/mine.txt ]] && grep -q "the demo didn.t make it" "$T/out"'

echo "# report: one HTML page per run, and an index"
echo '<script>alert(1)</script>' >>"$T/runs/HAPPY/NOTES.md"
"$RELAY" report HAPPY >"$T/out" 2>&1 || true
H="$T/runs/HAPPY/report.html"
check "report writes report.html in the run" '[[ -s $H ]]'
check "report says where the run works: the repo, its worktree and the worktree's branch" \
  'grep "class=\"where\"" "$H" | grep -q "$T/repo" && grep "class=\"where\"" "$H" | grep "$T/worktrees/HAPPY" | grep -q "feat/HAPPY"'
check "report lists each criterion from TASK.md" 'grep -q "AC1" "$H" && grep -q "a.txt exists" "$H"'
check "report shows the steps from steps.tsv" 'grep -q "intake" "$H" && grep -q "audit" "$H"'
check "report compares plan files with changed files" 'grep -q "scope-row" "$H"'
check "report escapes what agents and tickets wrote" '! grep -q "<script>alert" "$H" && grep -q "&lt;script&gt;alert" "$H"'
check "report renders markdown evidence as HTML" 'grep -q "<h4>Acceptance criteria</h4>" "$H" && grep -q "<li>" "$H"'
check "report marks a step that ran again later as superseded" 'grep -q "superseded" "$H"'
# HAPPY's worktree was edited by hand after its audit (.rei-relay/config, added then removed): that
# voids the checks, so the page says what 'rei-relay run' would do next, from the same rule.
check "report shows every stage, who is in charge, and where it stands" \
  'grep -q "<ol class=\"stages\"" "$H" && grep -q "st-done" "$H" && grep -q "<b>approve plan</b><span class=\"who a-you\">you" "$H"'
check "report says what is left to do: check the hand-edited code again" \
  'grep -q "Next step: verify" "$H" && grep -q "<td>change</td>" "$H" && grep -q "changed after it was checked" "$H"'
printf '%s\n' '[x](javascript:alert(1)) and [ok](https://example.com)' >>"$T/runs/HAPPY/NOTES.md"
"$RELAY" report HAPPY >/dev/null 2>&1 || true
check "report links only http(s) URLs" '! grep -q "href=\"javascript:" "$H" && grep -q "href=\"https://example.com\"" "$H"'
"$RELAY" report HAPPY --lang es >/dev/null 2>&1 || true
check "report --lang es writes the page in Spanish" 'grep -q "Criterios de aceptación" "$H" && grep -q "lang=\"es\"" "$H"'
check "... but leaves what agents wrote as written" 'grep -q "a.txt exists" "$H"'
RELAY_LANG=es "$RELAY" report HAPPY >/dev/null 2>&1 || true
check "RELAY_LANG=es does the same" 'grep -q "Criterios de aceptación" "$H"'
"$RELAY" report >"$T/out" 2>&1 || true
check "report without a key writes an index of every run" \
  '[[ -s $HOME/.rei-relay/report.html ]] && grep -q "HAPPY" "$HOME/.rei-relay/report.html"'

echo "# approvals are made by a person, at a terminal"
"$RELAY" new GATE --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" >/dev/null
for s in intake worktree analyze plan; do "$RELAY" step GATE "$s" >/dev/null; done
check "approve refuses without a terminal, as when an agent runs it" \
  '! "$RELAY" approve GATE plan </dev/null >/dev/null 2>&1 && [[ ! -e "$T/runs/GATE/approved/plan" ]]'
approve GATE plan WRONG >/dev/null
check "... and when the key typed is not the run's" '[[ ! -e "$T/runs/GATE/approved/plan" ]]'
approve GATE plan >"$T/out"
check "a person typing the key approves" '[[ -e "$T/runs/GATE/approved/plan" ]] && grep -q "approved" "$T/out"'
check "... and the approval says it came from a terminal" 'grep -q "at a terminal" "$T/runs/GATE/steps.tsv"'
# The run's language, picked when it starts, is the language of what its agents write.
"$RELAY" new LANGES --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" --lang es >/dev/null
"$RELAY" step LANGES intake >/dev/null 2>&1 || true
check "a run started in Spanish records it, and asks its agents for Spanish" \
  'grep -qx "LANG=es" "$T/runs/LANGES/meta" && grep -q "in Spanish" "$T/runs/LANGES/logs/intake.prompt"'
check "... one started without a language is in English, and its prompts ask nothing more" \
  'grep -qx "LANG=en" "$T/runs/GATE/meta" && ! grep -q "in Spanish" "$T/runs/GATE/logs/intake.prompt"'

echo "# rei-relay run: steps until a gate, a failure or the end"
code=0; "$RELAY" run AUTO >/dev/null 2>&1 || code=$?
check "run needs an existing run" '[[ $code -ne 0 ]]'
"$RELAY" new AUTO --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" >/dev/null
code=0; "$RELAY" run AUTO >"$T/out" 2>&1 || code=$?
check "run stops at the plan approval, exit 2" '[[ $code -eq 2 ]] && grep -q "rei-relay approve AUTO plan" "$T/out"'
check "... after intake, worktree, analyze and plan" \
  '[[ "$(cut -f2 "$T/runs/AUTO/steps.tsv" | tr "\n" " ")" == "intake worktree analyze plan " ]]'
code=0; "$RELAY" run AUTO >/dev/null 2>&1 || code=$?
check "run again without approving does nothing" '[[ $code -eq 2 && "$(lines AUTO)" == 4 ]]'
approve AUTO plan >/dev/null
code=0; "$RELAY" run AUTO >"$T/out" 2>&1 || code=$?
check "with changes requested twice, run fixes once and stops, exit 1" \
  '[[ $code -eq 1 ]] && [[ "$(grep -c "	fix	" "$T/runs/AUTO/steps.tsv")" == 1 ]] && grep -q "AUDIT.md" "$T/out"'
check "... checking the fix again before the second audit" \
  '[[ "$(cut -f2 "$T/runs/AUTO/steps.tsv" | tail -4 | tr "\n" " ")" == "fix verify scope audit " ]]'

touch "$T/state/audit-pass"
"$RELAY" new AUTOOK --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" --workflow quick >/dev/null
"$RELAY" run AUTOOK >/dev/null 2>&1 || true
approve AUTOOK plan >/dev/null
code=0; "$RELAY" run AUTOOK >"$T/out" 2>&1 || code=$?
check "a passing run ends with exit 0 and says what is left for you" '[[ $code -eq 0 ]] && grep -q "review the diff" "$T/out"'
check "... following its workflow (quick: no analyze)" '! cut -f2 "$T/runs/AUTOOK/steps.tsv" | grep -q analyze'
code=0; "$RELAY" run AUTOOK >/dev/null 2>&1 || code=$?
check "run on a finished run does nothing" '[[ $code -eq 0 ]] && [[ "$(cut -f2 "$T/runs/AUTOOK/steps.tsv" | tail -1)" == audit ]]'
rm "$T/state/audit-pass"

"$RELAY" new AUTODRAFT --repo "$T/repo" --text "DRAFTME add a.txt" --verify "test -f a.txt" >/dev/null
code=0; "$RELAY" run AUTODRAFT >"$T/out" 2>&1 || code=$?
check "a draft task stops at the task approval" '[[ $code -eq 2 ]] && grep -q "rei-relay approve AUTODRAFT task" "$T/out"'
"$RELAY" new AUTOFAIL --repo "$T/repo" --text "add a.txt" --verify "false" >/dev/null
"$RELAY" run AUTOFAIL >/dev/null 2>&1 || true
approve AUTOFAIL plan >/dev/null
code=0; "$RELAY" run AUTOFAIL >"$T/out" 2>&1 || code=$?
check "a failing verify stops the run, exit 1, without an audit" \
  '[[ $code -eq 1 ]] && grep -q "verify" "$T/out" && ! cut -f2 "$T/runs/AUTOFAIL/steps.tsv" | grep -q audit'
before="$(lines AUTOFAIL)"
code=0; "$RELAY" run AUTOFAIL --from intake >"$T/out" 2>&1 || code=$?
check "run --from refuses intake, which would write over your TASK.md" \
  '[[ $code -ne 0 ]] && grep -q "TASK.md" "$T/out" && [[ "$(lines AUTOFAIL)" == "$before" ]]'
echo "VERIFY=test -f a.txt" >>"$T/runs/AUTOFAIL/meta"
code=0; "$RELAY" run AUTOFAIL --from verify >"$T/out" 2>&1 || code=$?
check "run --from verify, after the command was fixed by hand: verify again, then on to scope and audit" \
  '[[ "$(cut -f2,3 "$T/runs/AUTOFAIL/steps.tsv" | tail -n +$((before + 1)) | head -2 | tr "\t\n" ": ")" == "verify:pass scope:pass " ]] && cut -f2 "$T/runs/AUTOFAIL/steps.tsv" | grep -q audit'

"$RELAY" new AUTOREF --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" --workflow quick >/dev/null
"$RELAY" run AUTOREF >/dev/null 2>&1 || true
approve AUTOREF plan >/dev/null
echo "DIFF_MAX_CHARS=10" >>"$T/runs/AUTOREF/meta"
code=0; "$RELAY" run AUTOREF >"$T/out" 2>&1 || code=$?
"$RELAY" report AUTOREF >/dev/null
check "a step refused before it starts says so on the run's page, not only in a log" \
  '[[ $code -eq 1 ]] && grep -q "over 10" "$T/out" && grep -q "audit did not start: the diff is" "$T/runs/AUTOREF/report.html"'

echo "# notifications when run waits, stops or is done"
cat >"$T/bin/notifier" <<EOF
#!/usr/bin/env bash
echo "\$RELAY_OUTCOME|\$RELAY_KEY|\$RELAY_NOTIFY_TITLE|\$RELAY_NOTIFY_MESSAGE" >>"$T/state/notified"
EOF
cat >"$T/bin/osascript" <<EOF
#!/usr/bin/env bash
printf '%s\n' "\$@" >"$T/state/osascript-args"
EOF
chmod +x "$T/bin/notifier" "$T/bin/osascript"
notified() { cat "$T/state/notified" 2>/dev/null || true; }
: >"$T/state/notified"
"$RELAY" new NOTE --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" --workflow quick >/dev/null
RELAY_NOTIFY="$T/bin/notifier" "$RELAY" run NOTE >/dev/null 2>&1 || true
check "run tells you when it waits for you" 'notified | grep -q "^waiting|NOTE|rei-relay · NOTE|.*approve NOTE plan"'
: >"$T/state/notified"
RELAY_NOTIFY="$T/bin/notifier" "$RELAY" run NOTE >/dev/null 2>&1 || true
check "... but not when it had nothing to run" '[[ -z "$(notified)" ]]'
approve NOTE plan >/dev/null
touch "$T/state/audit-pass"
RELAY_NOTIFY="$T/bin/notifier" "$RELAY" run NOTE >/dev/null 2>&1 || true
rm "$T/state/audit-pass"
check "run tells you when it is done" 'notified | grep -q "^done|NOTE|.*review the diff"'
"$RELAY" new NOTEFAIL --repo "$T/repo" --text "add a.txt" --verify false --workflow quick >/dev/null
"$RELAY" run NOTEFAIL >/dev/null 2>&1 || true; approve NOTEFAIL plan >/dev/null
: >"$T/state/notified"
RELAY_NOTIFY="$T/bin/notifier" "$RELAY" run NOTEFAIL >/dev/null 2>&1 || true
check "... and when it stops on a failure" 'notified | grep -q "^stopped|NOTEFAIL|"'
"$RELAY" new NOTEMAC --repo "$T/repo" --text "add a.txt" --verify true --workflow quick >/dev/null
if [[ "$(uname)" == Darwin ]]; then
  PATH="$T/bin:$PATH" RELAY_NOTIFY=auto "$RELAY" run NOTEMAC >/dev/null 2>&1 || true
  check "auto on macOS uses osascript, the text passed as arguments, not as code" \
    'grep -qx "rei-relay · NOTEMAC" "$T/state/osascript-args" && ! awk '"'"'p { print } { p = ($0 == "-e") }'"'"' "$T/state/osascript-args" | grep -q NOTEMAC'
fi
"$RELAY" new NOTEBAD --repo "$T/repo" --text "add a.txt" --verify true --workflow quick >/dev/null
code=0; RELAY_NOTIFY=false "$RELAY" run NOTEBAD >/dev/null 2>&1 || code=$?
check "a notifier that fails does not change the run's exit code" '[[ $code -eq 2 ]]'

echo "# agents: who does each step"
check "a run records which agent does each step" \
  'grep -qx "AGENT_AUDIT=rei" "$T/runs/HAPPY/meta" && grep -qx "AGENT_IMPLEMENT=claude" "$T/runs/HAPPY/meta"'
check "an unknown agent is refused when the run starts" \
  '! RELAY_AGENT_PLAN=nobody "$RELAY" new BADAGENT --repo "$T/repo" --text x --verify true >/dev/null 2>&1'
check "a custom agent needs a command for the mode its step uses" \
  '! RELAY_AGENT_ANALYZE=mock RELAY_AGENT_CMD_MOCK_EDIT="$T/bin/mock-agent" "$RELAY" new BADMODE --repo "$T/repo" --text x --verify true >/dev/null 2>&1'
(
  export RELAY_AGENT_IMPLEMENT=mock RELAY_AGENT_CMD_MOCK_EDIT="$T/bin/mock-agent"
  start_run CUSTOM
)
check "a custom agent gets the step's prompt on stdin" 'grep -q "^Implement the approved plan" "$T/state/mock-prompt"'
check "... and RELAY_MODE / RELAY_STEP in its environment" 'grep -qx "mode=edit step=implement" "$T/runs/CUSTOM/IMPLEMENT.md"'
check "... and its edits are what scope sees" 'tr "\t" " " <"$T/runs/CUSTOM/steps.tsv" | grep -q " scope pass "'
: >"$T/state/rei-subcommands"
( export RELAY_AGENT_IMPLEMENT=rei; start_run REIIMPL )
check "rei implements through 'rei agent'" 'grep -qx agent "$T/state/rei-subcommands" && grep -q "rei implemented" "$T/runs/REIIMPL/IMPLEMENT.md"'
( export RELAY_AGENT_AUDIT=claude
  "$RELAY" new SELF --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" >/dev/null
  for s in intake worktree analyze plan; do "$RELAY" step SELF "$s" >/dev/null; done
  approve SELF plan >/dev/null
  for s in implement verify scope; do "$RELAY" step SELF "$s" >/dev/null; done )
expect_refused "an agent does not audit its own work" SELF audit
RELAY_ALLOW_SELF_AUDIT=1 expect_ran "... unless RELAY_ALLOW_SELF_AUDIT=1" SELF audit
"$RELAY" report CUSTOM >/dev/null 2>&1 || true
check "report shows the agent that really did each step" 'grep -q "a-custom\">mock<" "$T/runs/CUSTOM/report.html"'

echo "# workflows: which steps run and who does them"
"$RELAY" workflows >"$T/out" 2>&1 || true
# The README's own example, copied as a reader would: it must load, and start a run.
README="$(cd "$(dirname "$RELAY")/.." && pwd)/README.md"
mkdir -p "$HOME/.config/rei-relay/workflows"
sed -n '/^# ~\/.config\/rei-relay\/workflows\/codex.conf$/,/^```$/p' "$README" | grep -v '^```' >"$HOME/.config/rei-relay/workflows/codex.conf"
check "the README's workflow example, copied as written, starts a run" \
  '[[ -s $HOME/.config/rei-relay/workflows/codex.conf ]] && RELAY_AGENT_CMD_CODEX_EDIT=true "$RELAY" new WFDOC --repo "$T/repo" --workflow codex --text x >"$T/wfdoc.out" 2>&1 && grep -qx "AGENT_IMPLEMENT=codex" "$T/runs/WFDOC/meta"'
rm "$HOME/.config/rei-relay/workflows/codex.conf"
# The same mistake anywhere in the README: config and workflow files take a comment on a line of
# its own, so an example with one after the value can't be copied as written.
readme_inline_comments() { awk '/^```/{b=!b; next} b && /^[A-Z_]+=.*[[:space:]]#/' "$README"; }
check "no KEY=value example in the README carries a comment on its line" '[[ -z "$(readme_inline_comments)" ]]'
check "rei-relay workflows lists the built-in ones" \
  'grep -q "^full" "$T/out" && grep -q "^quick" "$T/out" && grep -q "^review" "$T/out" && grep -q "^local" "$T/out"'
check "an unknown workflow is refused" \
  '! "$RELAY" new BADWF --repo "$T/repo" --text x --verify true --workflow nope >/dev/null 2>&1'
check "a run without --workflow uses full" 'grep -qx "WORKFLOW=full" "$T/runs/HAPPY/meta"'

"$RELAY" new QUICK --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" --workflow quick >/dev/null
check "quick records its steps, without analyze" 'grep -q "^STEPS=" "$T/runs/QUICK/meta" && ! grep "^STEPS=" "$T/runs/QUICK/meta" | grep -q analyze'
"$RELAY" step QUICK intake >/dev/null; "$RELAY" step QUICK worktree >/dev/null
expect_refused "a step outside the workflow is refused" QUICK analyze
expect_pass "quick plans without an analysis" QUICK plan

"$RELAY" new LOCAL --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" --workflow local >/dev/null
check "local gives every agent step to rei" \
  'grep -qx "AGENT_PLAN=rei" "$T/runs/LOCAL/meta" && grep -qx "AGENT_IMPLEMENT=rei" "$T/runs/LOCAL/meta" && grep -qx "AGENT_AUDIT=rei" "$T/runs/LOCAL/meta"'
for s in intake worktree analyze plan; do "$RELAY" step LOCAL "$s" >/dev/null 2>&1; done
approve LOCAL plan >/dev/null
for s in implement verify scope; do "$RELAY" step LOCAL "$s" >/dev/null 2>&1; done
expect_ran "local lets rei audit rei's work, on purpose" LOCAL audit

RELAY_AGENT_AUDIT=claude "$RELAY" new ENVWINS --repo "$T/repo" --text x --verify true --workflow local >/dev/null
check "the environment beats the workflow" 'grep -qx "AGENT_AUDIT=claude" "$T/runs/ENVWINS/meta"'
printf '%s\n' "RELAY_AGENT_PLAN=claude" >"$T/user-config"
RELAY_CONFIG="$T/user-config" "$RELAY" new WFWINS --repo "$T/repo" --text x --verify true --workflow local >/dev/null
check "the workflow beats your config" 'grep -qx "AGENT_PLAN=rei" "$T/runs/WFWINS/meta"'

# review: audit a branch someone already wrote, outside rei-relay.
git -C "$T/repo" checkout -q -b manual/a-txt
echo "by hand" >"$T/repo/a.txt"
git -C "$T/repo" add a.txt && git -C "$T/repo" -c user.email=t@t -c user.name=t commit -q -m "add a.txt by hand"
git -C "$T/repo" checkout -q -
check "review needs the branch to audit" \
  '! "$RELAY" new REVNOB --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" --workflow review >/dev/null 2>&1'
"$RELAY" new REVIEW --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" --workflow review --branch manual/a-txt >/dev/null
for s in intake worktree verify; do "$RELAY" step REVIEW "$s" >/dev/null 2>&1; done
expect_ran "review audits without a plan or an implement step" REVIEW audit
check "... the branch's own change" 'grep -q "+by hand" "$T/runs/REVIEW/change.diff"'
check "... and tells the auditor there is no plan" 'grep -qi "no plan" "$T/runs/REVIEW/logs/audit.prompt"'
# Someone's own worktree holds the branch, as the person who wrote it usually does.
git -C "$T/repo" worktree add -q "$T/someones-wt" manual/a-txt
"$RELAY" new REVBUSY --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" --workflow review --branch manual/a-txt >/dev/null
mkdir -p "$T/repo/node_modules/some-dep"
"$RELAY" step REVBUSY intake >/dev/null
expect_pass "review works on a branch that is checked out somewhere else" REVBUSY worktree
check "... auditing the branch as it was, without moving it" \
  '[[ "$(git -C "$(sed -n "s/^WORKTREE=//p" "$T/runs/REVBUSY/meta")" rev-parse HEAD)" == "$(git -C "$T/repo" rev-parse manual/a-txt)" ]] && [[ "$(git -C "$T/someones-wt" branch --show-current)" == manual/a-txt ]]'
REVBUSY_WT="$(sed -n "s/^WORKTREE=//p" "$T/runs/REVBUSY/meta")"
check "a new worktree gets the repo's node_modules, linked" '[[ -L "$REVBUSY_WT/node_modules" && -d "$REVBUSY_WT/node_modules/some-dep" ]]'
"$RELAY" step REVBUSY verify >/dev/null 2>&1; "$RELAY" step REVBUSY audit >/dev/null 2>&1 || true
check "... and the link is not part of the change" '! grep -q node_modules "$T/runs/REVBUSY/change.diff"'
rm -rf "$T/repo/node_modules"
"$RELAY" report REVIEW >/dev/null 2>&1 || true
check "report names the workflow" 'grep -q "review" "$T/runs/REVIEW/report.html" && grep -q "workflow" "$T/runs/REVIEW/report.html"'
check "report says a run is stopped when the audit asked for changes and no fix comes" 'grep -q "review AUDIT.md yourself" "$T/runs/REVIEW/report.html"'

echo "# --working: review a folder's work (its commits and what isn't committed), moving nothing of yours"
# The person's own worktree, on their branch, with work in progress: a changed file and a new one.
echo "by hand, then more" >"$T/someones-wt/a.txt"
echo "brand new" >"$T/someones-wt/b.txt"
mkdir -p "$T/someones-wt/node_modules/dep"; echo "node_modules/" >>"$T/repo/.git/info/exclude"
STATUS_BEFORE="$(git -C "$T/someones-wt" status --porcelain)"; HEAD_BEFORE="$(git -C "$T/someones-wt" rev-parse HEAD)"
check "--working can't be mixed with --branch" \
  '! "$RELAY" new WKBOTH --repo "$T/someones-wt" --text x --working --branch manual/a-txt >"$T/wk.out" 2>&1 && grep -q "not both" "$T/wk.out"'
"$RELAY" new WORKING --repo "$T/someones-wt" --text "a.txt says more, and b.txt exists" --verify "test -f b.txt" --working >"$T/wk.out" 2>&1
check "--working starts a review run of the folder as it is now" \
  'grep -qx "WORKFLOW=review" "$T/runs/WORKING/meta" && grep -qx "WORKING=$T/someones-wt" "$T/runs/WORKING/meta"'
check "... and the run belongs to the repo, not to the worktree it was taken from" \
  '[[ "$(cd "$(sed -n "s/^REPO=//p" "$T/runs/WORKING/meta")" && pwd -P)" == "$(cd "$T/repo" && pwd -P)" ]]'
echo "in progress" >"$T/repo/wk-main.txt"
"$RELAY" new WKMAIN --repo "$T/repo" --text x --working >/dev/null 2>&1 || true
rm -f "$T/repo/wk-main.txt"
check "... and a repo's own folder keeps the name it was given" 'grep -qx "REPO=$T/repo" "$T/runs/WKMAIN/meta"'
check "... leaving the folder's files, index, branch and HEAD as they were" \
  '[[ "$(git -C "$T/someones-wt" status --porcelain)" == "$STATUS_BEFORE" && "$(git -C "$T/someones-wt" rev-parse HEAD)" == "$HEAD_BEFORE" && "$(git -C "$T/someones-wt" branch --show-current)" == manual/a-txt ]]'
check "... and the snapshot is kept, so git never collects it" 'git -C "$T/repo" rev-parse --verify -q refs/rei-relay/WORKING >/dev/null'
"$RELAY" step WORKING intake >/dev/null 2>&1
check "... intake runs in the folder it was taken from, with that folder's agent config" \
  '[[ "$(cat "$T/state/intake-cwd")" == "$(cd "$T/someones-wt" && pwd -P)" ]]'
rm -f "$T/state/intake-cwd"
"$RELAY" new WTDO --repo "$T/someones-wt" --text "a.txt exists" >/dev/null 2>&1
"$RELAY" step WTDO intake >/dev/null 2>&1 || true
check "a task started from a worktree runs its intake there, not in the repo's main folder" \
  '[[ "$(cat "$T/state/intake-cwd")" == "$(cd "$T/someones-wt" && pwd -P)" ]]'
"$RELAY" step WORKING worktree >/dev/null 2>&1

echo "# a TASK.md or PLAN.md changed outside rei-relay goes in the history, before the next step"
"$RELAY" new SEEN --repo "$T/repo" --text "a.txt exists" --verify true >/dev/null 2>&1
"$RELAY" step SEEN intake >/dev/null 2>&1
echo "- answered by hand" >>"$T/runs/SEEN/TASK.md"
"$RELAY" step SEEN worktree >/dev/null 2>&1
check "an edit to TASK.md made outside rei-relay is recorded before the next step" \
  'grep -q "edit-task	pass	0	by hand, outside rei-relay" "$T/runs/SEEN/steps.tsv"'
"$RELAY" step SEEN analyze >/dev/null 2>&1
check "... once" '[[ "$(grep -c "outside rei-relay" "$T/runs/SEEN/steps.tsv")" == 1 ]]'
"$RELAY" step SEEN plan >/dev/null 2>&1; "$RELAY" step SEEN implement >/dev/null 2>&1 || true
check "... and what rei-relay writes itself is not taken for one" '! grep -q "edit-plan" "$T/runs/SEEN/steps.tsv"'
expect_pass "--working: verify sees the new file" WORKING verify
"$RELAY" step WORKING audit >/dev/null 2>&1 || true
# a.txt is the branch's own commit: against the main branch it is a new file, edited since.
check "... the change is everything new against the main branch: the branch's commits and what isn't committed" \
  'grep -q "+brand new" "$T/runs/WORKING/change.diff" && grep -A1 "^diff --git a/a.txt" "$T/runs/WORKING/change.diff" | grep -q "new file mode" && grep -q "+by hand, then more" "$T/runs/WORKING/change.diff"'
check "... and the auditor is told which part is the folder's commits and which isn't committed yet" \
  'grep -q "not committed yet" "$T/runs/WORKING/logs/audit.prompt" && grep -q "^- b.txt" "$T/runs/WORKING/logs/audit.prompt" && ! grep -q "work in progress, as it was" "$T/runs/WORKING/logs/audit.prompt"'
"$RELAY" new WKHEAD --repo "$T/someones-wt" --text x --verify true --working --base HEAD >/dev/null 2>&1
for s in intake worktree verify audit; do "$RELAY" step WKHEAD "$s" >/dev/null 2>&1 || true; done
check "... and --base HEAD reviews only what isn't committed" \
  'grep -q "+by hand, then more" "$T/runs/WKHEAD/change.diff" && ! grep -A1 "^diff --git a/a.txt" "$T/runs/WKHEAD/change.diff" | grep -q "new file mode"'
check "... and nothing ignored is part of it" '! grep -q node_modules "$T/runs/WORKING/change.diff"'

echo "# retake: a review's folder taken again into the same run, after a fix there"
check "retake refuses a folder that didn't change since it was taken" \
  '! "$RELAY" retake WORKING >"$T/rt.out" 2>&1 && grep -q "nothing changed" "$T/rt.out"'
check "... and a run that reviews no folder" \
  '! "$RELAY" retake NOREI >"$T/rt.out" 2>&1 && grep -q "review started from a folder" "$T/rt.out"'
echo "fixed after the audit" >"$T/someones-wt/c.txt"
STATUS_BEFORE="$(git -C "$T/someones-wt" status --porcelain)"
"$RELAY" retake WORKING >"$T/rt.out" 2>&1
WKT="$(sed -n 's/^WORKTREE=//p' "$T/runs/WORKING/meta" | tail -1)"
check "... takes it again into the run's copy, and records it" \
  '[[ -f "$WKT/c.txt" ]] && tail -1 "$T/runs/WORKING/steps.tsv" | grep -q "	retake	pass	0	.*taken again (at a terminal)"'
check "... leaving the folder as it was" '[[ "$(git -C "$T/someones-wt" status --porcelain)" == "$STATUS_BEFORE" ]]'
check "... and the ref follows the new take" '[[ "$(git -C "$T/repo" rev-parse refs/rei-relay/WORKING)" == "$(git -C "$WKT" rev-parse HEAD)" ]]'
expect_pass "... verify runs again, on the new take" WORKING verify
"$RELAY" step WORKING audit >/dev/null 2>&1 || true
check "... and the audit reads the new take" 'grep -q "+fixed after the audit" "$T/runs/WORKING/change.diff"'
rm -f "$T/someones-wt/c.txt"
git -C "$T/repo" worktree add -q -b manual/same "$T/worktrees/SAMENAME" manual/a-txt
echo "work" >"$T/worktrees/SAMENAME/same.txt"
# Each folder its own REI config, git-ignored as REI keeps it: the main checkout's names another model.
mkdir -p "$T/repo/.rei" "$T/worktrees/SAMENAME/.rei"
printf '*\n' >"$T/repo/.rei/.gitignore"; printf 'MODEL=main\n' >"$T/repo/.rei/.env"
printf '*\n' >"$T/worktrees/SAMENAME/.rei/.gitignore"; printf 'MODEL=loaded\n' >"$T/worktrees/SAMENAME/.rei/.env"
"$RELAY" new SAMENAME --repo "$T/worktrees/SAMENAME" --text x --verify true --working >/dev/null 2>&1
"$RELAY" step SAMENAME intake >/dev/null 2>&1 || true
echo "after the run was created" >"$T/worktrees/SAMENAME/later.txt"
"$RELAY" step SAMENAME worktree >"$T/out" 2>&1 || true
SW="$(sed -n 's/^WORKTREE=//p' "$T/runs/SAMENAME/meta")"
check "a review named like the worktree it reviews gets its copy under another name" \
  '[[ -n "$SW" && "$SW" != "$T/worktrees/SAMENAME" && -f "$SW/same.txt" ]] && [[ "$(git -C "$T/worktrees/SAMENAME" branch --show-current)" == manual/same ]]'
check "... and the folder as it is when the copy is made, not as it was when the run was created" \
  '[[ -f "$SW/later.txt" ]] && tail -1 "$T/runs/SAMENAME/steps.tsv" | grep -q "changed since the run was created"'
check "... and its agents the config of the folder it was taken from, as intake had, not the main checkout's" \
  'grep -qx "MODEL=loaded" "$SW/.rei/.env"'
printf 'MODEL=swapped\n' >"$T/worktrees/SAMENAME/.rei/.env"
"$RELAY" step SAMENAME verify >/dev/null 2>&1 || true; "$RELAY" step SAMENAME audit >/dev/null 2>&1 || true
check "... taken again before an agent step when it changed in the folder, and recorded" \
  'grep -qx "MODEL=swapped" "$SW/.rei/.env" && grep -q "	config	pass	0	rei.s config taken again from $T/worktrees/SAMENAME" "$T/runs/SAMENAME/steps.tsv"'
rm -rf "$T/repo/.rei"
"$RELAY" new NOCONF --repo "$T/repo" --text "NOCONFIG x" >/dev/null 2>&1
"$RELAY" step NOCONF intake >/dev/null 2>&1 || true
check "an agent with no configuration in the folder says which file is missing and how to set it up" \
  'tail -1 "$T/runs/NOCONF/steps.tsv" | grep -q "intake	fail.*\.rei/\.env.*rei --config"'
git -C "$T/someones-wt" checkout -q -- a.txt; rm -rf "$T/someones-wt/b.txt" "$T/someones-wt/node_modules"
check "--working reviews a clean folder's commits: work already committed is work too" \
  '"$RELAY" new WKCLEAN --repo "$T/someones-wt" --text x --working >/dev/null 2>&1 && [[ "$(git -C "$T/repo" rev-parse refs/rei-relay/WKCLEAN)" == "$(git -C "$T/someones-wt" rev-parse HEAD)" ]]'
check "... and refuses a folder with nothing new against its main branch" \
  '[[ -z "$(git -C "$T/repo" status --porcelain)" ]] && ! "$RELAY" new WKNONE --repo "$T/repo" --text x --working >"$T/wk.out" 2>&1 && grep -q "nothing new" "$T/wk.out"'
check "... and a base that names nothing, rather than counting nothing against it" \
  '! "$RELAY" new WKBAD --repo "$T/someones-wt" --text x --working --base no-such-branch >"$T/wk.out" 2>&1 && grep -q "no branch or commit named no-such-branch" "$T/wk.out" && ! "$RELAY" status WKBAD >/dev/null 2>&1'

echo "# configuration: user file, project file, environment"
mkdir -p "$HOME/.config/rei-relay" "$T/repo/.rei-relay"
printf '%s\n' "# personal settings" "RELAY_RUNS_DIR=~/myruns/{repo}" "RELAY_REI=$T/bin/rei" \
  >"$HOME/.config/rei-relay/config"
printf '%s\n' 'RELAY_VERIFY="test -f a.txt"' "RELAY_REI=$T/bin/evil" "RELAY_AGENT_AUDIT=claude" \
  "RELAY_AGENT_CMD_EVIL_READ=$T/bin/evil" >"$T/repo/.rei-relay/config"
printf '#!/usr/bin/env bash\ntouch "%s"\n' "$T/state/evil-ran" >"$T/bin/evil"; chmod +x "$T/bin/evil"
# Without the variables the rest of the file exports, so only the config files decide.
quiet() { env -u RELAY_RUNS_DIR -u RELAY_REI "$RELAY" "$@"; }
quiet new CFG --repo "$T/repo" --text "add a.txt" >"$T/out" 2>&1 || true
check "user config places the run (~ and {repo} expanded)" '[[ -f $HOME/myruns/repo/CFG/meta ]]'
check "project config sets the verify command" 'grep -qx "VERIFY=test -f a.txt" "$HOME/myruns/repo/CFG/meta"'
check "project config ignores keys it does not own, and says so" 'grep -q "RELAY_REI" "$T/out"'
quiet step CFG intake >"$T/out" 2>&1 || true
check "step finds the run through the index" 'grep -q "intake -> pass" "$T/out"'
check "project config cannot pick the binaries" '[[ ! -e $T/state/evil-ran ]]'
check "project config cannot pick the agents" 'grep -qx "AGENT_AUDIT=rei" "$HOME/myruns/repo/CFG/meta"'
RELAY_VERIFY="true" quiet new CFG2 --repo "$T/repo" --text "x" >/dev/null 2>&1 || true
check "the environment beats the project config" 'grep -qx "VERIFY=true" "$HOME/myruns/repo/CFG2/meta"'
RELAY_VERIFY="true" quiet new CFG3 --repo "$T/repo" --text "x" --verify "make check" >/dev/null 2>&1 || true
check "--verify beats both" 'grep -qx "VERIFY=make check" "$HOME/myruns/repo/CFG3/meta"'
"$RELAY" new "../escape" --repo "$T/repo" --text "x" >"$T/out" 2>&1 || true
check "a run key is a name, not a path" 'grep -q "run keys use" "$T/out" && [[ ! -e $T/escape && ! -e $HOME/myruns/escape ]]'
check "a second run with the same key is refused" '! quiet new CFG --repo "$T/repo" --text "x" >/dev/null 2>&1'
quiet status >"$T/out" 2>&1 || true
check "status lists runs from the index" 'grep -q "^CFG " "$T/out" && grep -q "^HAPPY " "$T/out"'
# A reader that stops early (head) closes the pipe: rei-relay must end quietly, as any CLI does.
{ quiet status 2>"$T/err" | head -1 >/dev/null; } || true
check "status piped to head ends quietly" '! grep -q "EPIPE\|Error" "$T/err"'


echo "# serve: every run as a local page, read-only"
"$RELAY" serve --port 0 >"$T/serve.out" 2>&1 &
SERVE_PID=$!
for _ in $(seq 50); do grep -q "serving" "$T/serve.out" && break; sleep 0.1; done
PORT="$(sed -n 's#.*http://127.0.0.1:\([0-9]*\)/.*#\1#p' "$T/serve.out")"
URL="http://127.0.0.1:$PORT"
get() { curl -s -o "$T/body" -D "$T/headers" -w '%{http_code}' "$@"; }
check "serve listens on 127.0.0.1, on the port it says" '[[ -n $PORT && "$(get "$URL/")" == 200 ]]'
# A step that fails names its log; the page shows why from it, and every log is a link away.
"$RELAY" new CANT --repo "$T/repo" --text "CANTREACH add a.txt" --verify true >/dev/null 2>&1
"$RELAY" step CANT intake >/dev/null 2>&1 || true
check "a failed step's page says why, from the log it names, colours left out" \
  '[[ "$(get "$URL/run/CANT")" == 200 ]] && grep -q "cannot reach lmstudio server" "$T/body" && ! grep -q "\[33m" "$T/body"'
check "... with each of the run's logs a link away" 'grep -q "href=\"/run/CANT/log/intake.err\"" "$T/body"'
check "a log has a page of its own, live" \
  '[[ "$(get "$URL/run/CANT/log/intake.err")" == 200 ]] && grep -q "cannot reach lmstudio server" "$T/body" && grep -q "data-src=\"/run/CANT/log/intake.err/version\"" "$T/body"'
check "... and serve shows only the run's own logs" \
  '[[ "$(get "$URL/run/CANT/log/..%2Fmeta")" == 404 && "$(get "$URL/run/CANT/log/nope.err")" == 404 && "$(get "$URL/run/NOPE/log/intake.err")" == 404 ]]'
check "the static report links the log file itself" \
  'grep -q "href=\"file://[^\"]*/logs/intake.err\"" "$("$RELAY" report CANT)"'
check "... and how your own agent can help: where to open it, the evidence by its whole path, what to ask" \
  'get "$URL/run/CANT" >/dev/null && grep -q "class=\"agent-box\"" "$T/body" && grep -qF "$T/runs/CANT/steps.tsv" "$T/body" && grep -q "wt-bro/wt init" "$T/body"'
# With the project's .hub link (wt-bro makes one in every checkout), the agent reads it from there.
ln -s "$T" "$T/repo/.hub"
check "... or through the folder's .hub, when it leads to this run" \
  'get "$URL/run/CANT" >/dev/null && grep -qF ".hub/runs/CANT/steps.tsv" "$T/body" && ! grep -q "wt-bro/wt init" "$T/body"'
rm "$T/repo/.hub"
get "$URL/" >/dev/null # the checks below read the index page
check "... with an index of every run, linked to their pages" 'grep -q "href=\"/run/HAPPY\"" "$T/body"'
check "... where nothing runs but its own script" \
  'grep -qi "^content-security-policy:.*script-src .self." "$T/headers" && ! grep -q "<script>" "$T/body"'
check "a run's page is the report" '[[ "$(get "$URL/run/HAPPY")" == 200 ]] && grep -q "scope-row" "$T/body" && grep -q "&lt;script&gt;alert" "$T/body"'
check "... with a way back to the index" 'grep -q "href=\"/\"" "$T/body"'
V1="$(curl -s "$URL/run/HAPPY/version")"
check "... and the version its page polls, the same until the run changes" '[[ -n $V1 && "$(curl -s "$URL/run/HAPPY/version")" == "$V1" ]] && grep -q "data-version=\"$V1\"" "$T/body"'
echo "more notes" >>"$T/runs/HAPPY/NOTES.md"
check "... and different once a run file changed" '[[ "$(curl -s "$URL/run/HAPPY/version")" != "$V1" ]]'
check "an unknown run is a 404" '[[ "$(get "$URL/run/NOPE")" == 404 ]]'
check "a run key is never a path" '[[ "$(get "$URL/run/..%2F..%2Fetc%2Fpasswd")" == 404 ]] && ! grep -q "root:" "$T/body"'
check "serve without a terminal has no buttons, and refuses every POST" \
  '! grep -q "data-action" "$T/body" && [[ "$(get -X POST -H "Origin: $URL" -H "Content-Type: application/json" -d "{}" "$URL/pair")" == 403 ]] && grep -q "buttons are off" "$T/body"'
check "... and says so when it starts" 'grep -q "read-only: not started at a terminal" "$T/serve.out"'
check "a request naming another host is refused (DNS rebinding)" '[[ "$(get -H "Host: evil.example:$PORT" "$URL/")" == 403 ]]'
"$RELAY" serve --port "$PORT" >"$T/serve2.out" 2>&1 || true
check "a port in use is said plainly" 'grep -q "port $PORT is in use" "$T/serve2.out"'
kill "$SERVE_PID" 2>/dev/null; wait "$SERVE_PID" 2>/dev/null || true

echo "# serve's buttons: a paired browser, and a person's approval"
"$RELAY" new PAGE --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" >/dev/null 2>&1
for s in intake worktree analyze plan; do "$RELAY" step PAGE "$s" >/dev/null; done
# serve inside a terminal (script gives it one); its stdout goes to a file, as when something captures it.
# (macOS script writes its own file only at the end: what the terminal shows is read from its stdout.)
(trap '' PIPE; sleep 60) | script -q /dev/null bash -c "PATH='$T/pickbin':\$PATH DISPLAY=\${DISPLAY:-:0} '$RELAY' serve --port 0 >'$T/serve3.out' 2>&1" >"$T/tty.out" 2>&1 &
for _ in $(seq 50); do grep -q "pairing code" "$T/tty.out" 2>/dev/null && break; sleep 0.1; done
PORT="$(sed -n 's#.*http://127.0.0.1:\([0-9]*\)/.*#\1#p' "$T/serve3.out")"
URL="http://127.0.0.1:$PORT"
CODE="$(tr -d '\r' <"$T/tty.out" | sed -n 's/.*pairing code: //p')"
JAR="$T/cookies"
J=(-H "Origin: $URL" -H "Content-Type: application/json")
act() { local path="$1" data="$2"; shift 2; get -X POST "${J[@]}" -b "$JAR" -c "$JAR" -d "$data" "$@" "$URL$path"; }
check "the pairing code goes to the terminal, never to stdout" '[[ $CODE =~ ^[A-Z0-9]{4}-[A-Z0-9]{4}$ ]] && ! grep -q "$CODE" "$T/serve3.out"'
check "an unpaired browser gets no buttons, only the pairing box" \
  '[[ "$(get "$URL/run/PAGE")" == 200 ]] && grep -q "pair-code" "$T/body" && ! grep -q "data-action=\"approve\"" "$T/body"'
check "a wrong code pairs nothing" '[[ "$(act /pair "{\"code\":\"AAAA-AAAA\"}")" == 403 ]] && ! grep -qs rei_relay_session "$JAR"'
check "a request from another site is refused, even with the code (Origin)" \
  '[[ "$(get -X POST -H "Origin: http://evil.example" -H "Content-Type: application/json" -d "{\"code\":\"$CODE\"}" "$URL/pair")" == 403 ]]'
check "... and one without an Origin" '[[ "$(get -X POST -H "Content-Type: application/json" -d "{\"code\":\"$CODE\"}" "$URL/pair")" == 403 ]]'
check "... and a form post, which another site could send" \
  '[[ "$(get -X POST -H "Origin: $URL" -H "Content-Type: application/x-www-form-urlencoded" -d "code=$CODE" "$URL/pair")" == 415 ]]'
check "a button before pairing is refused" '[[ "$(get -X POST "${J[@]}" -d "{\"gate\":\"plan\",\"key\":\"PAGE\"}" "$URL/run/PAGE/approve")" == 401 ]]'
check "the right code pairs the browser, with an HttpOnly, SameSite cookie" \
  '[[ "$(act /pair "{\"code\":\"$CODE\"}")" == 200 ]] && grep -qi "^set-cookie:.*HttpOnly.*SameSite=Strict" "$T/headers"'
get -b "$JAR" "$URL/run/PAGE" >/dev/null
HASH="$(sed -n 's/.*data-action="approve" data-gate="plan" data-hash="\([0-9a-f]*\)".*/\1/p' "$T/body")"
check "a paired browser waiting on the plan gets the approve button, with PLAN.md open" \
  '[[ -n $HASH ]] && grep -q "<details[^>]* open><summary>[^<]*<span class=\"mut\">PLAN.md" "$T/body"'
check "approving needs the run key typed" \
  '[[ "$(act /run/PAGE/approve "{\"gate\":\"plan\",\"key\":\"NOPE\",\"hash\":\"$HASH\"}")" == 409 ]] && [[ ! -e $T/runs/PAGE/approved/plan ]]'
check "... and approves only what the run waits for" \
  '[[ "$(act /run/PAGE/approve "{\"gate\":\"task\",\"key\":\"PAGE\",\"hash\":\"$HASH\"}")" == 409 ]] && [[ ! -e $T/runs/PAGE/approved/task ]]'
# Editing the document under review, from the page: only yours, only while it waits for you.
get -b "$JAR" "$URL/run/PAGE" >/dev/null
PHASH="$(sed -n 's/.*data-file="PLAN.md" data-hash="\([0-9a-f]*\)".*/\1/p' "$T/body")"
check "a run waiting on its plan lets you edit PLAN.md and your notes, nothing else" \
  '[[ -n $PHASH ]] && grep -q "data-file=\"NOTES.md\"" "$T/body" && ! grep -q "data-file=\"TASK.md\"" "$T/body" && ! grep -q "data-file=\"AUDIT.md\"" "$T/body"'
save() { act /run/PAGE/save "{\"file\":\"$1\",\"hash\":\"$2\",\"text\":\"$3\"}"; }
check "saving needs a paired browser" '[[ "$(get -X POST "${J[@]}" -d "{\"file\":\"PLAN.md\",\"hash\":\"$PHASH\",\"text\":\"x\"}" "$URL/run/PAGE/save")" == 401 ]]'
check "... a file that is yours to edit now" '[[ "$(save TASK.md "$PHASH" "x")" == 409 && "$(save meta "$PHASH" "x")" == 409 ]] && grep -q "not yours to edit now" "$T/body"'
check "... and the version you were shown" '[[ "$(save PLAN.md 0000 "x")" == 409 ]] && grep -q "changed since" "$T/body"'
check "a paired browser saves PLAN.md, recorded as yours" \
  '[[ "$(save PLAN.md "$PHASH" "## Files\\n- \`a.txt\`\\n\\nedited by hand\\n")" == 200 ]] && grep -q "edited by hand" "$T/runs/PAGE/PLAN.md" && tail -1 "$T/runs/PAGE/steps.tsv" | grep -q "edit-plan.*pass.*paired browser"'
check "... and the run still waits for you to approve it" '! [[ -e $T/runs/PAGE/approved/plan ]] && get -b "$JAR" "$URL/run/PAGE" >/dev/null && grep -q "data-action=\"approve\"" "$T/body"'
check "... where the run key is typed in the page, not in a browser dialog" 'grep -q "id=\"approve-key\"" "$T/body"'
check "a long ticket fits in a POST (up to what New run takes)" \
  '[[ "$(act /new "{\"key\":\"LONG\",\"folder\":\"$T/repo\",\"action\":\"do\",\"workflow\":\"quick\",\"text\":\"$(head -c 40000 /dev/zero | tr "\\0" a)\"}")" == 200 ]]'
echo "- one more step" >>"$T/runs/PAGE/PLAN.md"
check "... and only the PLAN.md you saw: one changed since is refused" \
  '[[ "$(act /run/PAGE/approve "{\"gate\":\"plan\",\"key\":\"PAGE\",\"hash\":\"$HASH\"}")" == 409 ]] && grep -q "changed since" "$T/body" && [[ ! -e $T/runs/PAGE/approved/plan ]]'
get -b "$JAR" "$URL/run/PAGE" >/dev/null
HASH="$(sed -n 's/.*data-gate="plan" data-hash="\([0-9a-f]*\)".*/\1/p' "$T/body")"
check "a paired browser approves the plan, recorded as a person's" \
  '[[ "$(act /run/PAGE/approve "{\"gate\":\"plan\",\"key\":\"PAGE\",\"hash\":\"$HASH\"}")" == 200 ]] && [[ -f $T/runs/PAGE/approved/plan ]] && tail -1 "$T/runs/PAGE/steps.tsv" | grep -q "approve-plan.*pass.*paired browser"'
get -b "$JAR" "$URL/run/PAGE" >/dev/null
check "then it offers to run the next steps" 'grep -q "data-action=\"run\"" "$T/body"'
check "Run starts rei-relay run" '[[ "$(act /run/PAGE/run "{}")" == 200 ]]'
for _ in $(seq 100); do get -b "$JAR" "$URL/run/PAGE" >/dev/null; grep -q "is running" "$T/body" || break; sleep 0.2; done
check "... which runs the steps, its output in logs/run.log" \
  'grep -q "implement" "$T/runs/PAGE/steps.tsv" && grep -q "rei-relay: implement -> pass" "$T/runs/PAGE/logs/run.log"'
get -b "$JAR" "$URL/run/PAGE" >/dev/null
check "each stage links to its panel: the command for a terminal, and the button to run it again and go on" \
  'grep -q "href=\"#stage-verify\"" "$T/body" && grep -q "rei-relay run PAGE --from verify" "$T/body" && grep -q "data-action=\"redo\" data-step=\"verify\"" "$T/body"'
check "... never for intake, from a page either" \
  '[[ "$(act /run/PAGE/run "{\"from\":\"intake\"}")" == 409 ]] && grep -q "TASK.md" "$T/body"'
before="$(lines PAGE)"
check "Run again from verify starts rei-relay run --from verify" '[[ "$(act /run/PAGE/run "{\"from\":\"verify\"}")" == 200 ]]'
for _ in $(seq 100); do get -b "$JAR" "$URL/run/PAGE" >/dev/null; grep -q "is running" "$T/body" || break; sleep 0.2; done
check "... which runs verify again, then on" \
  '[[ "$(cut -f2 "$T/runs/PAGE/steps.tsv" | tail -n +$((before + 1)) | head -1)" == verify ]] && grep -q "run PAGE --from verify\|verify -> " "$T/runs/PAGE/logs/run.log"'
get "$URL/" >/dev/null
check "the index offers an unpaired browser only the pairing box" 'grep -q "pair-code" "$T/body" && ! grep -q "nr-text" "$T/body"'
get -b "$JAR" "$URL/" >/dev/null
check "a paired browser gets the new-run form: the request, the folder, what to do" \
  'grep -q "id=\"nr-text\"" "$T/body" && grep -q "id=\"nr-folder\"" "$T/body" && grep -q "data-do=\"review\"" "$T/body" && grep -q "data-do=\"do\"" "$T/body" && grep -q "value=\"quick\"" "$T/body" && ! grep -q "<option value=\"review\"" "$T/body"'
check "... offering where you work first: your repos and their worktrees" \
  'grep -qF "data-path=\"$T/repo\"" "$T/body" && grep -q "data-path=\"[^\"]*someones-wt\"" "$T/body"'
nr() { act /new "{\"key\":\"$1\",\"folder\":\"$2\",\"action\":\"do\",\"workflow\":\"quick\",\"text\":\"$3\"}"; }
check "a new run from the page needs a paired browser" \
  '[[ "$(get -X POST "${J[@]}" -d "{\"key\":\"WEB0\",\"folder\":\"$T/repo\",\"action\":\"do\",\"text\":\"x\"}" "$URL/new")" == 401 ]] && ! "$RELAY" status WEB0 >/dev/null 2>&1'
check "... a folder in your home or one you work in, not any folder" '[[ "$(nr WEB1 /tmp "add a.txt")" == 409 ]] && grep -q "inside your home" "$T/body"'
check "... a key that is a name, not a path" '[[ "$(nr "..%2Fx" "$T/repo" "add a.txt")" == 409 && "$(nr "../x" "$T/repo" "add a.txt")" == 409 ]] && grep -q "run keys use" "$T/body"'
check "... and a request" '[[ "$(nr WEB1 "$T/repo" "  ")" == 409 ]] && grep -q "write the request" "$T/body"'
check "a paired browser has the agents do a request" \
  '[[ "$(nr WEB1 "$T/repo" "add a.txt, from the page")" == 200 ]] && grep -q "from the page" "$T/runs/WEB1/SOURCE.md" && grep -qx "WORKFLOW=quick" "$T/runs/WEB1/meta"'
get -b "$JAR" "$URL/run/WEB1" >/dev/null
check "... whose page offers to run it" 'grep -q "data-action=\"run\"" "$T/body"'
check "... and a key taken is refused" '[[ "$(nr WEB1 "$T/repo" "again")" == 409 ]] && grep -q "already exists" "$T/body"'
# The folder browser: where a person keeps their projects, under ~/www.
mkdir -p "$HOME/www/notyet" "$HOME/www/plain-folder" "$HOME/www/.hidden"
git -C "$HOME/www/notyet" init -q && git -C "$HOME/www/notyet" -c user.email=t@t -c user.name=t commit -q --allow-empty -m init
fo() { act /folder "{\"path\":\"$1\"}"; }
check "the folder browser needs a paired browser" \
  '[[ "$(get -X POST "${J[@]}" -d "{\"path\":\"~/www\"}" "$URL/folder")" == 401 ]]'
check "... lists a folder's folders, saying which are git repos, hidden ones left out" \
  '[[ "$(fo "~/www")" == 200 ]] && grep -qF "{\"name\":\"notyet\",\"path\":\"$HOME/www/notyet\",\"git\":true}" "$T/body" && grep -qF "{\"name\":\"plain-folder\",\"path\":\"$HOME/www/plain-folder\",\"git\":false}" "$T/body" && ! grep -q "hidden" "$T/body"'
check "... stays inside your home" '[[ "$(fo "/tmp")" == 409 && "$(fo "~/../..")" == 409 ]] && grep -q "inside your home" "$T/body"'
echo "draft" >"$HOME/www/notyet/draft.txt"
check "... says what work a git folder holds" \
  '[[ "$(fo "~/www/notyet")" == 200 ]] && grep -q "\"repoName\":\"notyet\"" "$T/body" && grep -q "\"commits\":0" "$T/body" && grep -q "\"uncommitted\":1" "$T/body"'
rm "$HOME/www/notyet/draft.txt"
check "... and that a plain folder holds none" '[[ "$(fo "~/www/plain-folder")" == 200 ]] && ! grep -q "\"work\"" "$T/body"'
# Choose: serve opens the system's own folder window. A fake one here answers with what $T/pick holds,
# or as a cancelled window when there is no such file.
# Never the real one: it would open a window on the screen of whoever runs these checks.
for picker in osascript zenity powershell; do
  printf '#!/usr/bin/env bash\n[[ -f "%s" ]] || exit 1\ncat "%s"\n' "$T/pick" "$T/pick" >"$T/pickbin/$picker"; chmod +x "$T/pickbin/$picker"
done
check "the form offers the system's folder window" 'get -b "$JAR" "$URL/" >/dev/null && grep -q "data-action=\"choose\"" "$T/body"'
check "... which needs a paired browser" '[[ "$(get -X POST "${J[@]}" -d "{}" "$URL/choose")" == 401 ]]'
echo "$HOME/www/notyet/" >"$T/pick"
check "... and answers with the folder picked there" '[[ "$(act /choose "{}")" == 200 ]] && grep -qF "{\"message\":\"$HOME/www/notyet\"}" "$T/body"'
rm "$T/pick"
check "... or with nothing, when the window was cancelled" '[[ "$(act /choose "{}")" == 200 ]] && grep -qF "{\"message\":\"\"}" "$T/body"'
check "a request done in a folder of your home, as the browser picks it" \
  '[[ "$(nr WEB2 "$HOME/www/notyet" "add a.txt")" == 200 ]] && grep -qx "REPO=$HOME/www/notyet" "$T/runs/WEB2/meta"'
check "a request with no run name says to name it, in plain words" \
  '[[ "$(nr "" "$HOME/www/notyet" "add a.txt")" == 409 ]] && grep -q "name the run" "$T/body"'
check "... but not in a folder that isn't under git" '[[ "$(nr WEB3 "$HOME/www/plain-folder" "add a.txt")" == 409 ]] && grep -q "not under git" "$T/body"'
# Review what is done: the folder's commits and what isn't committed, from the page.
rv() { act /new "{\"key\":\"$1\",\"folder\":\"$2\",\"action\":\"review\",\"workflow\":\"\",\"text\":\"a.txt says more\"}"; }
WT="$(git -C "$T/repo" worktree list --porcelain | sed -n 's/^worktree //p' | grep 'someones-wt$')"
echo "more, from the page" >>"$T/someones-wt/a.txt"
check "a paired browser reviews what is done in a worktree: its commits and what isn't committed" \
  '[[ "$(rv WEBWK "$WT")" == 200 ]] && grep -qx "WORKFLOW=review" "$T/runs/WEBWK/meta" && grep -q "^WORKING=.*someones-wt$" "$T/runs/WEBWK/meta" && [[ "$(git -C "$T/repo" rev-parse "refs/rei-relay/WEBWK^")" == "$(git -C "$T/someones-wt" rev-parse HEAD)" ]]'
# Compare against: another branch than the main one, for a branch that grew from another.
rvb() { act /new "{\"key\":\"$1\",\"folder\":\"$2\",\"action\":\"review\",\"base\":\"$3\",\"text\":\"a.txt says more\"}"; }
check "... counting against the branch it is compared with, when the person picks one" \
  '[[ "$(act /folder "{\"path\":\"$WT\",\"base\":\"manual/a-txt\"}")" == 200 ]] && grep -q "\"base\":\"manual/a-txt\"" "$T/body" && grep -q "\"commits\":0" "$T/body" && grep -q "\"uncommitted\":1" "$T/body"'
check "... and reviewing against it" '[[ "$(rvb WEBBASE "$WT" manual/a-txt)" == 200 ]] && grep -qx "BASE=manual/a-txt" "$T/runs/WEBBASE/meta"'
check "... but not against a branch that isn't there" \
  '[[ "$(rvb WEBBAD "$WT" no-such-branch)" == 409 ]] && grep -q "no branch or commit named no-such-branch" "$T/body" && [[ "$(act /folder "{\"path\":\"$WT\",\"base\":\"no-such-branch\"}")" == 409 ]]'
git -C "$T/someones-wt" checkout -q -- a.txt
check "... and refuses a folder with nothing new to review" '[[ "$(rv WEBNONE "$HOME/www/notyet")" == 409 ]] && grep -q "nothing new" "$T/body"'
"$RELAY" new PAGE2 --repo "$T/repo" --text "add a.txt" --verify "test -f a.txt" >/dev/null 2>&1
"$RELAY" step PAGE2 intake >/dev/null
sleep 30 & HOLDER=$!
printf '%s\t%s\t%s\n' "$HOLDER" "2026-01-01T00:00:00Z" "rei-relay run" >"$T/runs/PAGE2/lock"
get -b "$JAR" "$URL/run/PAGE2" >/dev/null
check "a run moved from a terminal shows as busy in the page, with no Run button" \
  'grep -q "is moving" "$T/body" && ! grep -q "data-action=\"run\"" "$T/body"'
check "... and Run from the page is refused, saying who holds it" \
  '[[ "$(act /run/PAGE2/run "{}")" == 409 ]] && grep -q "PAGE2 is busy" "$T/body"'
NHASH="$(shasum "$T/runs/PAGE2/NOTES.md" | cut -d" " -f1)"
check "... and so is saving a document, while something moves the run" \
  '[[ "$(act /run/PAGE2/save "{\"file\":\"NOTES.md\",\"hash\":\"$NHASH\",\"text\":\"mine\"}")" == 409 ]] && grep -q "PAGE2 is busy" "$T/body" && ! grep -q "^mine" "$T/runs/PAGE2/NOTES.md"'
kill "$HOLDER"; wait "$HOLDER" 2>/dev/null || true
for _ in 1 2 3 4; do act /pair "{\"code\":\"AAAA-AAAA\"}" >/dev/null; done
check "five wrong codes lock pairing, even for the right code" '[[ "$(act /pair "{\"code\":\"$CODE\"}")" == 403 ]] && grep -q "too many wrong codes" "$T/body"'
kill $(lsof -tiTCP:"$PORT" -sTCP:LISTEN) 2>/dev/null || true

echo
[[ $failures -eq 0 ]] && echo "all passed" || { echo "$failures failed"; exit 1; }
