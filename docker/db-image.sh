#!/usr/bin/env bash
# Checks the runtime image in live mode with a database, SQLite then PostgreSQL, on a private docker
# network: no host port is used. The image runs as uid 1000, which may not be this script's: the
# script reads none of the files the server writes, and their directories are open to all, so that it
# can remove them. Everything it starts is removed on exit, success or not.
# Usage: docker/db-image.sh <image>
set -euo pipefail

cd "$(dirname "$0")/.."
. tests/teardown.sh
. tests/postgres.sh

image="${1:?usage: db-image.sh <image>}"
run_id="bbui-db-$$"
network="$run_id"
postgres="$run_id-postgres"
hash="$run_id-hash"
absent="$run_id-absent"
bare="$run_id-bare"
lite="$run_id-sqlite"
first="$run_id-first"
second="$run_id-second"
pg="$run_id-pg"
data=/var/lib/bluebanquise-ui
work=$(mktemp -d)

remove() {
  docker rm -f "$hash" "$absent" "$bare" "$lite" "$first" "$second" "$pg" "$postgres" > /dev/null 2>&1 || true
}
cleanup() {
  end_child remove
  remove
  docker network rm "$network" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

fail() { # message, container whose log tells more
  if [ "$#" -gt 1 ]; then docker logs "$2" >&2 || true; fi
  echo "db-image: $1" >&2
  exit 1
}

create() { # name, extra docker create args...
  local name="$1"
  shift
  docker create --name "$name" --label "$E2E_LABEL" --network "$network" --read-only --tmpfs /tmp \
    -e BBUI_MODE=live -v "$PWD/lab/users:/etc/bluebanquise/webui:ro" "$@" "$image" > /dev/null
}

data_dir() { # name
  mkdir "$work/$1"
  chmod 777 "$work/$1"
}

# The image has no curl: the container's own node asks, as a viewer of lab/users.
ask() { # container, path; prints the status, a space and the body
  docker exec "$1" node -e '
    const headers = { authorization: `Basic ${btoa("akim:akim-lab")}` };
    fetch(`http://127.0.0.1:8080${process.argv[1]}`, { headers })
      .then(async (r) => process.stdout.write(`${r.status} ${await r.text()}`))' "$2"
}

ready() { # container
  local answer=
  for _ in $(seq 1 60); do
    answer=$(ask "$1" /readyz 2> /dev/null) || true
    [ "$answer" = '200 ok' ] && return 0
    sleep 0.5
  done
  fail "$1 did not become ready, /readyz last said: $answer" "$1"
}

check_answer() { # container, path, what the answer holds
  local answer
  answer=$(ask "$1" "$2")
  case "$answer" in
    '200 '*"$3"*) ;;
    *) fail "$2 does not answer 200 with $3: $answer" "$1" ;;
  esac
}

logged() { # container, text
  local logs
  logs=$(docker logs "$1" 2>&1)
  grep -qF -- "$2" <<< "$logs"
}

check_refusal() { # container, text of its log
  for _ in $(seq 1 60); do
    [ "$(docker inspect -f '{{.State.Status}}' "$1")" = exited ] && break
    sleep 0.5
  done
  local state
  state=$(docker inspect -f '{{.State.Status}} {{.State.ExitCode}}' "$1")
  [ "$state" = 'exited 1' ] || fail "$1 is '$state', not 'exited 1'" "$1"
  logged "$1" "$2" || fail "$1 does not say: $2" "$1"
}

# The grace period is over the limit, so that a slow stop fails as such and not as a kill.
check_stop() { # container, label
  local started took code
  started=$(date +%s%3N)
  docker stop -t 10 "$1" > /dev/null
  took=$(($(date +%s%3N) - started))
  code=$(docker inspect -f '{{.State.ExitCode}}' "$1")
  if [ "$code" != 0 ] || [ "$took" -ge 5000 ]; then
    fail "$2: docker stop gave exit code $code after $took ms, not 0 in under 5 s" "$1"
  fi
}

check_mode() { # file of the data directory
  local mode
  mode=$(docker exec "$lite" stat -c %a "$data/$1")
  [ "$mode" = 600 ] || fail "$1 has mode $mode, not 600: others could read people's notes"
}

docker network create "$network" > /dev/null
start_postgres "$postgres" /var/lib/postgresql "$POSTGRES_18" # it sets itself up during the first checks

# hash-password reads a pipe. In the background, stdin would be /dev/null: the pipe is made inside.
# shellcheck disable=SC2016 # Expanded by the inner shell.
spawn bash -c 'exec "$@" < <(printf "pw\n")' - \
  docker run --rm -i --name "$hash" --label "$E2E_LABEL" --network none "$image" hash-password \
  > "$work/hash"
grep -q '^scrypt:32768:8:1\$' "$work/hash" || fail "hash-password printed: $(cat "$work/hash")"

# The image has no data directory: with one, a container with no mount would start, and keep its data
# in a layer that the next upgrade removes. The read-only containers below would not show it.
spawn docker run --rm --name "$absent" --label "$E2E_LABEL" --network none --entrypoint test "$image" \
  ! -e "$data" || fail "$data is in the image, or could not be looked for"

# No data directory: the server says what to mount.
create "$bare"
docker start "$bare" > /dev/null
check_refusal "$bare" "Mount a directory that uid 1000 can write at $data"

data_dir one
create "$lite" -v "$work/one:$data"
docker start "$lite" > /dev/null
ready "$lite"
check_answer "$lite" /api/v1/status '"schema":1,"engine":"sqlite"'
check_mode bbui.db

backup() { docker exec "$lite" node /app/dist-server/bbui.js backup "$data/b.db" 2>&1; }
said=$(backup) || fail "the backup failed: $said"
check_mode b.db
if said=$(backup); then fail "a second backup wrote over the first: $said"; fi
grep -qF "$data/b.db already exists" <<< "$said" || fail "the second backup failed for another reason: $said"

docker restart "$lite" > /dev/null
ready "$lite"
logged "$lite" ', SQLite database at schema 1' || fail "the restart did not find the database" "$lite"

# What a newer image leaves behind. This one still serves: it reads the schema when it starts.
docker exec "$lite" node -e '
  const { DatabaseSync } = require("node:sqlite");
  const insert = "INSERT INTO schema_migrations VALUES (999, ?, 0, ?)";
  new DatabaseSync(process.argv[1]).prepare(insert).run("later", "99.0.0");
' "$data/bbui.db"
check_stop "$lite" "on SQLite"
docker start "$lite" > /dev/null
check_refusal "$lite" 'run a newer image'

# Two starts at once on one new directory: one creates the database, the other finds it.
data_dir two
create "$first" -v "$work/two:$data"
create "$second" -v "$work/two:$data"
docker start "$first" > /dev/null &
starting=$!
docker start "$second" > /dev/null
wait "$starting"
ready "$first"
ready "$second"
created=0
for name in "$first" "$second"; do
  if logged "$name" 'new SQLite database'; then created=$((created + 1)); fi
done
if [ "$created" != 1 ]; then
  docker logs "$first" >&2
  fail "$created of two starts at once created the database, not 1" "$second"
fi

# PostgreSQL: `pg` works from the bundle, and so does the repository's SQL.
postgres_ready "$postgres"
postgres_url "$postgres" > "$work/url"
chmod 644 "$work/url"
create "$pg" -v "$work/url:/run/secrets/url:ro" -e BBUI_DATABASE_URL_FILE=/run/secrets/url
docker start "$pg" > /dev/null
ready "$pg"
check_answer "$pg" /api/v1/status '"schema":1,"engine":"postgresql"'
check_answer "$pg" /api/v1/me '"last_visit":null'

# A frozen server closes no connection. Nobody asks BBUI anything here: an answer under way may take 5 s.
docker pause "$postgres" > /dev/null
check_stop "$pg" "on a PostgreSQL that is frozen"

echo "ok: the image starts, serves, backs up and stops with its database, on SQLite and on PostgreSQL"
