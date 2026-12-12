#!/usr/bin/env bash
# Runs the Playwright suite against the runtime image, on a private docker network: no host port
# is used. A second container with a broken BBUI_CLUSTER_NAME proves the warning banner.
# Everything it starts is removed on exit, success or not. Usage: docker/e2e-image.sh <image>
set -euo pipefail

image="${1:?usage: e2e-image.sh <image>}"
playwright="mcr.microsoft.com/playwright:v1.64.1-noble"
run_id="bbui-e2e-$$"
network="$run_id"
good="$run_id-good"
bad="$run_id-bad"

cleanup() {
  docker rm -f "$good" "$bad" > /dev/null 2>&1 || true
  docker network rm "$network" > /dev/null 2>&1 || true
}
trap cleanup EXIT

start() { # name, extra docker run args...
  local name="$1"
  shift
  docker run -d --name "$name" --network "$network" --read-only --tmpfs /tmp "$@" "$image" > /dev/null
  for _ in $(seq 1 30); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$name")" = healthy ] && return 0
    sleep 1
  done
  docker logs "$name" >&2
  echo "$name did not become healthy" >&2
  return 1
}

# GHCR links the package to the repository this label names, and the release workflow may push
# only to a package linked to this one. Without a label of its own, the image keeps nginx's.
source_label=$(docker inspect -f '{{ index .Config.Labels "org.opencontainers.image.source" }}' "$image")
if [ "$source_label" != "https://github.com/SckyzO/bluebanquise-ui" ]; then
  echo "org.opencontainers.image.source is '$source_label', not this repository" >&2
  exit 1
fi

docker network create "$network" > /dev/null
start "$good" -e BBUI_CLUSTER_NAME=zephyr
start "$bad" -e BBUI_CLUSTER_NAME='a"b'

docker run --rm --network "$network" \
  -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:/workspace" -v "$PWD/.git:/workspace/.git:ro" -w /workspace \
  -e PLAYWRIGHT_BASE_URL="http://$good:8080" \
  -e BAD_CONFIG_URL="http://$bad:8080" \
  -e EXPECT_CLUSTER_NAME=zephyr \
  "$playwright" node_modules/.bin/playwright test
