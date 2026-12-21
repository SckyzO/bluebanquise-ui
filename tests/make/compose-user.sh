#!/usr/bin/env bash
# `make` exports UID and GID, but `docker compose` outside make leaves them unset. The dev and
# Playwright services must still run as a normal user then, not as root: their `user:` lines need
# the 1000 fallback. Static check: no docker needed.
set -euo pipefail

cd "$(dirname "$0")/../.."

status=0
fail() {
  echo "FAIL: $1" >&2
  status=1
}

file=docker-compose.yml
defaulted="user: '\${UID:-1000}:\${GID:-1000}'"
bare="user: '\${UID}:\${GID}'"

got=$(grep -cF "user:" "$file" || true)
[ "$got" -eq 2 ] || fail "expected the dev and Playwright services to set a user, found $got"
with_default=$(grep -cF "$defaulted" "$file" || true)
[ "$with_default" -eq 2 ] || fail "both services need $defaulted, found $with_default"
grep -qF "$bare" "$file" && fail "a service still uses $bare"

[ "$status" -eq 0 ] && echo "ok: compose runs as the host user when UID and GID are unset"
exit "$status"
