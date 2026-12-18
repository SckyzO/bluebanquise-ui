#!/usr/bin/env bash
# The lab's compose projects, driven by make. Usage: lab/lab.sh test
#
#   test  The lab tests (make lab-test): the lab under a project of this worktree's own, the tests
#         from the runner on its network, then the project down, whatever happened. The exit
#         status is the tests', or up's when the lab does not come up.
#
# The host needs docker and git.
set -euo pipefail

cd "$(dirname "$0")/.."
# The containers carry this path (org.bluebanquise-ui.lab.worktree), and the runner mounts it.
LAB_WORKTREE=$(pwd -P)
LAB_UID=$(id -u)
LAB_GID=$(id -g)
export LAB_WORKTREE LAB_UID LAB_GID

# The compose client still running, if a signal cut its wait short.
child=
# Runs a command in the background and waits for it: bash runs a trap only once the command in the
# foreground has ended, while a wait ends as soon as a signal comes.
spawn() {
  "$@" &
  child=$!
  local status=0
  wait "$child" || status=$?
  child=
  return "$status"
}

lab_test() {
  # Git is a host requirement, sha256sum is not.
  project="bbui-lab-test-$(printf '%s' "$LAB_WORKTREE" | git hash-object --stdin | cut -c1-8)"
  compose=(docker compose -p "$project" -f lab/compose.yml -f lab/compose.test.yml)
  trap test_down EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  spawn "${compose[@]}" up -d --wait --wait-timeout 60 || exit
  local status=0
  spawn "${compose[@]}" run --rm runner || status=$?
  exit "$status"
}

# On every exit of lab_test: the project down, the exit status kept. With the runner's profile, so
# that a runner a signal left behind goes too.
test_down() {
  local status=$?
  local down=("${compose[@]}" --profile runner down --volumes --remove-orphans)
  if [ -n "$child" ]; then
    # A signal cut a client short. This down ends a run: it removes the runner's container. An up
    # that had not created the network and containers yet finds nothing removed, goes on and starts
    # the lab: the down below, once the client has ended, removes it. The client's status does not
    # matter, the signal's is the script's.
    "${down[@]}" || true
    wait "$child" 2> /dev/null || true
  fi
  if ! "${down[@]}"; then
    echo "lab-test: could not tear down $project (docker ps -a --filter label=com.docker.compose.project=$project)" >&2
    [ "$status" -ne 0 ] || status=1
  fi
  exit "$status"
}

case "${1:-}" in
  test) lab_test ;;
  *)
    echo "usage: lab/lab.sh test" >&2
    exit 2
    ;;
esac
