#!/usr/bin/env bash
# Sourced by the scripts that need a PostgreSQL (tests/pg.sh, docker/db-image.sh), after
# tests/teardown.sh: the pinned images, and how to start one on the script's private $network. A
# server keeps its data in memory and carries the run's label; the script removes it.
# shellcheck disable=SC2034 # Read by the scripts that source this file.
POSTGRES_15=postgres:15.20-alpine@sha256:9b8a3e9df409af98166c2faa940273f65a7a09fe4d5639c12027106aaaf3f8c1
POSTGRES_18=postgres:18.6-alpine@sha256:9ba53c7d41ea093baf5c1ba635ba5434c4f979880527d49bb7d9237d3193085b

postgres_password=test-pg

start_postgres() { # name, the image's volume, image
  docker run -d --name "$1" --label "$E2E_LABEL" --network "$network" --tmpfs "$2" \
    -e POSTGRES_PASSWORD="$postgres_password" "$3" > /dev/null
}

# Over TCP: the socket already answers while the image sets the database up.
postgres_ready() { # name
  for _ in $(seq 1 60); do
    docker exec "$1" pg_isready -q -h 127.0.0.1 && return 0
    sleep 0.5
  done
  docker logs "$1" >&2
  echo "$1 did not become ready" >&2
  return 1
}

postgres_url() { echo "postgresql://postgres:$postgres_password@$1:5432/postgres"; }
