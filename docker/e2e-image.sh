#!/usr/bin/env bash
# Checks the runtime image, then runs the Playwright suite against it, on a private docker network: no
# host port is used. A second container with a broken BBUI_CLUSTER_NAME proves the warning banner, a
# third runs under a base path, and two more read a mounted template, at the new and the legacy path.
# The image must carry the licenses of what it holds, and a Node without CVE-2026-143945.
# Everything it starts is removed on exit, success or not. Usage: docker/e2e-image.sh <image> [part]
# A part, 1/4 for the first quarter, runs that part of the Playwright tests, then stops the server they
# used, and leaves the other checks out. `check` runs every check and no Playwright test.
set -euo pipefail

. "$(dirname "$0")/../tests/teardown.sh"

image="${1:?usage: e2e-image.sh <image> [part]}"
part="${2:-}"
playwright="mcr.microsoft.com/playwright:v1.64.1-noble"
run_id="bbui-e2e-$$"
network="$run_id"
good="$run_id-good"
bad="$run_id-bad"
kpi="$run_id-kpi"
base="$run_id-base"
mounted="$run_id-mounted"
template_dir=$(mktemp -d)

remove() {
  docker rm -f "$run_id-playwright" "$good" "$bad" "$kpi" "$base" "$mounted" "$run_id-early" > /dev/null 2>&1 || true
}
cleanup() {
  end_child remove
  remove
  rm -rf "$template_dir"
  docker network rm "$network" > /dev/null 2>&1 || true
}
trap cleanup EXIT

start() { # name, extra docker run args...
  local name="$1"
  shift
  docker run -d --name "$name" --label "$E2E_LABEL" --network "$network" --read-only --tmpfs /tmp "$@" "$image" > /dev/null
  for _ in $(seq 1 30); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$name")" = healthy ] && return 0
    sleep 1
  done
  docker logs "$name" >&2
  echo "$name did not become healthy" >&2
  return 1
}

# The image has no wget: the container's own node asks.
fetch_in() { # container, url
  docker exec "$1" node -e 'fetch(process.argv[1]).then((r) => r.text()).then((t) => process.stdout.write(t))' "$2"
}

# GHCR links the package to the repository this label names, and the release workflow may push
# only to a package linked to this one. Without a label of its own, the image would carry no source label.
source_label=$(docker inspect -f '{{ index .Config.Labels "org.opencontainers.image.source" }}' "$image")
if [ "$source_label" != "https://github.com/SckyzO/bluebanquise-ui" ]; then
  echo "org.opencontainers.image.source is '$source_label', not this repository" >&2
  exit 1
fi

docker network create --label "$E2E_LABEL" "$network" > /dev/null
start "$good" -e BBUI_CLUSTER_NAME=zephyr
start "$base" -e BBUI_BASE_PATH=/webui/bbui/ -e BBUI_CLUSTER_NAME=quartz

check_served() {
  # In Node 26 before 26.15.1, JSON.parse corrupts the memory on some malformed documents, and
  # catching the error does not help (CVE-2026-143945): a digest moved back must not ship.
  local node
  node=$(docker exec "$good" node -p process.versions.node)
  if [[ "$node" == 26.* ]] && [ "$(printf '%s\n' 26.15.1 "$node" | sort -V | head -n 1)" != 26.15.1 ]; then
    echo "the image runs Node $node: CVE-2026-143945 needs 26.15.1 or later" >&2
    exit 1
  fi

  # The licenses travel with the copies: this repository's, Node's, and those of the packages in the
  # two bundles (tests/build/licenses.sh reads what they say). The page's are served too, since the
  # browser gets a copy of its code and fonts.
  for path in /app/LICENSE /usr/local/LICENSE /app/dist/licenses.txt /app/dist-server/licenses.txt; do
    if ! docker exec "$good" test -s "$path"; then
      echo "the image has no $path" >&2
      exit 1
    fi
  done
  if ! fetch_in "$base" http://127.0.0.1:8080/webui/bbui/licenses.txt | grep -c 'OFL-1\.1' > /dev/null; then
    echo "licenses.txt is not served with the fonts' licenses" >&2
    exit 1
  fi

  # The recipe of wiki/configure/index.md, for `kpis`: a template mounted at /etc/bluebanquise-ui, quotes escaped as \".
  # The expression must come back intact from /config.json, from the new path and from the legacy
  # one, which logs that it stops being read.
  expression='avg(gpu_util{job="dcgm"})'
  printf '%s' '{"clusterName":"${BBUI_CLUSTER_NAME}","kpis":{"gpuAllocated":"avg(gpu_util{job=\"dcgm\"})"}}' \
    > "$template_dir/config.json.template"
  chmod 644 "$template_dir/config.json.template"
  check_kpi() { # container
    local served got
    served=$(fetch_in "$1" http://127.0.0.1:8080/config.json)
    got=$(printf '%s' "$served" | sed -n 's/.*"gpuAllocated":"\(.*\)"}}$/\1/p' | sed 's/\\"/"/g')
    if [ "$got" != "$expression" ]; then
      echo "a mounted template did not give back the expression in $1: $served" >&2
      exit 1
    fi
  }
  start "$mounted" -v "$template_dir/config.json.template:/etc/bluebanquise-ui/config.json.template:ro"
  check_kpi "$mounted"
  logs=$(docker logs "$mounted" 2>&1)
  if grep -q 'stops being read' <<< "$logs"; then
    echo "the new template path logged the legacy warning" >&2
    exit 1
  fi
  start "$kpi" -v "$template_dir/config.json.template:/etc/nginx/templates/config.json.template:ro"
  check_kpi "$kpi"
  logs=$(docker logs "$kpi" 2>&1)
  if ! grep -q 'stops being read two releases from now' <<< "$logs"; then
    echo "the legacy template path did not log its warning" >&2
    exit 1
  fi

  # The preset the image ships: the template's nodeMapStyle key, rendered from BBUI_NODE_MAP_PRESET.
  served=$(fetch_in "$good" http://127.0.0.1:8080/config.json)
  case "$served" in
    *'"nodeMapStyle":{"preset":"bluebanquise"}'*) ;;
    *)
      echo "config.json does not carry the default node map style: $served" >&2
      exit 1
      ;;
  esac
}
[[ "$part" == */* ]] || check_served

if [ "$part" != check ]; then
  start "$bad" -e BBUI_CLUSTER_NAME='a"b'
  spawn docker run --rm --network "$network" --name "$run_id-playwright" --label "$E2E_LABEL" \
    -u "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$PWD:/workspace" -v "$PWD/.git:/workspace/.git:ro" -w /workspace \
    -e PLAYWRIGHT_BASE_URL="http://$good:8080" \
    -e BASE_PATH_URL="http://$base:8080/webui/bbui/" \
    -e BAD_CONFIG_URL="http://$bad:8080" \
    -e EXPECT_CLUSTER_NAME=zephyr \
    -e E2E_IMAGE=1 -e E2E_WORKERS \
    "$playwright" node_modules/.bin/playwright test ${part:+"--shard=$part"}
fi

# `docker stop` sends SIGTERM. The grace period is raised to 10 s so that a server which ignores
# the signal fails here (exit 137, or a slow stop) instead of passing on a short default grace.
check_stop() { # container, label
  local started took code
  started=$(date +%s)
  docker stop -t 10 "$1" > /dev/null
  took=$(($(date +%s) - started))
  code=$(docker inspect -f '{{.State.ExitCode}}' "$1")
  if [ "$code" != 0 ] || [ "$took" -ge 5 ]; then
    echo "$2: docker stop gave exit code $code after ${took}s: the server must exit 0 on SIGTERM, in under 5 s" >&2
    exit 1
  fi
}
check_stop "$good" "a running server"

check_early_stop() {
  # A SIGTERM while the server starts, before it listens, must stop it too. Its template is a pipe, so
  # that the start stops at a known point: `main` reads the template once server/bbui.ts has its
  # listeners up. /proc cannot tell that moment: Node catches SIGTERM itself before it runs any code,
  # and as PID 1 it then drops the signal.
  early="$run_id-early"
  pipe="$template_dir/pipe"
  mkfifo -m 644 "$pipe"
  docker run -d --name "$early" --label "$E2E_LABEL" --network "$network" --read-only --tmpfs /tmp \
    -v "$pipe:/etc/bluebanquise-ui/config.json.template:ro" "$image" > /dev/null
  # The pipe opens for writing once the server has it open for reading. The signal goes first, then
  # the template, which lets the start go on.
  # shellcheck disable=SC2016 # Expanded by the inner bash.
  if ! spawn timeout 30 bash -c 'exec 3> "$1" && docker kill -s TERM "$2" > /dev/null && cat "$3" >&3' \
    _ "$pipe" "$early" docker/config.json.template; then
    docker logs "$early" >&2
    echo "a starting server: it did not get as far as its template in 30 s, or SIGTERM broke its read" >&2
    exit 1
  fi
  if ! code=$(timeout 5 docker wait "$early") || [ "$code" != 0 ]; then
    docker logs "$early" >&2
    echo "a starting server: exit code ${code:-none after 5 s}: it must exit 0 on SIGTERM, in under 5 s" >&2
    exit 1
  fi
}
[[ "$part" == */* ]] || check_early_stop
