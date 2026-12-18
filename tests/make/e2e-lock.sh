#!/usr/bin/env bash
# The e2e and lab test targets run through tests/e2e-lock.sh, so two runs on one machine take
# turns instead of saturating it. Checked with a temporary lock: a second run waits while the
# first holds the lock and says so, it starts when the first ends, and the wrapped command's exit
# status is kept. Conditions are polled with a deadline, no fixed sleep. Needs flock (util-linux).
set -euo pipefail

cd "$(dirname "$0")/../.."

dir=$(mktemp -d)
pids=()
cleanup() {
  : > "$dir/release"
  for p in "${pids[@]}"; do kill "$p" 2> /dev/null || true; done
  rm -rf "$dir"
}
trap cleanup EXIT
export E2E_LOCK="$dir/lock"

status=0
fail() {
  echo "FAIL: $1" >&2
  status=1
}

# wait_for <description> <command...>: poll every 50 ms, give up after 10 s.
wait_for() {
  local what="$1"
  shift
  for _ in $(seq 1 200); do
    "$@" && return 0
    sleep 0.05
  done
  fail "timed out waiting for $what"
  return 1
}
exists() { [ -e "$dir/$1" ]; }

# 1. A first run holds the lock until released.
tests/e2e-lock.sh sh -c "touch '$dir/held'; until [ -e '$dir/release' ]; do sleep 0.05; done" &
pids+=($!)
first=$!
wait_for "the first run to hold the lock" exists held || exit 1

# 2. A second run waits, and says so.
tests/e2e-lock.sh touch "$dir/second" 2> "$dir/second.err" &
pids+=($!)
second=$!
wait_for "the waiting line" grep -q '^e2e-lock: another e2e or lab test run holds .*, waiting for it to end$' "$dir/second.err" || exit 1
exists second && fail "the second run started while the first held the lock"

# 3. Released: both end, and the second has run.
: > "$dir/release"
wait "$first" || fail "the first run did not end cleanly"
wait "$second" || fail "the second run did not end cleanly"
exists second || fail "the second run never ran"

# 4. The wrapped command's exit status is the wrapper's.
code=0
tests/e2e-lock.sh sh -c 'exit 7' || code=$?
[ "$code" -eq 7 ] || fail "exit status of the wrapped command is 7, got $code"

[ "$status" -eq 0 ] && echo "ok: e2e runs take turns under the lock and keep the command's exit status"
exit "$status"
