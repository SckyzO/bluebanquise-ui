#!/usr/bin/env bash
# Runs the PostgreSQL tests (server/db/pg/) in the dev image, against the oldest PostgreSQL BBUI
# supports and a recent one, on a private docker network: no host port is used. The servers keep their
# data in memory, and everything is removed on exit, stopped or not. `make test-pg` runs it under the
# machine lock. The exit status is the tests'. Usage: tests/pg.sh
set -euo pipefail

cd "$(dirname "$0")/.."
. tests/teardown.sh

run_id="bbui-pg-$$"
network="$run_id"
old="$run_id-15"
recent="$run_id-18"
password=test-pg

remove() {
  docker rm -f "$run_id-vitest" "$old" "$recent" > /dev/null 2>&1 || true
}
cleanup() {
  end_child remove
  remove
  docker network rm "$network" > /dev/null 2>&1 || true
}
trap cleanup EXIT

start() { # name, the image's volume, image
  docker run -d --name "$1" --label "$E2E_LABEL" --network "$network" --tmpfs "$2" \
    -e POSTGRES_PASSWORD="$password" "$3" > /dev/null
}

# Over TCP: the socket already answers while the image sets the database up.
ready() { # name
  for _ in $(seq 1 60); do
    docker exec "$1" pg_isready -q -h 127.0.0.1 && return 0
    sleep 0.5
  done
  docker logs "$1" >&2
  echo "$1 did not become ready" >&2
  return 1
}

docker network create "$network" > /dev/null
start "$old" /var/lib/postgresql/data \
  postgres:15.20-alpine@sha256:9b8a3e9df409af98166c2faa940273f65a7a09fe4d5639c12027106aaaf3f8c1
start "$recent" /var/lib/postgresql \
  postgres:18.6-alpine@sha256:9ba53c7d41ea093baf5c1ba635ba5434c4f979880527d49bb7d9237d3193085b
ready "$old"
ready "$recent"

url() { echo "postgresql://postgres:$password@$1:5432/postgres"; }
# localhost has two IPv4 addresses there: when both refuse, Node gives an error with no message.
spawn docker run --rm --network "$network" --name "$run_id-vitest" --label "$E2E_LABEL" \
  --add-host localhost:127.0.0.2 \
  -u "$(id -u):$(id -g)" -e HOME=/home/node \
  -v "$PWD:/workspace" -v "$PWD/.git:/workspace/.git:ro" -w /workspace \
  -e BBUI_TEST_PG="$(url "$old") $(url "$recent")" \
  bluebanquise-ui-dev:latest pnpm vitest run --config server/db/pg/vitest.config.ts
