#!/usr/bin/env bash
# `make lab-test` runs lab/lab.sh test, which must tear its compose project down on every exit,
# interrupted or not, and keep the tests' exit status (Review Focus 3). Checked with a stand-in
# docker first in PATH: it logs each call on a line and answers from FAKE_* variables. No docker
# is needed. Conditions are polled with a deadline, no fixed sleep.
set -euo pipefail

cd "$(dirname "$0")/../.."
. tests/make/wait-for.sh

project="bbui-lab-test-$(printf '%s' "$(pwd -P)" | git hash-object --stdin | cut -c1-8)"
# Up, run, exec and kill read the render too, down only the base files, so that lab-down and lab-clean
# work with no render.
render="-f lab/.render/compose.yml"
compose="compose -p $project -f lab/compose.yml $render -f lab/compose.test.yml"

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
# The stand-in docker. `compose … up` answers FAKE_UP_STATUS, `run` FAKE_RUN_STATUS (of the browser
# tests, FAKE_BROWSER_STATUS) and `down` FAKE_DOWN_STATUS (0 by default). FAKE_BLOCK names `up` or
# `run`: that command blocks until the file FAKE_RELEASE exists, then logs "<command> returned".
# `down` creates the file: down ends a run (it removes the runner's container), and an up that had
# created nothing yet goes on and starts the lab after that down. A blocked command also ends once
# the check's files are gone, so that it never outlives the check.
# An outage run is a `run` whose last word is `outage`, `outage-loki` or `outage-claims`. It plays the
# test: it writes `ready` in LAB_OUTAGE_DIR, waits for `stopped`, writes `seen` and answers
# FAKE_OUTAGE_STATUS (of `outage-claims`, FAKE_CLAIMS_STATUS; 0 by default).
# FAKE_BLOCK names the marker it never writes, `ready` or `seen`: it then blocks as above.
# FAKE_OUTAGE_ENDS names the one before which it ends. A down while it waits for `stopped` ends it as
# it ends a blocked run.
# `stop` answers FAKE_STOP_STATUS, `start` FAKE_START_STATUS and `exec` FAKE_EXEC_STATUS (0 by
# default), `kill`, `restart`, `logs` and `image rm` 0. With FAKE_BLOCK=stop, `stop` blocks until the
# file FAKE_SIGNALLED exists: lab.sh waits for it before any down.
# `ps` is the guard of lab-up: it answers FAKE_PS, the worktrees whose lab runs, and is not logged.
if [ "${1:-}" = ps ]; then
  printf '%s' "${FAKE_PS:-}"
  exit 0
fi
printf '%s\n' "$*" >> "$FAKE_LOG"
printf '%s %s\n' "${LAB_SITE_IMAGE-unset}" "${LAB_BBUI_IMAGE-unset}" >> "$FAKE_ENV"
# block <command> <file>
block() {
  until [ -e "$2" ] || [ ! -e "$FAKE_LOG" ]; do sleep 0.05; done
  echo "$1 returned" >> "$FAKE_LOG"
}
outage_test() {
  local marker
  for marker in ready seen; do
    if [ "${FAKE_OUTAGE_ENDS:-}" = "$marker" ]; then return; fi
    if [ "${FAKE_BLOCK:-}" = "$marker" ]; then
      block outage "$FAKE_RELEASE"
      return
    fi
    : > "$LAB_OUTAGE_DIR/$marker"
    if [ "$marker" = ready ]; then
      until [ -e "$LAB_OUTAGE_DIR/stopped" ] || [ ! -e "$FAKE_LOG" ]; do
        if [ -e "${FAKE_RELEASE:-}" ]; then
          block outage "$FAKE_RELEASE"
          return
        fi
        sleep 0.05
      done
    fi
  done
}
for arg in "$@"; do
  case "$arg" in
    up | run)
      if [ "${FAKE_BLOCK:-}" = "$arg" ]; then block "$arg" "$FAKE_RELEASE"; fi
      case "${!#}" in
        outage | outage-loki)
          outage_test
          exit "${FAKE_OUTAGE_STATUS:-0}"
          ;;
        outage-claims)
          outage_test
          exit "${FAKE_CLAIMS_STATUS:-0}"
          ;;
      esac
      if [ "$arg" = up ]; then exit "${FAKE_UP_STATUS:-0}"; fi
      if [ "${!#}" = browser ]; then exit "${FAKE_BROWSER_STATUS:-0}"; fi
      exit "${FAKE_RUN_STATUS:-0}"
      ;;
    build) exit 0 ;;
    exec) exit "${FAKE_EXEC_STATUS:-0}" ;;
    stop)
      if [ "${FAKE_BLOCK:-}" = stop ]; then block stop "$FAKE_SIGNALLED"; fi
      exit "${FAKE_STOP_STATUS:-0}"
      ;;
    start) exit "${FAKE_START_STATUS:-0}" ;;
    kill | restart | logs | rm) exit 0 ;;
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
# The markers of the outage run in a folder of this check's own: `make check` must not touch those of
# a real run.
export LAB_OUTAGE_DIR="$dir/outage"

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
wait_healthy="exec -T site node /app/dist-lab/main.js wait-healthy 60"
exec="$compose $wait_healthy"
run="$compose run --rm runner"
browser="$compose run --rm browser"
outage="$browser node_modules/.bin/playwright test --config lab/tests/playwright.config.ts --project outage"
stop="$compose stop prometheus"
start="$compose start prometheus"
down="compose -p $project -f lab/compose.yml -f lab/compose.test.yml --profile runner down --volumes --remove-orphans"

# expect_calls <failure> <line...>: the stand-in's log is exactly these lines.
expect_calls() {
  [ "$(cat "$FAKE_LOG")" = "$(printf '%s\n' "${@:2}")" ] || fail "$1"
}

# term_during <up|run|stop|ready|seen> <condition...>: lab.sh with that command blocked, or the
# outage run blocked before that marker, TERM once the condition holds, then lab.sh's end. Sets code
# to its exit status; fails when it does not end.
ended() { ! kill -0 "$lab" 2> /dev/null; }
logged() { grep -qxF "$1" "$FAKE_LOG"; }
term_during() {
  : > "$FAKE_LOG"
  # The run before left it.
  rm -f "$LAB_OUTAGE_DIR/stopped"
  FAKE_BLOCK="$1" FAKE_RELEASE="$dir/$1-released" FAKE_SIGNALLED="$dir/$1-signalled" \
    lab/lab.sh test > "$dir/out" 2>&1 &
  lab=$!
  pids+=("$lab")
  wait_for "$1 to block" "${@:2}" || return 1
  kill -TERM "$lab"
  : > "$dir/$1-signalled"
  wait_for "lab.sh to end after TERM during $1" ended || return 1
  code=0
  wait "$lab" || code=$?
}

# 1. The tests fail: their exit status is make's, after the lab is up, and the lab is torn down. The
#    browser tests run all the same: one run of the lab tells all that is broken.
: > "$FAKE_LOG"
code=0
FAKE_RUN_STATUS=3 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 3 ] || fail "the tests exit 3, lab.sh exits $code"
expect_calls "the tests exit 3: up, the health wait, the three runs, then down, under -p $project" "$up" "$exec" "$run" "$browser" "$outage" "$stop" "$start" "$down"

# 1b. The browser tests fail: the lab is torn down, and the status is theirs, or the runner's when
#     both fail: the first that failed.
: > "$FAKE_LOG"
code=0
FAKE_BROWSER_STATUS=4 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 4 ] || fail "the browser tests exit 4, lab.sh exits $code"
expect_calls "the browser tests exit 4: up, the health wait, the three runs, then down" "$up" "$exec" "$run" "$browser" "$outage" "$stop" "$start" "$down"
: > "$FAKE_LOG"
code=0
FAKE_RUN_STATUS=3 FAKE_BROWSER_STATUS=4 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 3 ] || fail "the tests exit 3 and the browser tests 4: lab.sh exits 3, not $code"

# 1c. The outage run, alone and last: Prometheus stops once the test is ready and starts once it has
#     seen the outage. Its status is lab.sh's when the runs before it pass.
: > "$FAKE_LOG"
code=0
FAKE_OUTAGE_STATUS=5 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 5 ] || fail "the outage test exits 5, lab.sh exits $code"
expect_calls "the outage run: the browser, stop, start, then down" "$up" "$exec" "$run" "$browser" "$outage" "$stop" "$start" "$down"
: > "$FAKE_LOG"
code=0
FAKE_BROWSER_STATUS=4 FAKE_OUTAGE_STATUS=5 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 4 ] || fail "the browser tests exit 4 and the outage test 5: lab.sh exits 4, not $code"

# 1d. The outage test ends before a marker: lab.sh waits no more, and the status is the test's.
: > "$FAKE_LOG"
code=0
FAKE_OUTAGE_ENDS=ready FAKE_OUTAGE_STATUS=5 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 5 ] || fail "the outage test ends before ready: lab.sh exits 5, not $code"
expect_calls "the outage test ends before ready: down with no stop" "$up" "$exec" "$run" "$browser" "$outage" "$down"
: > "$FAKE_LOG"
code=0
FAKE_OUTAGE_ENDS=seen FAKE_OUTAGE_STATUS=5 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 5 ] || fail "the outage test ends before seen: lab.sh exits 5, not $code"
expect_calls "the outage test ends before seen: down with no start" "$up" "$exec" "$run" "$browser" "$outage" "$stop" "$down"

# 1e. The outage test runs on and is never ready: lab.sh says so, and tears the lab down. The markers
#     of the run before are gone: they would have stopped Prometheus at once. The stand-in blocks
#     here and in 1f: the timeout makes a lab.sh that waits for ever a failure, not a hang.
[ -e "$LAB_OUTAGE_DIR/ready" ] || fail "the check: no marker left by the run before"
: > "$FAKE_LOG"
code=0
FAKE_BLOCK=ready FAKE_RELEASE="$dir/late-released" LAB_OUTAGE_WAIT=1 timeout 20 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "ready never comes: lab.sh exits 1, not $code"
grep -qF "lab-test: the outage test was not ready after 1 s" "$dir/out" || fail "ready never comes: no message"
expect_calls "ready never comes: down with no stop, then down again once the run returned" \
  "$up" "$exec" "$run" "$browser" "$outage" "$down" "outage returned" "$down"

# 1f. Prometheus cannot be stopped: lab.sh says so and tears the lab down, the test still waiting. The
#     status is that of the tests before when they failed.
: > "$FAKE_LOG"
code=0
FAKE_STOP_STATUS=1 FAKE_RELEASE="$dir/unstopped-released" timeout 20 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "stop fails: lab.sh exits 1, not $code"
grep -qF "lab-test: could not stop prometheus" "$dir/out" || fail "stop fails: no message"
expect_calls "stop fails: down with no start, then down again once the run returned" \
  "$up" "$exec" "$run" "$browser" "$outage" "$stop" "$down" "outage returned" "$down"
: > "$FAKE_LOG"
code=0
FAKE_RUN_STATUS=3 FAKE_STOP_STATUS=1 FAKE_RELEASE="$dir/failed-released" timeout 20 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 3 ] || fail "the tests exit 3 and stop fails: lab.sh exits 3, not $code"

# 1g. Prometheus cannot be started again: lab.sh says so and tears the lab down.
: > "$FAKE_LOG"
code=0
FAKE_START_STATUS=1 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "start fails: lab.sh exits 1, not $code"
grep -qF "lab-test: could not start prometheus" "$dir/out" || fail "start fails: no message"
expect_calls "start fails: down, then down again once the run returned" \
  "$up" "$exec" "$run" "$browser" "$outage" "$stop" "$start" "$down" "$down"

# 2. The lab does not come up: no tests, the lab is torn down, and the exit status says so.
: > "$FAKE_LOG"
code=0
FAKE_UP_STATUS=1 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "up exits 1, lab.sh exits $code"
expect_calls "up fails: down without run" "$up" "$down"

# 2b. The lab is up but never healthy: no tests, the lab is torn down, and the exit status says so.
: > "$FAKE_LOG"
code=0
FAKE_EXEC_STATUS=1 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "the health wait fails: lab.sh exits 1, not $code"
expect_calls "the health wait fails: down without run" "$up" "$exec" "$down"

# 3. Interrupted (TERM) while the tests run: down at once, which ends the run, and a non-zero exit
#    status. Down comes once more after the run has returned (see 5).
if term_during run logged "$run"; then
  [ "$code" -ne 0 ] || fail "TERM during run: lab.sh exits 0"
  expect_calls "TERM during run: down, then down again once the run returned" \
    "$up" "$exec" "$run" "$down" "run returned" "$down"
else
  fail "TERM during run: lab.sh did not end"
fi

# 3b. Interrupted (TERM) while lab.sh waits for a marker of the outage test: the browser is still
#     known, so the lab is torn down as in 3, with Prometheus stopped too.
if term_during ready logged "$outage"; then
  [ "$code" -ne 0 ] || fail "TERM before ready: lab.sh exits 0"
  expect_calls "TERM before ready: down, then down again once the run returned" \
    "$up" "$exec" "$run" "$browser" "$outage" "$down" "outage returned" "$down"
else
  fail "TERM before ready: lab.sh did not end"
fi
if term_during seen test -e "$LAB_OUTAGE_DIR/stopped"; then
  [ "$code" -ne 0 ] || fail "TERM before seen: lab.sh exits 0"
  expect_calls "TERM before seen: down with no start, then down again once the run returned" \
    "$up" "$exec" "$run" "$browser" "$outage" "$stop" "$down" "outage returned" "$down"
else
  fail "TERM before seen: lab.sh did not end"
fi

# 3c. Interrupted (TERM) while Prometheus stops: handled once stop has returned, with no later step.
if term_during stop logged "$stop"; then
  [ "$code" -ne 0 ] || fail "TERM during stop: lab.sh exits 0"
  expect_calls "TERM during stop: down with no start once stop returned, then down again once the run returned" \
    "$up" "$exec" "$run" "$browser" "$outage" "$stop" "stop returned" "$down" "outage returned" "$down"
else
  fail "TERM during stop: lab.sh did not end"
fi

# 4. The tests pass but the lab cannot be torn down: that fails, and says which project is left.
: > "$FAKE_LOG"
code=0
FAKE_DOWN_STATUS=1 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -ne 0 ] || fail "down fails, yet lab.sh exits 0"
grep -qF "could not tear down $project" "$dir/out" || fail "down fails: no message naming $project"

# 5. Interrupted (TERM) while up starts the lab: before up has created anything, down finds nothing
#    and up goes on to start the lab. So down comes again once up has returned.
if term_during up logged "$up"; then
  [ "$code" -ne 0 ] || fail "TERM during up: lab.sh exits 0"
  expect_calls "TERM during up: a down after up returned, and no run" \
    "$up" "$down" "up returned" "$down"
else
  fail "TERM during up: lab.sh did not end"
fi

# 5b. test-slow is the same flow, with the slow config as the runner's command: the same teardown and
#     the same exit status. Two outages follow, of Loki, then of Prometheus under a claim, each
#     stopped and started as Prometheus is in 1c: the second runs even when the first fails.
loki_outage="${outage}-loki"
stop_loki="$compose stop loki"
start_loki="$compose start loki"
claims_outage="${outage}-claims"
slow_outages=("$loki_outage" "$stop_loki" "$start_loki" "$claims_outage" "$stop" "$start")
slow_run="$run pnpm vitest run --config lab/tests/vitest.slow.config.ts"
: > "$FAKE_LOG"
code=0
FAKE_RUN_STATUS=3 lab/lab.sh test-slow > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 3 ] || fail "test-slow: the tests exit 3, lab.sh exits $code"
expect_calls "test-slow: up, the health wait, run with the slow config, the two outages, then down" \
  "$up" "$exec" "$slow_run" "${slow_outages[@]}" "$down"
: > "$FAKE_LOG"
code=0
FAKE_OUTAGE_STATUS=5 FAKE_CLAIMS_STATUS=6 lab/lab.sh test-slow > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 5 ] || fail "test-slow: the outages exit 5 then 6, lab.sh exits $code"
expect_calls "test-slow: the outage of Loki fails, the other one runs" \
  "$up" "$exec" "$slow_run" "${slow_outages[@]}" "$down"
: > "$FAKE_LOG"
code=0
FAKE_CLAIMS_STATUS=6 lab/lab.sh test-slow > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 6 ] || fail "test-slow: the second outage exits 6, lab.sh exits $code"

# The demo: project bbui-lab, one per machine (Review Focus 4). The stand-in answers `docker ps` with
# FAKE_PS, the worktrees whose lab runs.
demo="compose -p bbui-lab -f lab/compose.yml $render -f lab/compose.demo.yml"
demo_base="compose -p bbui-lab -f lab/compose.yml -f lab/compose.demo.yml"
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
  # Up, then a reload of what the render rewrote and of BBUI's template, which it reads at its start
  # only, then the health wait (Review Focus 4).
  expect_calls "FAKE_PS='$ps': up, SIGHUP, BBUI restarted, health wait under -p bbui-lab" \
    "$demo up -d --wait --wait-timeout 60" "$demo kill -s SIGHUP prometheus alertmanager alloy" \
    "$demo restart bbui" "$demo $wait_healthy"
  [ "$(head -n 1 "$dir/out")" = "BBUI: http://127.0.0.1:18080/webui/bbui/" ] || fail "FAKE_PS='$ps': BBUI is not the first line"
  grep -qF "http://127.0.0.1:18080/lab/api/health" "$dir/out" || fail "FAKE_PS='$ps': no health URL"
  for line in "Control page: http://127.0.0.1:18080/lab/" "Grafana: http://127.0.0.1:18300/" \
    "Prometheus: http://127.0.0.1:19090/" "Alertmanager: http://127.0.0.1:19093/" \
    "Supervision API: http://127.0.0.1:18080/webui/supervision/" \
    "Operation API: http://127.0.0.1:18080/webui/operation/" \
    "Slurm API: http://127.0.0.1:18080/webui/slurm/" "Federator API: http://127.0.0.1:18080/webui/cluster/"; do
    grep -qxF "$line" "$dir/out" || fail "FAKE_PS='$ps': no line '$line'"
  done
  grep -qF "Logins: lab/users/users.yml" "$dir/out" || fail "FAKE_PS='$ps': no logins line"
done

# 8. The four ports move the lab, but never to 8080, the demo's: each refusal names its variable.
for var in LAB_HTTP_PORT LAB_GRAFANA_PORT LAB_PROMETHEUS_PORT LAB_ALERTMANAGER_PORT; do
  : > "$FAKE_LOG"
  code=0
  env "$var=8080" lab/lab.sh up > "$dir/out" 2>&1 || code=$?
  [ "$code" -eq 1 ] || fail "$var=8080: up exits 1, lab.sh exits $code"
  grep -qxF "lab-up: port 8080 is the demo's, set $var to another one" "$dir/out" || fail "$var=8080: no message"
  no_compose || fail "$var=8080: up called compose"
done
: > "$FAKE_LOG"
LAB_HTTP_PORT=18090 lab/lab.sh up > "$dir/out" 2>&1 || fail "port 18090: up fails"
grep -qxF "BBUI: http://127.0.0.1:18090/webui/bbui/" "$dir/out" || fail "port 18090: no BBUI URL"
grep -qxF "Slurm API: http://127.0.0.1:18090/webui/slurm/" "$dir/out" || fail "port 18090: no slurm URL"
grep -qxF "Control page: http://127.0.0.1:18090/lab/" "$dir/out" || fail "port 18090: no control page URL"
: > "$FAKE_LOG"
LAB_GRAFANA_PORT=18301 lab/lab.sh up > "$dir/out" 2>&1 || fail "grafana port 18301: up fails"
grep -qxF "Grafana: http://127.0.0.1:18301/" "$dir/out" || fail "grafana port 18301: no Grafana line"
grep -qxF "Prometheus: http://127.0.0.1:19090/" "$dir/out" || fail "grafana port 18301: the Prometheus line moved"

# 9. down keeps the named volumes (Prometheus, Alertmanager, Loki, Grafana and BBUI data). clean
#    drops them, and removes orphans.
: > "$FAKE_LOG"
lab/lab.sh down > "$dir/out" 2>&1 || fail "down fails"
expect_calls "down: a plain down, on the base files" "$demo_base down"
: > "$FAKE_LOG"
lab/lab.sh clean > "$dir/out" 2>&1 || fail "clean fails"
expect_calls "clean: down --volumes --remove-orphans, on the base files" "$demo_base down --volumes --remove-orphans"

# 10. The two images, the site's and BBUI's, are tagged per worktree, from the same 8 hex as the
#     project, and the tags compose runs are the ones lab-image builds (lab/lab.sh image). An override
#     is honored end to end. Every command of compose has both: compose.yml refuses to be read without.
hash=$(printf '%s' "$(pwd -P)" | git hash-object --stdin | cut -c1-8)
site_tag="bluebanquise-ui-lab-site:$hash"
bbui_tag="bluebanquise-ui:lab-$hash"
build_site="build -t $site_tag -f lab/site/Dockerfile ."
build_bbui="build -t $bbui_tag ."
for cmd in test up down clean; do
  : > "$FAKE_LOG"
  : > "$FAKE_ENV"
  lab/lab.sh "$cmd" > "$dir/out" 2>&1 || fail "the image tags: $cmd fails"
  [ "$(sort -u "$FAKE_ENV")" = "$site_tag $bbui_tag" ] || fail "$cmd: compose runs with $(sort -u "$FAKE_ENV" | tr '\n' ' '), not $site_tag $bbui_tag"
done
: > "$FAKE_LOG"
: > "$FAKE_ENV"
LAB_SITE_IMAGE=custom:x LAB_BBUI_IMAGE=custom:y lab/lab.sh test > "$dir/out" 2>&1 || fail "the image overrides: test fails"
[ "$(sort -u "$FAKE_ENV")" = "custom:x custom:y" ] || fail "overrides: compose runs with $(sort -u "$FAKE_ENV" | tr '\n' ' '), not custom:x custom:y"
: > "$FAKE_LOG"
lab/lab.sh image > "$dir/out" 2>&1 || fail "image: fails"
expect_calls "image: builds both per-worktree tags" "$build_site" "$build_bbui"
: > "$FAKE_LOG"
LAB_SITE_IMAGE=custom:x LAB_BBUI_IMAGE=custom:y lab/lab.sh image > "$dir/out" 2>&1 || fail "image overrides: fails"
expect_calls "image: builds the overrides" "build -t custom:x -f lab/site/Dockerfile ." "build -t custom:y ."
: > "$FAKE_LOG"
lab/lab.sh clean-image > "$dir/out" 2>&1 || fail "clean-image: fails"
expect_calls "clean-image: removes both tags and nothing else" "image rm $site_tag $bbui_tag"
grep -q '^	-lab/lab\.sh clean-image$' Makefile || fail "make clean-lab-image fails when an image does not exist"

# 11. check: promtool and amtool on the render, and promtool on the questions of a trial, at the
#     pinned versions and at the floors, then alloy validate on the render's config.alloy and loki
#     -verify-config on lab/config/loki.yml, at the versions the lab runs. Every check runs, and one
#     failure fails the lot.
prom=prom/prometheus:v3.17.0@sha256:a6f2ddb4d32d78318cb4b13444db5bc15121785be19b74599ae1067a9a20761c
prom_floor=prom/prometheus:v2.55.1@sha256:2659f4c2ebb718e7695cb9b25ffa7d6be64db013daba13e05c875451cf51b0d3
am=prom/alertmanager:v0.35.1@sha256:4e3d029e69c7f61dd53a2b31a3dc427a2b81736cffca185c0854075e07969e36
am_floor=prom/alertmanager:v0.28.1@sha256:27c475db5fb156cab31d5c18a4251ac7ed567746a2483ff264516437a39b15ba
alloy=grafana/alloy:v1.23.0@sha256:b209f37fad4426ba7ce4bc9911a5b4db3d369502543558845c7d3699fd48fb74
loki=grafana/loki:3.7.11@sha256:4c86f2ad5003304c8da84d29da2279b04eb999d716f8089c88e4fa4a44b0781e
mkdir -p "$dir/render/prometheus/rules/prod" "$dir/render/prometheus-tests" "$dir/render/alertmanager" "$dir/render/alloy"
: > "$dir/render/prometheus/prometheus.yml"
: > "$dir/render/prometheus/rules/prod/up.yml"
: > "$dir/render/prometheus/rules/demo.yml"
: > "$dir/render/alertmanager/alertmanager.yml"
: > "$dir/render/alloy/config.alloy"
render_dir=$(cd "$dir/render" && pwd -P)
rules="/etc/prometheus/rules/demo.yml /etc/prometheus/rules/prod/up.yml"
p="run --rm -v $render_dir/prometheus:/etc/prometheus:ro --entrypoint promtool"
t="run --rm -v $render_dir/prometheus-tests:/etc/prometheus:ro --entrypoint promtool"
a="run --rm -v $render_dir/alertmanager:/etc/alertmanager:ro --entrypoint amtool"
expected_checks=(
  "$p $prom check config /etc/prometheus/prometheus.yml"
  "$p $prom_floor check config /etc/prometheus/prometheus.yml"
  "$t $prom check config /etc/prometheus/prometheus.yml"
  "$t $prom_floor check config /etc/prometheus/prometheus.yml"
  "$p $prom check rules $rules"
  "$p $prom_floor check rules $rules"
  "run --rm -v $here/lab/tests/trial.promtool.yml:/trial.promtool.yml:ro --entrypoint promtool $prom test rules /trial.promtool.yml"
  "run --rm -v $here/lab/tests/trial.promtool.yml:/trial.promtool.yml:ro --entrypoint promtool $prom_floor test rules /trial.promtool.yml"
  "$a $am check-config /etc/alertmanager/alertmanager.yml"
  "$a $am_floor check-config /etc/alertmanager/alertmanager.yml"
  "run --rm -v $render_dir/alloy:/etc/alloy:ro $alloy validate /etc/alloy/config.alloy"
  "run --rm -v $here/lab/config/loki.yml:/etc/loki/config.yml:ro $loki -config.file=/etc/loki/config.yml -verify-config"
)
: > "$FAKE_LOG"
code=0
LAB_RENDER="$dir/render" lab/lab.sh check > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 0 ] || fail "check: exits 0, lab.sh exits $code"
expect_calls "check: twelve runs, current then floor, config, the config of the tests, rules, the questions of a trial, amtool, then alloy and loki" "${expected_checks[@]}"
for line in "promtool v3.17.0 check config" "promtool v3.17.0 check config, for the lab tests" "promtool v2.55.1 check rules" "promtool v2.55.1 test rules, the questions of a trial" "amtool v0.35.1 check-config" "amtool v0.28.1 check-config" "alloy v1.23.0 validate" "loki 3.7.11 verify-config"; do
  grep -qF "lab-check: $line" "$dir/out" || fail "check: no line 'lab-check: $line'"
done
: > "$FAKE_LOG"
code=0
FAKE_RUN_STATUS=1 LAB_RENDER="$dir/render" lab/lab.sh check > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "check fails: exits 1, lab.sh exits $code"
expect_calls "check fails: all twelve still run" "${expected_checks[@]}"
mkdir "$dir/empty"
: > "$FAKE_LOG"
code=0
LAB_RENDER="$dir/empty" lab/lab.sh check > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "no render: check exits 1, lab.sh exits $code"
grep -qF "lab-check: run make lab-render first" "$dir/out" || fail "no render: no message"
no_compose || fail "no render: check called docker"

# 12. The tools' images are the ones compose reads, from lab.sh.
grep -qF '${LAB_PROMETHEUS_IMAGE:?}' lab/compose.yml || fail "compose.yml does not read LAB_PROMETHEUS_IMAGE"
grep -qF '${LAB_ALERTMANAGER_IMAGE:?}' lab/compose.yml || fail "compose.yml does not read LAB_ALERTMANAGER_IMAGE"
grep -qF '${LAB_LOKI_IMAGE:?}' lab/compose.yml || fail "compose.yml does not read LAB_LOKI_IMAGE"
grep -qF '${LAB_ALLOY_IMAGE:?}' lab/compose.yml || fail "compose.yml does not read LAB_ALLOY_IMAGE"
grep -qF '${LAB_GRAFANA_IMAGE:?}' lab/compose.demo.yml || fail "compose.demo.yml does not read LAB_GRAFANA_IMAGE"

# 13. The tools run as nobody, and Loki as user 10001: their data in memory must be writable by them
# (a tmpfs is root's, 0755, and Prometheus exits 1 on "queries.active: permission denied"). Alloy's
# storage is in memory in every project, so its tmpfs is in compose.yml.
for tool in prometheus alertmanager loki; do
  grep -qE "tmpfs: \[/$tool:mode=1777\]" lab/compose.test.yml || fail "compose.test.yml: the $tool tmpfs is not mode=1777"
done
grep -qE 'tmpfs: \[/var/lib/alloy/data:mode=1777\]' lab/compose.yml || fail "compose.yml: the alloy tmpfs is not mode=1777"
# Grafana runs as uid 472 on a read-only root: its /tmp is writable by it.
grep -qE 'tmpfs: \[/tmp:mode=1777\]' lab/compose.demo.yml || fail "compose.demo.yml: the grafana tmpfs is not /tmp:mode=1777"

# 14. The tools get a start period before their health counts: three early /-/ready failures must
# not mark a normal start unhealthy, which would stop `up --wait`. Alloy's matters most: lab-up
# sends it SIGHUP right after `up --wait`, and until its first load a SIGHUP ends it.
for tool in prometheus alertmanager alloy; do
  block=$(awk -v t="  $tool:" '$0 == t {f=1; next} f && /^  [a-z]/ {f=0} f' lab/compose.yml)
  printf '%s\n' "$block" | grep -vE '^ *#' | grep -qF '/-/ready' || fail "compose.yml: the $tool healthcheck does not ask /-/ready"
  printf '%s\n' "$block" | grep -qE '^      start_period: 60s$' || fail "compose.yml: the $tool healthcheck has no start_period: 60s"
  printf '%s\n' "$block" | grep -qE '^      start_interval: 1s$' || fail "compose.yml: the $tool healthcheck has no start_interval: 1s"
done

# 14b. BBUI: the same early checks, so that `up --wait` does not wait for the image's 10 s, and Apache
#      waits for it. LAB_PROPOSED reaches the site, on by default (LAB_PROPOSED=0: today's packs).
service() { awk -v t="  $1:" '$0 == t {f=1; next} f && /^  [a-z]/ {f=0} f' lab/compose.yml; }
for line in "start_period: 30s" "start_interval: 1s" "interval: 30s"; do
  service bbui | grep -qxF "      $line" || fail "compose.yml: bbui's healthcheck has no $line"
done
service apache | grep -A 1 -xF '      bbui:' | grep -qxF '        condition: service_healthy' || fail "compose.yml: apache does not wait for bbui"
service site | grep -qxF '      LAB_PROPOSED: ${LAB_PROPOSED:-1}' || fail "compose.yml: the site does not get LAB_PROPOSED, 1 by default"

# 15. scenario, reset and logs drive the running demo, on its compose client without the render. Each
#     checks that this worktree's lab runs: none, or another worktree's, is refused with no compose.
site_exec="$demo_base exec -T site node /app/dist-lab/main.js"
for cmd in "scenario gpu" reset logs; do
  name=${cmd%% *}
  : > "$FAKE_LOG"
  code=0
  FAKE_PS="" lab/lab.sh $cmd > "$dir/out" 2>&1 || code=$?
  [ "$code" -eq 1 ] || fail "$name with no lab: exits 1, lab.sh exits $code"
  grep -qxF "lab-$name: no lab is running: make lab-up first" "$dir/out" || fail "$name with no lab: no message"
  no_compose || fail "$name with no lab: called compose"
  : > "$FAKE_LOG"
  code=0
  FAKE_PS=/elsewhere/bbui-ui lab/lab.sh $cmd > "$dir/out" 2>&1 || code=$?
  [ "$code" -eq 1 ] || fail "$name with another lab: exits 1, lab.sh exits $code"
  grep -qxF "lab-$name: the lab of /elsewhere/bbui-ui is running: run it from there" "$dir/out" || fail "$name with another lab: no message naming it"
  no_compose || fail "$name with another lab: called compose"
done

: > "$FAKE_LOG"
FAKE_PS="$here" lab/lab.sh scenario gpu > "$dir/out" 2>&1 || fail "scenario gpu fails"
expect_calls "scenario gpu: one exec on the demo" "$site_exec scenario gpu"
: > "$FAKE_LOG"
FAKE_PS="$here" lab/lab.sh scenario gpu auto > "$dir/out" 2>&1 || fail "scenario gpu auto fails"
expect_calls "scenario gpu auto: one exec on the demo" "$site_exec scenario gpu auto"
: > "$FAKE_LOG"
code=0
FAKE_PS="$here" FAKE_EXEC_STATUS=1 lab/lab.sh scenario gpu > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "scenario gpu, the command fails: lab.sh exits 1, not $code"
: > "$FAKE_LOG"
FAKE_PS="$here" lab/lab.sh reset > "$dir/out" 2>&1 || fail "reset fails"
expect_calls "reset: one exec on the demo" "$site_exec reset"
: > "$FAKE_LOG"
FAKE_PS="$here" lab/lab.sh logs > "$dir/out" 2>&1 || fail "logs fails"
expect_calls "logs: follows the site's log" "$demo_base logs --follow --tail 100 site"

# Two labs run, another worktree's and this one's: this one's commands run.
: > "$FAKE_LOG"
FAKE_PS="$(printf '%s\n%s' /elsewhere/bbui-ui "$here")" lab/lab.sh reset > "$dir/out" 2>&1 || fail "two labs run: reset fails"
expect_calls "two labs run: reset runs" "$site_exec reset"

# The id is checked first: a missing one exits 2 with or without a lab.
for ps in "" "$here" /elsewhere/bbui-ui; do
  : > "$FAKE_LOG"
  code=0
  FAKE_PS="$ps" lab/lab.sh scenario > "$dir/out" 2>&1 || code=$?
  [ "$code" -eq 2 ] || fail "FAKE_PS='$ps': scenario with no id exits 2, lab.sh exits $code"
  grep -qxF "lab-scenario: name the scenario: make lab-scenario S=gpu (or rack, plan), AUTO=1 for autoplay" "$dir/out" || fail "FAKE_PS='$ps': scenario with no id: no message"
  no_compose || fail "FAKE_PS='$ps': scenario with no id called compose"
done

# 16. The demo's Grafana reaches nothing outside the lab and keeps no admin:admin behind.
for setting in "GF_AUTH_ANONYMOUS_ENABLED: 'true'" "GF_AUTH_ANONYMOUS_ORG_ROLE: Editor" \
  "GF_AUTH_DISABLE_LOGIN_FORM: 'true'" "GF_AUTH_BASIC_ENABLED: 'false'" \
  "GF_SECURITY_DISABLE_INITIAL_ADMIN_CREATION: 'true'" "GF_PLUGINS_PREINSTALL_DISABLED: 'true'" \
  "GF_ANALYTICS_REPORTING_ENABLED: 'false'" "GF_ANALYTICS_CHECK_FOR_UPDATES: 'false'" \
  "GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES: 'false'" "GF_NEWS_NEWS_FEED_ENABLED: 'false'" \
  'GF_SERVER_ROOT_URL: http://127.0.0.1:${LAB_GRAFANA_PORT:?}/' "GF_LOG_MODE: console" \
  "GF_SERVER_DOMAIN: 127.0.0.1" "GF_SERVER_ENFORCE_DOMAIN: 'true'"; do
  grep -qxF "      $setting" lab/compose.demo.yml || fail "compose.demo.yml: no '$setting' in grafana's environment"
done

# 16b. Prometheus allows no cross-origin page (its default regex, .*, allows every one).
grep -qxF -- '      - --web.cors.origin=^$' lab/compose.yml || fail "compose.yml: Prometheus has no --web.cors.origin=^\$"

# 16c. Grafana writes only to its volume and its /tmp: its root is read-only, and so is the mount of
#      its data sources.
grafana_block=$(awk '$0 == "  grafana:" {f=1; next} f && /^  [a-z]/ {f=0} f' lab/compose.demo.yml)
printf '%s\n' "$grafana_block" | grep -qxF '    read_only: true' || fail "compose.demo.yml: grafana has no read_only: true"
printf '%s\n' "$grafana_block" | grep -qxF '      - ./config/grafana/provisioning/datasources:/etc/grafana/provisioning/datasources:ro' || fail "compose.demo.yml: grafana's data sources are not mounted :ro"

# 17. Only the demo publishes ports, each on 127.0.0.1 and from a variable lab.sh sets and checks.
ports=$(grep -E '^ +- .*:[0-9]+$' lab/compose.demo.yml | grep -E '^ +- [0-9.$]' || true)
[ "$(grep -c '^ *ports:' lab/compose.demo.yml)" -eq 4 ] || fail "compose.demo.yml: not four ports: keys (apache, prometheus, alertmanager, grafana)"
[ "$(printf '%s\n' "$ports" | grep -c .)" -eq 4 ] || fail "compose.demo.yml: not four published ports"
printf '%s\n' "$ports" | grep -vE '^ +- 127\.0\.0\.1:\$\{LAB_[A-Z]+_PORT:\?\}:[0-9]+$' | grep -q . && fail "compose.demo.yml: a port is not 127.0.0.1:\${LAB_…_PORT:?}:<port>"
for f in lab/compose.yml lab/compose.test.yml; do
  ! grep -qE '^ +ports:' "$f" || fail "$f publishes a port"
done

# 18. The demo's data lives in five named volumes, each on its service's data path.
for mount in "prometheus:/prometheus" "alertmanager:/alertmanager" "loki:/loki" \
  "grafana:/var/lib/grafana" "bbui:/var/lib/bluebanquise-ui"; do
  grep -qxF "      - $mount" lab/compose.demo.yml || fail "compose.demo.yml: no volume mount $mount"
done
volumes=$(awk '/^volumes:/ {f=1; next} f && /^[a-z]/ {f=0} f' lab/compose.demo.yml | tr -d ' ' | sort | tr '\n' ' ')
[ "$volumes" = "alertmanager:{} bbui:{} grafana:{} loki:{} prometheus:{} " ] || fail "compose.demo.yml: the named volumes are '$volumes'"

[ "$status" -eq 0 ] && echo "ok: make lab-test tears its lab down on every exit and keeps the tests' exit status; lab-up keeps one lab per machine, and lab-test-slow, the browser tests, the outage run, the two images, the SIGHUP order, lab-check, the tmpfs modes, the tools' healthchecks, lab-down, lab-scenario, lab-reset and lab-logs are checked"
exit "$status"
