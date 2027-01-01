#!/usr/bin/env bash
# `make run` must pass a BBUI_* variable to the container only when the caller set it. A bare
# `docker run -e VAR` for an unset VAR removes VAR from the container, image default included.
# Reads the command line with `make -n`: nothing is built or run, docker is not needed.
set -euo pipefail

cd "$(dirname "$0")/../.."

# Every BBUI_* variable that has a default, read from the Dockerfile's ENV and from the server's
# DEMO_ENV, so a variable added there and forgotten in the Makefile's BBUI_VARS fails here.
config=server/http/configJson.ts
mapfile -t vars < <(
  {
    sed -nE 's/^(ENV)? +(BBUI_[A-Z_]+)=.*/\2/p' Dockerfile
    sed -nE '/^export const DEMO_ENV/,/^}/s/^ +(BBUI_[A-Z_]+):.*/\1/p' "$config"
  } | sort -u
)
# Ten in DEMO_ENV and BBUI_BASE_PATH: fewer means that one of the two is no longer read.
if [ "${#vars[@]}" -lt 11 ]; then
  echo "FAIL: ${#vars[@]} BBUI_* variables found in the Dockerfile's ENV and in DEMO_ENV ($config), not 11 or more" >&2
  exit 1
fi
# Its default is in the code of server/settings.ts, which neither of the two lists.
vars+=(BBUI_DEMO_LOGIN)
# MAKEFLAGS and friends too: run from `make check BBUI_X=...`, they would hand BBUI_X to the sub-make.
clean_env=(-u MAKEFLAGS -u MFLAGS -u MAKELEVEL)
for v in "${vars[@]}"; do clean_env+=(-u "$v"); done

status=0
fail() {
  echo "FAIL: $1" >&2
  echo "$2" | sed 's/^/  | /' >&2
  status=1
}

# 1. Nothing set: no BBUI_* flag at all, the defaults apply.
out=$(env "${clean_env[@]}" make -s -n run)
grep -q -- '-e BBUI_' <<< "$out" && fail "no BBUI_* variable set, yet make run passes one" "$out"

# 2. Set in the environment: passed; the others still left out.
out=$(env "${clean_env[@]}" BBUI_CLUSTER_NAME=zephyr make -s -n run)
grep -q -- '-e BBUI_CLUSTER_NAME' <<< "$out" || fail "BBUI_CLUSTER_NAME set in the environment, not passed" "$out"
grep -q -- '-e BBUI_GRAFANA_URL' <<< "$out" && fail "BBUI_GRAFANA_URL not set, yet passed" "$out"

# 3. Set on the make command line: make exports it to the recipe, so it is passed too.
out=$(env "${clean_env[@]}" make -s -n run BBUI_GRAFANA_URL=http://grafana:3000)
grep -q -- '-e BBUI_GRAFANA_URL' <<< "$out" || fail "BBUI_GRAFANA_URL set on the make command line, not passed" "$out"

# 4. Every variable that has a default can be overridden: set alone, it is passed.
for v in "${vars[@]}"; do
  out=$(env "${clean_env[@]}" "$v=x" make -s -n run)
  grep -q -- "-e $v\b" <<< "$out" || fail "$v has a default but make run does not pass it" "$out"
done

[ "$status" -eq 0 ] && echo "ok: make run passes only the BBUI_* variables that are set"
exit "$status"
