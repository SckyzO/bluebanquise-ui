#!/usr/bin/env bash
# Proves that a change leaves every page as it was: builds the runtime image of a base ref and the
# one of the working tree, pictures the pages of tests/screens/screens.spec.ts on the base, then
# compares the working tree's pages with those pictures and fails on any pixel that differs.
# `make test-screens` runs it under the machine lock, held once for both builds and both runs:
# nothing in here takes the lock again. Everything it starts is removed on exit, success or not.
# Usage: tests/screens/screens.sh <base ref> <tag prefix>
set -euo pipefail

base="${1:?usage: screens.sh <base ref> <tag prefix>}"
prefix="${2:?usage: screens.sh <base ref> <tag prefix>}"
cd "$(dirname "$0")/../.."
# A folder under test-results/, which the Playwright container sees and git ignores: tests/make/
# e2e-lock.sh points it at another one, so that make check leaves the last run's pictures alone.
# The script empties it, so anything else (., /, src, a path with ..) is refused.
results="${SCREENS_RESULTS:-test-results/screens}"
case "$results" in
  test-results/?*) ;;
  *) results= ;;
esac
case "/$results/" in
  */../* | */./* | *//*) results= ;;
esac
if [ -z "$results" ]; then
  echo "screens: SCREENS_RESULTS must be a folder under test-results/, without . or .., not '${SCREENS_RESULTS:-}'" >&2
  exit 1
fi

sha=$(git rev-parse --verify --quiet "$base^{commit}") || {
  echo "screens: '$base' names no commit here (git fetch first, or pass SCREENS_BASE=<ref>)" >&2
  exit 1
}
# The Playwright image of make test-e2e, from its one pin.
playwright=$(sed -n 's/^ *image: \(mcr\.microsoft\.com\/playwright:[^ ]*\)$/\1/p' docker-compose.yml)
if [ -z "$playwright" ]; then
  echo "screens: no Playwright image in docker-compose.yml" >&2
  exit 1
fi

base_image="$prefix-screens-base"
head_image="$prefix-screens-head"
run_id="bbui-screens-$$"
network="$run_id"
src=$(mktemp -d)

. tests/teardown.sh

remove() {
  docker rm -f "$run_id-playwright" "$run_id-base" "$run_id-head" > /dev/null 2>&1 || true
}
cleanup() {
  end_child remove
  remove
  docker network rm "$network" > /dev/null 2>&1 || true
  docker image rm "$base_image" "$head_image" > /dev/null 2>&1 || true
  rm -rf "$src"
}
trap cleanup EXIT

# The base's own tree, from git (its .dockerignore included), and the working tree as make image
# builds it, uncommitted changes included.
git archive "$sha" | tar -x -C "$src"
spawn docker build -t "$base_image" "$src"
spawn docker build -t "$head_image" .

docker network create "$network" > /dev/null
start() { # name, image
  docker run -d --name "$1" --label "$E2E_LABEL" --network "$network" --read-only --tmpfs /tmp "$2" > /dev/null
  for _ in $(seq 1 30); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$1")" = healthy ] && return 0
    sleep 1
  done
  docker logs "$1" >&2
  echo "screens: $1 did not become healthy" >&2
  return 1
}
start "$run_id-base" "$base_image"
start "$run_id-head" "$head_image"

picture() { # side (base or head), server, playwright test arguments...
  local side="$1" server="$2"
  shift 2
  spawn docker run --rm --network "$network" --name "$run_id-playwright" --label "$E2E_LABEL" \
    -u "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$PWD:/workspace" -v "$PWD/.git:/workspace/.git:ro" -w /workspace \
    -e PLAYWRIGHT_BASE_URL="http://$server:8080" -e SCREENS_SIDE="$side" -e SCREENS_RESULTS="$results" \
    "$playwright" node_modules/.bin/playwright test --config tests/screens/playwright.config.ts "$@"
}

rm -rf "$results"
echo "screens: picturing the pages of $(git log --oneline -1 "$sha")"
if ! picture base "$run_id-base" --update-snapshots=all; then
  echo "screens: the pages of $base could not all be pictured (see above)" >&2
  exit 1
fi
echo "screens: comparing the working tree's pages with them"
if ! picture head "$run_id-head" --update-snapshots=none; then
  echo "screens: the working tree changes what a page shows: the pictures are in $results/run (expected, actual, diff)" >&2
  exit 1
fi
echo "screens: every page is the same as on $base, pixel for pixel"
