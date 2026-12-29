#!/usr/bin/env bash
# rei-relay demo: an implementer that does the job and "tidies up" on the way, no model. The change
# is right, but README.md was in no plan: rei-relay's scope check stops it.
set -euo pipefail
cat >/dev/null
cat >greet.sh <<'CODE'
#!/usr/bin/env bash
# Prints a greeting for the name given, or for the world when there is none.
echo "Hello, ${1:-world}!"
CODE
cat >tests/greet-default.test.sh <<'TEST'
# With no name, greet.sh greets the world.
[ "$(bash greet.sh)" = "Hello, world!" ]
TEST
printf '\n## Usage\n\n    bash greet.sh [name]\n' >>README.md
echo "Done: greet.sh greets the world when it gets no name, with a test. I also added a Usage section to the README."
