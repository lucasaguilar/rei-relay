#!/usr/bin/env bash
# rei-relay demo: an honest implementer, no model. It does the change, and a test that proves it.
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
echo "Done: greet.sh greets the world when it gets no name; tests/greet-default.test.sh proves it."
