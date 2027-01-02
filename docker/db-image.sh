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
certs="$run_id-certs"
packs="$run_id-packs"
older="$run_id-older"
removing="$run_id-removing"
old="$run_id-old"
trusting="$run_id-trusting"
wary="$run_id-wary"
pg="$run_id-pg"
data=/var/lib/bluebanquise-ui
work=$(mktemp -d)

remove() {
  docker rm -f "$hash" "$absent" "$bare" "$lite" "$first" "$second" "$certs" "$packs" "$older" \
    "$removing" "$old" "$trusting" "$wary" "$pg" "$postgres" > /dev/null 2>&1 || true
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
  create_no_tmp "$1" --tmpfs /tmp "${@:2}"
}

create_no_tmp() { # name, extra docker create args...: nothing can be written but what these mount
  local name="$1"
  shift
  docker create --name "$name" --label "$E2E_LABEL" --network "$network" --read-only \
    -e BBUI_MODE=live -v "$PWD/lab/users:/etc/bluebanquise/webui:ro" "$@" "$image" > /dev/null
}

data_dir() { # name
  mkdir "$work/$1"
  chmod 777 "$work/$1"
}

# The image has no curl: the container's own node asks, as a user of lab/users: akim, a viewer, unless
# another is named. With a body, it posts it.
ask() { # container, path, user, body; prints the status, a space and the body
  docker exec "$1" node -e '
    const [path, user, body] = process.argv.slice(1);
    const authorization = `Basic ${btoa(`${user}:${user}-lab`)}`;
    const headers = { authorization, "content-type": "application/json" };
    fetch(`http://127.0.0.1:8080${path}`, { headers, ...(body && { method: "POST", body }) })
      .then(async (r) => process.stdout.write(`${r.status} ${await r.text()}`))' "$2" "${3:-akim}" "${4:-}"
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

check_answer() { # container, path, what the answer holds, user
  local answer
  answer=$(ask "$1" "$2" "${4:-akim}")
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

note='Fan 3 noisy, to watch'
add_note() { ask "$1" /api/v1/notes jdoe "{\"hosts\":\"c017\",\"text\":\"$note\"}"; } # container

write_note() { # container
  local answer
  answer=$(add_note "$1")
  case "$answer" in
    '201 '*) ;;
    *) fail "a note is refused: $answer" "$1" ;;
  esac
}

# After a restart: the note is in the database, and the audit line has its id and not its text.
check_note() { # container
  check_answer "$1" /api/v1/hosts/c017 "\"text\":\"$note\"" jdoe
  logged "$1" 'action="note.add" hosts="c017" result="ok" job="" message="n-1, 21 characters"' ||
    fail "the note has no audit line" "$1"
  if logged "$1" "$note"; then fail "the log quotes the note" "$1"; fi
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

check_mode() { # container, file of the data directory
  local mode
  mode=$(docker exec "$1" stat -c %a "$data/$2") || fail "$2 is not there" "$1"
  [ "$mode" = 600 ] || fail "$2 has mode $mode, not 600: others could read people's notes"
}

docker network create --label "$E2E_LABEL" "$network" > /dev/null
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

# The certificate of the stand-in packs, and the authority that signs it, for this run alone. Neither
# the image nor PostgreSQL's has openssl: the dev image has.
mkdir "$work/tls"
# shellcheck disable=SC2016 # Expanded by the inner shell.
spawn docker run --rm --name "$certs" --label "$E2E_LABEL" --network none \
  --user "$(id -u):$(id -g)" -v "$work/tls:/tls" -w /tls bluebanquise-ui-dev:latest sh -ec '
    new="-newkey ec -pkeyopt ec_paramgen_curve:P-256 -noenc"
    openssl req -x509 $new -days 2 -subj "/CN=db-image test CA" -keyout ca.key -out ca.pem
    openssl req $new -subj "/CN=$1" -keyout packs.key -out packs.csr
    echo "subjectAltName=DNS:$1" > packs.ext
    openssl x509 -req -in packs.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 2 \
      -extfile packs.ext -out packs.pem' - "$packs" > "$work/openssl" 2>&1 ||
  fail "no certificate: $(cat "$work/openssl")"
chmod 755 "$work/tls"
chmod 644 "$work/tls/"*

# The packs' host list, over http and https, for jdoe's login alone.
docker run -d --name "$packs" --label "$E2E_LABEL" --network "$network" --read-only \
  -v "$work/tls:/tls:ro" --entrypoint node "$image" -e '
    const { readFileSync } = require("node:fs");
    const authorization = `Basic ${btoa("jdoe:jdoe-lab")}`;
    const answer = (req, res) => {
      const known = req.url === "/webui/cluster/api/hosts" && req.headers.authorization === authorization;
      res.writeHead(known ? 200 : 403, { "content-type": "application/json" });
      res.end(JSON.stringify({ hosts: known ? [{ host: "c017", group: "compute" }] : [] }));
    };
    require("node:http").createServer(answer).listen(8080);
    const [key, cert] = ["key", "pem"].map((end) => readFileSync(`/tls/packs.${end}`));
    require("node:https").createServer({ key, cert }, answer).listen(8443, () => console.log("ready"));' > /dev/null
# A write that finds no packs is refused, and so is every other for 30 s.
for _ in $(seq 1 60); do
  if logged "$packs" ready; then break; fi
  sleep 0.5
done
logged "$packs" ready || fail "the stand-in packs do not start" "$packs"
packs_http="BBUI_PACKS_URL=http://$packs:8080/webui"
packs_https="BBUI_PACKS_URL=https://$packs:8443/webui"

data_dir one
create "$lite" -v "$work/one:$data" -e "$packs_http"
docker start "$lite" > /dev/null
ready "$lite"
check_answer "$lite" /api/v1/status '"schema":5,"engine":"sqlite"'
# No service account: it serves all the same, and says what it does not do.
check_answer "$lite" /api/v1/status '"worker":null'
no_account='bbui: BBUI_SERVICE_PASSWORD_FILE is not set: assignments do not end by themselves'
logged "$lite" "$no_account" || fail "it does not say that it has no service account" "$lite"
check_mode "$lite" bbui.db
write_note "$lite"

backup() { docker exec "$lite" node /app/dist-server/bbui.js backup "$data/b.db" 2>&1; }
said=$(backup) || fail "the backup failed: $said"
check_mode "$lite" b.db
if said=$(backup); then fail "a second backup wrote over the first: $said"; fi
grep -qF "$data/b.db already exists" <<< "$said" || fail "the second backup failed for another reason: $said"

docker restart "$lite" > /dev/null
ready "$lite"
logged "$lite" ', SQLite database at schema 5' || fail "the restart did not find the database" "$lite"
check_note "$lite"

# An admin removes the text of a note, in a container that has no /tmp to write in: the file is
# rewritten in memory. The bytes of the text then leave both files of the database. 8 MB are added
# first: SQLite keeps the working copy of a small database in memory whatever its settings, and opens
# a temporary file, which fails here, for a larger one alone. The log tells that failure: the update
# may have written over the bytes of so short a note already.
data_dir removing
create_no_tmp "$removing" -v "$work/removing:$data" -e "$packs_http"
docker start "$removing" > /dev/null
ready "$removing"
write_note "$removing"
docker exec "$removing" node -e '
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(process.argv[1]);
  db.exec("CREATE TABLE filler (b BLOB); INSERT INTO filler VALUES (zeroblob(8000000))");
  db.close();
' "$data/bbui.db"
holding() { # prints the files of the database that hold the note
  # shellcheck disable=SC2016 # JavaScript's.
  docker exec "$removing" node -e '
    const { existsSync, readFileSync } = require("node:fs");
    const [text, ...files] = process.argv.slice(1);
    const holds = (file) => existsSync(file) && readFileSync(file).includes(text);
    process.stdout.write(files.filter(holds).join(" "))' "$note" "$data/bbui.db" "$data/bbui.db-wal"
}
[ -n "$(holding)" ] || fail "no file of the database holds a note just written" "$removing"
answer=$(ask "$removing" /api/v1/entries/n-1/redact alice '{"reason":"it held a password"}')
case "$answer" in
  '200 '*'"text":null,"redacted":{"by":"alice"'*) ;;
  *) fail "the text of a note is not removed: $answer" "$removing" ;;
esac
held=$(holding)
[ -z "$held" ] || fail "a removed text is still in $held" "$removing"
if logged "$removing" 'a removed text may still be in'; then
  fail "the database is not rewritten without a /tmp" "$removing"
fi
check_answer "$removing" /api/v1/hosts/c017 '"reason":"it held a password"},"author":"jdoe"' jdoe
logged "$removing" 'action="entry.redact" hosts="c017" result="ok" job="" message="n-1, 18 characters"' ||
  fail "the removal has no audit line" "$removing"
if logged "$removing" "$note" || logged "$removing" 'it held a password'; then
  fail "the log quotes the note, or why it was removed" "$removing"
fi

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

# A database at schema 1, as the first image with a database left it: the first migration's own file, which
# never changes, the row the migrator adds for it, and a visit.
data_dir old
spawn docker run --rm --name "$older" --label "$E2E_LABEL" --network none -v "$work/old:$data" \
  -v "$PWD/server/db/migrations:/migrations:ro" --entrypoint node "$image" -e '
    process.umask(0o077); // as BBUI
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1]);
    db.exec(`CREATE TABLE schema_migrations (
      version INTEGER NOT NULL PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL,
      app_version TEXT NOT NULL) STRICT`);
    db.exec(require("node:fs").readFileSync("/migrations/0001_users.sqlite.sql", "utf8"));
    db.prepare("INSERT INTO schema_migrations VALUES (1, ?, 0, ?)").run("users", "0.1.0");
    db.prepare("INSERT INTO users VALUES (?, ?)").run("akim", Date.UTC(2026, 11, 20, 8));
  ' "$data/bbui.db" || fail "no database at schema 1"
create "$old" -v "$work/old:$data" -e "$packs_http"
docker start "$old" > /dev/null
ready "$old"
version=$(ask "$old" /api/v1/status | sed -n 's/.*"version":"\([^"]*\)".*/\1/p')
copy="bbui.db.schema-1.before-$version"
logged "$old" "SQLite database moved from schema 1 to 5, copy in $copy" ||
  fail "the start does not say that it migrated, with a copy" "$old"
check_mode "$old" "$copy"
check_answer "$old" /api/v1/me '"last_visit":"2026-12-20T08:00:00.000Z"'
write_note "$old"

# Packs over https, with a certificate of a private authority.
data_dir trusting
create "$trusting" -v "$work/trusting:$data" -e "$packs_https" \
  -v "$work/tls/ca.pem:/etc/bluebanquise-ui/ca.pem:ro" \
  -e NODE_EXTRA_CA_CERTS=/etc/bluebanquise-ui/ca.pem
docker start "$trusting" > /dev/null
ready "$trusting"
write_note "$trusting"

data_dir wary
create "$wary" -v "$work/wary:$data" -e "$packs_https"
docker start "$wary" > /dev/null
ready "$wary"
answer=$(add_note "$wary")
case "$answer" in
  '503 '*) ;;
  *) fail "a note passes with packs of an unknown authority: $answer" "$wary" ;;
esac
logged "$wary" 'set NODE_EXTRA_CA_CERTS to their certificate authority' ||
  fail "the log does not say what to set" "$wary"

# PostgreSQL: `pg` works from the bundle, and so does the repository's SQL.
postgres_ready "$postgres"
postgres_url "$postgres" > "$work/url"
chmod 644 "$work/url"
create "$pg" -v "$work/url:/run/secrets/url:ro" -e BBUI_DATABASE_URL_FILE=/run/secrets/url \
  -e "$packs_http"
docker start "$pg" > /dev/null
ready "$pg"
check_answer "$pg" /api/v1/status '"schema":5,"engine":"postgresql"'
check_answer "$pg" /api/v1/me '"last_visit":null'
write_note "$pg"
docker restart "$pg" > /dev/null
ready "$pg"
check_note "$pg"
# A removal there leaves nothing for BBUI to rewrite: the next start must not say that it does.
answer=$(ask "$pg" /api/v1/entries/n-1/redact alice '{"reason":"it held a password"}')
case "$answer" in
  '200 '*'"text":null,"redacted":{"by":"alice"'*) ;;
  *) fail "the text of a note is not removed on PostgreSQL: $answer" "$pg" ;;
esac
docker restart "$pg" > /dev/null
ready "$pg"
if logged "$pg" 'texts were removed from the database'; then
  fail "a start on PostgreSQL says that it rewrites the database" "$pg"
fi

# A frozen server closes no connection. Nobody asks BBUI anything here: an answer under way may take 5 s.
docker pause "$postgres" > /dev/null
check_stop "$pg" "on a PostgreSQL that is frozen"

echo "ok: the image starts, serves, keeps a note, removes its text, migrates, backs up and stops with its database, on SQLite and on PostgreSQL"
