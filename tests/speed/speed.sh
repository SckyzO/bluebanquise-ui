#!/usr/bin/env bash
# One part of `make measure-speed`: the runtime image in live mode, in front of a site that a process
# plays (site.ts), one pair for each size, on a private docker network, and the runner that measures
# them (run.ts). make runs it under the machine lock, held for this part alone: nothing in here takes
# the lock again. Everything it starts is removed on exit, success or not.
# Usage: tests/speed/speed.sh <image> <part> [<size>]
set -euo pipefail

image="${1:?usage: speed.sh <image> <part> [<size>]}"
part="${2:?usage: speed.sh <image> <part> [<size>]}"
sizes="${3:-488 10000}"
cd "$(dirname "$0")/../.."
. tests/teardown.sh
. tests/runtime.sh
results_folder SPEED_RESULTS test-results/speed
# The runner sees this worktree alone.
against="${AGAINST:-}"
case "/$against/" in //?* | */../*) outside=1 ;; *) outside= ;; esac
if [ -n "$against" ] && { [ -n "$outside" ] || [ ! -d "$against" ]; }; then
  echo "speed: AGAINST must be the folder of a kept run, relative to this worktree and in it, not $against" >&2
  exit 1
fi

node_image=bluebanquise-ui-dev:latest
bundle=dist-lab/speed
run_id="bbui-speed-$$"
network="$run_id"

remove() {
  # shellcheck disable=SC2046 # One id per word.
  docker rm -f $(docker ps -aq --filter "name=^$run_id-") > /dev/null 2>&1 || true
}
cleanup() {
  end_child remove
  remove
  docker network rm "$network" > /dev/null 2>&1 || true
}
trap cleanup EXIT

containers=$(docker ps -q | wc -l)
commit=$(git rev-parse --short HEAD)
[ -z "$(git status --porcelain)" ] || commit="$commit, changed"

spawn docker run --rm --name "$run_id-bundle" --label "$E2E_LABEL" --network none \
  -u "$(id -u):$(id -g)" -e HOME=/home/node -v "$PWD:/workspace" -w /workspace \
  "$node_image" pnpm exec vite build --config tests/speed/vite.config.ts --logLevel warn

docker network create --label "$E2E_LABEL" "$network" > /dev/null

serve() { # size
  local site="site-$1" bbui="bbui-$1" worker=()
  # The worker's account: the other parts run without it, so that BBUI has nothing of its own to do.
  [ "$part" != worker ] || worker=(-e BBUI_SERVICE_PASSWORD_FILE=/etc/bluebanquise/webui/bbui.password)
  docker run -d --name "$run_id-$site" --label "$E2E_LABEL" --network "$network" --network-alias "$site" \
    --read-only -v "$PWD/$bundle:/speed:ro" -e SPEED_SIZE="$1" -e SPEED_BBUI="http://$bbui:8080" \
    "$node_image" node /speed/site.js > /dev/null
  # No health check: it starts a Node process every 10 s beside what is measured.
  docker run -d --name "$run_id-$bbui" --label "$E2E_LABEL" --network "$network" --network-alias "$bbui" \
    --no-healthcheck --read-only --tmpfs /tmp --tmpfs /var/lib/bluebanquise-ui:mode=1777 \
    -v "$PWD/lab/users:/etc/bluebanquise/webui:ro" -v "$PWD/lab/config/bbui:/etc/bluebanquise-ui:ro" \
    -e BBUI_MODE=live -e BBUI_BASE_PATH=/webui/bbui/ -e BBUI_CLUSTER_NAME=speed \
    -e BBUI_TRUSTED_PROXY=0.0.0.0/0 -e BBUI_PACKS_URL="http://$site:8000/webui" \
    -e BBUI_ALERTMANAGER_API="http://$site:8000/tools/alertmanager" \
    -e BBUI_PROMETHEUS_API="http://$site:8000/tools/prometheus" \
    -e BBUI_LOKI_API="http://$site:8000/tools/loki" \
    -e BBUI_SLURMRESTD_API="http://$site:8000/tools/slurmrestd" \
    -e BBUI_SLURMRESTD_USER=bbui-reader \
    -e BBUI_SLURMRESTD_TOKEN_FILE=/etc/bluebanquise/webui/slurmrestd.token \
    "${worker[@]}" "$image" > /dev/null
}

measure() { # sizes, docker run arguments...
  local asked="$1"
  shift
  spawn docker run --rm --name "$run_id-runner" --label "$E2E_LABEL" --network "$network" \
    -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/workspace" -v "$PWD/.git:/workspace/.git:ro" \
    -w /workspace -e SPEED_PART="$part" -e SPEED_SIZES="$asked" -e SPEED_RESULTS="$results" \
    -e SPEED_AGAINST="$against" -e SPEED_COMMIT="$commit" -e SPEED_CONTAINERS="$containers" \
    "$@" "$playwright" node "$bundle/run.js"
}

case "$part" in
  server | worker)
    # One size after the other: the runner sees the processes of one container.
    for size in $sizes; do
      serve "$size"
      measure "$size" --pid "container:$run_id-bbui-$size"
      remove
    done
    ;;
  *)
    for size in $sizes; do serve "$size"; done
    measure "$sizes"
    ;;
esac
