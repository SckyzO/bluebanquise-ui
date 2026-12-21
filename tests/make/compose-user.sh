#!/usr/bin/env bash
# Every service of docker-compose.yml runs as `${UID:-1000}:${GID:-1000}`. make exports UID and
# GID, but a `docker compose run` outside make leaves them empty: with a bare `${UID}:${GID}` the
# container then runs as root and leaves root-owned files in the bind-mounted tree (test-results/
# among them), and the next `make test-e2e` fails with EACCES. Reads the file: docker is not needed.
set -euo pipefail

cd "$(dirname "$0")/../.."

expected="user: '\${UID:-1000}:\${GID:-1000}'"
status=0
fail() {
  echo "FAIL: $1" >&2
  echo "$2" | sed 's/^/  | /' >&2
  status=1
}

# The services, and the user line of each, read from the file so a service added later is checked too.
mapfile -t services < <(awk '/^services:/ { on = 1; next } /^[^ #]/ { on = 0 } on && /^  [a-zA-Z0-9_-]+:/ { sub(/:.*/, ""); sub(/^ +/, ""); print }' docker-compose.yml)
if [ "${#services[@]}" -eq 0 ]; then
  echo "FAIL: no service found in docker-compose.yml" >&2
  exit 1
fi

for s in "${services[@]}"; do
  line=$(awk -v s="$s" '$0 ~ "^  " s ":" { on = 1; next } /^  [a-zA-Z0-9_-]+:/ || /^[^ #]/ { on = 0 } on && /^    user:/ { sub(/^ +/, ""); print }' docker-compose.yml)
  [ "$line" = "$expected" ] || fail "service $s does not run as $expected" "${line:-(no user line)}"
done

[ "$status" -eq 0 ] && echo "ok: every compose service runs as the user, 1000:1000 when UID and GID are unset"
exit "$status"
