#!/usr/bin/env bash
# `make lab-test` runs lab/lab.sh test, which must tear its compose project down on every exit,
# interrupted or not, and keep the tests' exit status (Review Focus 3). Checked with a stand-in
# docker first in PATH: it logs each call on a line and answers from FAKE_* variables. No docker
# is needed. Conditions are polled with a deadline, no fixed sleep.
set -euo pipefail

cd "$(dirname "$0")/../.."
. tests/make/wait-for.sh

project="bbui-lab-test-$(printf '%s' "$(pwd -P)" | git hash-object --stdin | cut -c1-8)"
compose="compose -p $project -f lab/compose.yml -f lab/compose.test.yml"

dir=$(mktemp -d)
pids=()
cleanup() {
  for p in "${pids[@]}"; do kill "$p" 2> /dev/null || true; done
  rm -rf "$dir"
}
trap cleanup EXIT

mkdir "$dir/bin"
cat > "$dir/bin/docker" << 'EOF'
#!/usr/bin/env bash
# The stand-in docker. `compose … up` answers FAKE_UP_STATUS, `run` FAKE_RUN_STATUS and `down`
# FAKE_DOWN_STATUS (0 by default). FAKE_BLOCK names `up` or `run`: that command blocks until the
# file FAKE_RELEASE exists, then logs "<command> returned". `down` creates the file: down ends a run
# (it removes the runner's container), and an up that had created nothing yet goes on and starts
# the lab after that down. A blocked command also ends once the check's files are gone, so that it
# never outlives the check.
# `ps` is the guard of lab-up: it answers FAKE_PS, the worktrees whose lab runs, and is not logged.
if [ "${1:-}" = ps ]; then
  printf '%s' "${FAKE_PS:-}"
  exit 0
fi
printf '%s\n' "$*" >> "$FAKE_LOG"
printf '%s\n' "${LAB_SITE_IMAGE-unset}" >> "$FAKE_ENV"
for arg in "$@"; do
  case "$arg" in
    up | run)
      if [ "${FAKE_BLOCK:-}" = "$arg" ]; then
        until [ -e "$FAKE_RELEASE" ] || [ ! -e "$FAKE_LOG" ]; do sleep 0.05; done
        echo "$arg returned" >> "$FAKE_LOG"
      fi
      if [ "$arg" = up ]; then exit "${FAKE_UP_STATUS:-0}"; fi
      exit "${FAKE_RUN_STATUS:-0}"
      ;;
    build) exit 0 ;;
    down)
      if [ -n "${FAKE_RELEASE:-}" ]; then : > "$FAKE_RELEASE"; fi
      exit "${FAKE_DOWN_STATUS:-0}"
      ;;
  esac
done
echo "stand-in docker: unexpected call: $*" >&2
exit 99
EOF
chmod +x "$dir/bin/docker"
export PATH="$dir/bin:$PATH"
export FAKE_LOG="$dir/log"
export FAKE_ENV="$dir/env"
: > "$FAKE_ENV"

status=0
fail() {
  {
    echo "FAIL: $1"
    echo "  docker calls:"
    sed 's/^/  | /' "$FAKE_LOG"
    echo "  lab.sh said:"
    sed 's/^/  | /' "$dir/out"
  } >&2
  status=1
}

up="$compose up -d --wait --wait-timeout 60"
run="$compose run --rm runner"
down="$compose --profile runner down --volumes --remove-orphans"

# expect_calls <failure> <line...>: the stand-in's log is exactly these lines.
expect_calls() {
  [ "$(cat "$FAKE_LOG")" = "$(printf '%s\n' "${@:2}")" ] || fail "$1"
}

# term_during <up|run> <its call>: lab.sh with that command blocked, TERM once it has started,
# then lab.sh's end. Sets code to its exit status; fails when it does not end.
ended() { ! kill -0 "$lab" 2> /dev/null; }
term_during() {
  : > "$FAKE_LOG"
  FAKE_BLOCK="$1" FAKE_RELEASE="$dir/$1-released" lab/lab.sh test > "$dir/out" 2>&1 &
  lab=$!
  pids+=("$lab")
  wait_for "$1 to start" grep -qxF "$2" "$FAKE_LOG" || return 1
  kill -TERM "$lab"
  wait_for "lab.sh to end after TERM during $1" ended || return 1
  code=0
  wait "$lab" || code=$?
}

# 1. The tests fail: their exit status is make's, after the lab is up, and the lab is torn down.
: > "$FAKE_LOG"
code=0
FAKE_RUN_STATUS=3 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 3 ] || fail "the tests exit 3, lab.sh exits $code"
expect_calls "the tests exit 3: up, run, then down, under -p $project" "$up" "$run" "$down"

# 2. The lab does not come up: no tests, the lab is torn down, and the exit status says so.
: > "$FAKE_LOG"
code=0
FAKE_UP_STATUS=1 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "up exits 1, lab.sh exits $code"
expect_calls "up fails: down without run" "$up" "$down"

# 3. Interrupted (TERM) while the tests run: down at once, which ends the run, and a non-zero exit
#    status. Down comes once more after the run has returned (see 5).
if term_during run "$run"; then
  [ "$code" -ne 0 ] || fail "TERM during run: lab.sh exits 0"
  expect_calls "TERM during run: down, then down again once the run returned" \
    "$up" "$run" "$down" "run returned" "$down"
else
  fail "TERM during run: lab.sh did not end"
fi

# 4. The tests pass but the lab cannot be torn down: that fails, and says which project is left.
: > "$FAKE_LOG"
code=0
FAKE_DOWN_STATUS=1 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -ne 0 ] || fail "down fails, yet lab.sh exits 0"
grep -qF "could not tear down $project" "$dir/out" || fail "down fails: no message naming $project"

# 5. Interrupted (TERM) while up starts the lab: before up has created anything, down finds nothing
#    and up goes on to start the lab. So down comes again once up has returned.
if term_during up "$up"; then
  [ "$code" -ne 0 ] || fail "TERM during up: lab.sh exits 0"
  expect_calls "TERM during up: a down after up returned, and no run" \
    "$up" "$down" "up returned" "$down"
else
  fail "TERM during up: lab.sh did not end"
fi

# The demo: project bbui-lab, one per machine (Review Focus 4). The stand-in answers `docker ps` with
# FAKE_PS, the worktrees whose lab runs.
demo="compose -p bbui-lab -f lab/compose.yml -f lab/compose.demo.yml"
here=$(pwd -P)
no_compose() { [ ! -s "$FAKE_LOG" ]; }

# 6. The lab of another worktree runs: up is refused, names it, and starts nothing.
: > "$FAKE_LOG"
code=0
FAKE_PS=/elsewhere/bbui-ui lab/lab.sh up > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "another worktree's lab runs: up exits 1, lab.sh exits $code"
grep -qF "the lab of /elsewhere/bbui-ui is running: run make lab-down there first" "$dir/out" || fail "another worktree's lab runs: no message naming it"
no_compose || fail "another worktree's lab runs: up called compose"

# 7. No lab runs, or this worktree's own: up starts the demo, and prints where it is.
for ps in "" "$here" "$(printf '%s\n%s' "$here" "$here")"; do
  : > "$FAKE_LOG"
  code=0
  FAKE_PS="$ps" lab/lab.sh up > "$dir/out" 2>&1 || code=$?
  [ "$code" -eq 0 ] || fail "FAKE_PS='$ps': up exits 0, lab.sh exits $code"
  expect_calls "FAKE_PS='$ps': up under -p bbui-lab" "$demo up -d --wait --wait-timeout 60"
  grep -qF "http://127.0.0.1:18080/webui/supervision/" "$dir/out" || fail "FAKE_PS='$ps': no supervision URL"
  grep -qF "Logins: lab/users/users.yml" "$dir/out" || fail "FAKE_PS='$ps': no logins line"
done

# 8. LAB_HTTP_PORT moves the lab, but never to 8080, the demo's.
: > "$FAKE_LOG"
code=0
LAB_HTTP_PORT=8080 lab/lab.sh up > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "port 8080: up exits 1, lab.sh exits $code"
grep -qF "port 8080 is the demo's, set LAB_HTTP_PORT to another one" "$dir/out" || fail "port 8080: no message"
no_compose || fail "port 8080: up called compose"
: > "$FAKE_LOG"
LAB_HTTP_PORT=18090 lab/lab.sh up > "$dir/out" 2>&1 || fail "port 18090: up fails"
grep -qF "http://127.0.0.1:18090/webui/slurm/" "$dir/out" || fail "port 18090: no slurm URL"

# 9. down keeps the volumes, clean drops them.
: > "$FAKE_LOG"
lab/lab.sh down > "$dir/out" 2>&1 || fail "down fails"
expect_calls "down: down without --volumes" "$demo down"
: > "$FAKE_LOG"
lab/lab.sh clean > "$dir/out" 2>&1 || fail "clean fails"
expect_calls "clean: down --volumes --remove-orphans" "$demo down --volumes --remove-orphans"

# 10. The site image is tagged per worktree, from the same 8 hex as the project, and the tag compose
#     runs is the one lab-image builds (lab/lab.sh image). An override is honored end to end.
tag="bluebanquise-ui-lab-site:$(printf '%s' "$(pwd -P)" | git hash-object --stdin | cut -c1-8)"
: > "$FAKE_LOG"
: > "$FAKE_ENV"
lab/lab.sh test > "$dir/out" 2>&1 || fail "the image tag: test fails"
[ "$(sort -u "$FAKE_ENV")" = "$tag" ] || fail "test: compose runs with LAB_SITE_IMAGE=$(sort -u "$FAKE_ENV" | tr '\n' ' '), not $tag"
: > "$FAKE_LOG"
: > "$FAKE_ENV"
lab/lab.sh up > "$dir/out" 2>&1 || fail "the image tag: up fails"
[ "$(sort -u "$FAKE_ENV")" = "$tag" ] || fail "up: compose runs with LAB_SITE_IMAGE=$(sort -u "$FAKE_ENV" | tr '\n' ' '), not $tag"
: > "$FAKE_LOG"
: > "$FAKE_ENV"
LAB_SITE_IMAGE=custom:x lab/lab.sh test > "$dir/out" 2>&1 || fail "the image override: test fails"
[ "$(sort -u "$FAKE_ENV")" = "custom:x" ] || fail "override: compose runs with LAB_SITE_IMAGE=$(sort -u "$FAKE_ENV" | tr '\n' ' '), not custom:x"
: > "$FAKE_LOG"
lab/lab.sh image > "$dir/out" 2>&1 || fail "image: fails"
expect_calls "image: builds the per-worktree tag" "build -t $tag -f lab/site/Dockerfile ."
: > "$FAKE_LOG"
LAB_SITE_IMAGE=custom:x lab/lab.sh image > "$dir/out" 2>&1 || fail "image override: fails"
expect_calls "image: builds the override" "build -t custom:x -f lab/site/Dockerfile ."

[ "$status" -eq 0 ] && echo "ok: make lab-test tears its lab down on every exit and keeps the tests' exit status; lab-up keeps one lab per machine"
exit "$status"
