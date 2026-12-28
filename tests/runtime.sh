#!/usr/bin/env bash
# Sourced after tests/teardown.sh by the scripts that take pictures of the runtime image
# (tests/screens/screens.sh, tests/pictures/pictures.sh): starts the image and runs Playwright in
# front of it, on the script's private network, $network. The script names its containers after
# $run_id and removes them, and says what goes wrong under its own name.
script=$(basename "$0" .sh)

# The Playwright image of make test-e2e, from its one pin.
playwright=$(sed -n 's/^ *image: \(mcr\.microsoft\.com\/playwright:[^ ]*\)$/\1/p' docker-compose.yml)
if [ -z "$playwright" ]; then
  echo "$script: no Playwright image in docker-compose.yml" >&2
  exit 1
fi

start() { # name, image
  docker run -d --name "$1" --label "$E2E_LABEL" --network "$network" --read-only --tmpfs /tmp "$2" > /dev/null
  for _ in $(seq 1 30); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' "$1")" = healthy ] && return 0
    sleep 1
  done
  docker logs "$1" >&2
  echo "$script: $1 did not become healthy" >&2
  return 1
}

browse() { # server, docker run arguments..., --, playwright test arguments...
  local server="$1" options=()
  shift
  while [ "$1" != -- ]; do
    options+=("$1")
    shift
  done
  shift
  spawn docker run --rm --network "$network" --name "$run_id-playwright" --label "$E2E_LABEL" \
    -u "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$PWD:/workspace" -v "$PWD/.git:/workspace/.git:ro" -w /workspace \
    -e PLAYWRIGHT_BASE_URL="http://$server:8080" "${options[@]}" \
    "$playwright" node_modules/.bin/playwright test "$@"
}
