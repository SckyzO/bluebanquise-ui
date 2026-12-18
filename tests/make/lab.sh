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
# FAKE_DOWN_STATUS (0 by default). With FAKE_RUN_UNTIL, `run` blocks until that file exists, and
# `down` creates it: down removes the runner's container, which ends the run. A run also ends once
# the check's files are gone, so that it never outlives the check.
printf '%s\n' "$*" >> "$FAKE_LOG"
for arg in "$@"; do
  case "$arg" in
    up) exit "${FAKE_UP_STATUS:-0}" ;;
    run)
      if [ -n "${FAKE_RUN_UNTIL:-}" ]; then
        until [ -e "$FAKE_RUN_UNTIL" ] || [ ! -e "$FAKE_LOG" ]; do sleep 0.05; done
      fi
      exit "${FAKE_RUN_STATUS:-0}"
      ;;
    down)
      if [ -n "${FAKE_RUN_UNTIL:-}" ]; then : > "$FAKE_RUN_UNTIL"; fi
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

# 1. The tests fail: their exit status is make's, after the lab is up, and the lab is torn down.
: > "$FAKE_LOG"
code=0
FAKE_RUN_STATUS=3 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 3 ] || fail "the tests exit 3, lab.sh exits $code"
[ "$(cat "$FAKE_LOG")" = "$(printf '%s\n' "$up" "$run" "$down")" ] ||
  fail "the tests exit 3: up, run, then down, under -p $project"

# 2. The lab does not come up: no tests, the lab is torn down, and the exit status says so.
: > "$FAKE_LOG"
code=0
FAKE_UP_STATUS=1 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 1 ] || fail "up exits 1, lab.sh exits $code"
[ "$(cat "$FAKE_LOG")" = "$(printf '%s\n' "$up" "$down")" ] ||
  fail "up fails: down without run"

# 3. Interrupted (TERM) while the tests run: down at once, and a non-zero exit status.
: > "$FAKE_LOG"
FAKE_RUN_UNTIL="$dir/released" lab/lab.sh test > "$dir/out" 2>&1 &
lab=$!
pids+=("$lab")
wait_for "the tests to run" grep -qxF "$run" "$FAKE_LOG" || exit 1
kill -TERM "$lab"
ended() { ! kill -0 "$lab" 2> /dev/null; }
if wait_for "lab.sh to end after TERM" ended; then
  code=0
  wait "$lab" || code=$?
  [ "$code" -ne 0 ] || fail "TERM: lab.sh exits 0"
  [ "$(cat "$FAKE_LOG")" = "$(printf '%s\n' "$up" "$run" "$down")" ] ||
    fail "TERM: up, run, then down"
else
  fail "TERM: lab.sh did not end"
fi

# 4. The tests pass but the lab cannot be torn down: that fails, and says which project is left.
: > "$FAKE_LOG"
code=0
FAKE_DOWN_STATUS=1 lab/lab.sh test > "$dir/out" 2>&1 || code=$?
[ "$code" -ne 0 ] || fail "down fails, yet lab.sh exits 0"
grep -qF "could not tear down $project" "$dir/out" || fail "down fails: no message naming $project"

[ "$status" -eq 0 ] && echo "ok: make lab-test tears its lab down on every exit and keeps the tests' exit status"
exit "$status"
