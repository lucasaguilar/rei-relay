#!/usr/bin/env bash
# rei-relay demo: a scripted reviewer, no model. It writes the task, the plan and the audit a
# careful agent would, so the demo shows what rei-relay checks, not what a model happens to say.
set -euo pipefail
cat >/dev/null # the prompt: a script needs none
case "${RELAY_STEP:-}" in
  intake) cat <<'TASK' ;;
# DEMO: greet the world

STATUS: ready
SOURCE: text

## Goal
With no name, greet.sh greets the world.

## Acceptance criteria
- [ ] AC1: `bash greet.sh` prints `Hello, world!`
- [ ] AC2: `bash greet.sh Ana` still prints `Hello, Ana!`
- [ ] AC3: a test covers AC1

## Open questions
TASK
  plan) cat <<'PLAN' ;;
## Approach
Default the name to "world" in greet.sh, and add a test for it.

## Files
- `greet.sh`
- `tests/greet-default.test.sh`

## Steps
1. In greet.sh, use `${1:-world}` for the name.
2. Add tests/greet-default.test.sh: `bash greet.sh` with no name prints `Hello, world!`.
PLAN
  audit) cat <<'AUDIT' ;;
AC1: yes, tests/greet-default.test.sh runs greet.sh with no name and expects Hello, world!
AC2: yes, tests/greet-name.test.sh still passes
AC3: yes, tests/greet-default.test.sh, which verify proved fails without the change

Nothing outside the task or the plan.

VERDICT: pass
AUDIT
  *) echo "demo reviewer: nothing to do for step '${RELAY_STEP:-}'" >&2; exit 1 ;;
esac
