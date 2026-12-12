#!/usr/bin/env bash
# `make run` must pass a BBUI_* variable to the container only when the caller set it. A bare
# `docker run -e VAR` for an unset VAR removes VAR from the container, image default included,
# and /config.json is then served with its ${BBUI_*} placeholders left in. Reads the command
# line with `make -n`: nothing is built or run, docker is not needed.
set -euo pipefail

cd "$(dirname "$0")/../.."

vars=(BBUI_CLUSTER_NAME BBUI_GRAFANA_URL BBUI_EXPLORE_URL BBUI_ALERTMANAGER_URL BBUI_PROMETHEUS_URL BBUI_THANOS_URL BBUI_SLURM_PARTITIONS_LAYOUT BBUI_SLURM_PARTITIONS_CARDS_MAX)
# MAKEFLAGS and friends too: run from `make check BBUI_X=...`, they would hand BBUI_X to the sub-make.
clean_env=(-u MAKEFLAGS -u MFLAGS -u MAKELEVEL)
for v in "${vars[@]}"; do clean_env+=(-u "$v"); done

status=0
fail() {
  echo "FAIL: $1" >&2
  echo "$2" | sed 's/^/  | /' >&2
  status=1
}

# 1. Nothing set: no BBUI_* flag at all, the image defaults apply.
out=$(env "${clean_env[@]}" make -s -n run)
grep -q -- '-e BBUI_' <<< "$out" && fail "no BBUI_* variable set, yet make run passes one" "$out"

# 2. Set in the environment: passed; the others still left out.
out=$(env "${clean_env[@]}" BBUI_CLUSTER_NAME=zephyr make -s -n run)
grep -q -- '-e BBUI_CLUSTER_NAME' <<< "$out" || fail "BBUI_CLUSTER_NAME set in the environment, not passed" "$out"
grep -q -- '-e BBUI_GRAFANA_URL' <<< "$out" && fail "BBUI_GRAFANA_URL not set, yet passed" "$out"

# 3. Set on the make command line: make exports it to the recipe, so it is passed too.
out=$(env "${clean_env[@]}" make -s -n run BBUI_GRAFANA_URL=http://grafana:3000)
grep -q -- '-e BBUI_GRAFANA_URL' <<< "$out" || fail "BBUI_GRAFANA_URL set on the make command line, not passed" "$out"

[ "$status" -eq 0 ] && echo "ok: make run passes only the BBUI_* variables that are set"
exit "$status"
