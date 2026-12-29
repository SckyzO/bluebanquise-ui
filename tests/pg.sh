#!/usr/bin/env bash
# Runs the PostgreSQL tests (server/db/pg/) in the dev image, against the oldest PostgreSQL BBUI
# supports and a recent one, on a private docker network: no host port is used. The servers keep their
# data in memory, and everything is removed on exit, stopped or not. `make test-pg` runs it under the
# machine lock. The exit status is the tests'. Usage: tests/pg.sh
set -euo pipefail

cd "$(dirname "$0")/.."
. tests/teardown.sh
. tests/postgres.sh

run_id="bbui-pg-$$"
network="$run_id"
old="$run_id-15"
recent="$run_id-18"

remove() {
  docker rm -f "$run_id-vitest" "$old" "$recent" > /dev/null 2>&1 || true
}
cleanup() {
  end_child remove
  remove
  docker network rm "$network" > /dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create --label "$E2E_LABEL" "$network" > /dev/null
start_postgres "$old" /var/lib/postgresql/data "$POSTGRES_15"
start_postgres "$recent" /var/lib/postgresql "$POSTGRES_18"
postgres_ready "$old"
postgres_ready "$recent"

# localhost has two IPv4 addresses there: when both refuse, Node gives an error with no message.
spawn docker run --rm --network "$network" --name "$run_id-vitest" --label "$E2E_LABEL" \
  --add-host localhost:127.0.0.2 \
  -u "$(id -u):$(id -g)" -e HOME=/home/node \
  -v "$PWD:/workspace" -v "$PWD/.git:/workspace/.git:ro" -w /workspace \
  -e BBUI_TEST_PG="$(postgres_url "$old") $(postgres_url "$recent")" \
  bluebanquise-ui-dev:latest pnpm vitest run --config server/db/pg/vitest.config.ts
