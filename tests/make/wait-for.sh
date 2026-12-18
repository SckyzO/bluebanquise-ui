# Sourced by the host checks of tests/make/, which wait on conditions, never on a fixed sleep.
# wait_for <description> <command...>: runs the command every 50 ms until it succeeds. After 10 s,
# says what it waited for on stderr and returns 1.
wait_for() {
  local what="$1"
  shift
  for _ in $(seq 1 200); do
    "$@" && return 0
    sleep 0.05
  done
  echo "FAIL: timed out waiting for $what" >&2
  return 1
}
