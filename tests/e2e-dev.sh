#!/usr/bin/env bash
# Runs the Playwright suite against the dev server, both started by docker compose, and removes them
# on exit, stopped or not. The server's host port is left to Docker (DEV_PORT=0), so a port 5173
# taken by another project does not matter: Playwright reaches it as http://bluebanquise-ui:5173.
# `make test-e2e` runs it under the machine lock. The exit status is the tests'.
# Usage: tests/e2e-dev.sh
set -euo pipefail

cd "$(dirname "$0")/.."
. tests/teardown.sh
# docker-compose.yml labels the containers with it. `make dev` leaves it unset: its server is nobody's
# leftover.
export E2E_RUN_LOCK="${E2E_LOCK:-}"

# --remove-orphans: without it, down leaves the container of a compose run that was stopped. No grace
# period: nothing here has a state to save, and a stopped run may not have ten seconds left.
down() { docker compose --profile e2e down --remove-orphans --timeout 0; }
cleanup() {
  end_child down
  down || echo "test-e2e: could not remove its containers (docker compose --profile e2e ps -a)" >&2
}
trap cleanup EXIT

spawn env DEV_PORT=0 docker compose run --rm playwright node_modules/.bin/playwright test
