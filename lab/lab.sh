#!/usr/bin/env bash
# The lab's compose projects, driven by make. Usage: lab/lab.sh image | test | up | down | clean
#
#   image The site image built (make lab-image), under the tag compose runs.
#   test  The lab tests (make lab-test): the lab under a project of this worktree's own, the tests
#         from the runner on its network, then the project down, whatever happened. The exit
#         status is the tests', or up's when the lab does not come up.
#   up    The demo (make lab-up): the project bbui-lab, one per machine, on 127.0.0.1:18080.
#   down  The demo stopped, its volumes kept (make lab-down).
#   clean The demo stopped and its volumes dropped (make lab-clean).
#
# The host needs docker and git.
set -euo pipefail

cd "$(dirname "$0")/.."
# The containers carry this path (org.bluebanquise-ui.lab.worktree), and the runner mounts it.
LAB_WORKTREE=$(pwd -P)
LAB_UID=$(id -u)
LAB_GID=$(id -g)
# One tag per worktree (the 8 hex of its path, as the test project's name has), so that another
# worktree's build never replaces the site this one runs. LAB_SITE_IMAGE overrides it. Git is a host
# requirement, sha256sum is not.
worktree_hash=$(printf '%s' "$LAB_WORKTREE" | git hash-object --stdin | cut -c1-8)
LAB_SITE_IMAGE=${LAB_SITE_IMAGE:-bluebanquise-ui-lab-site:$worktree_hash}
export LAB_WORKTREE LAB_UID LAB_GID LAB_SITE_IMAGE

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

# The compose client of the demo. Its project name is the same for every worktree, which is why up
# checks whose lab runs.
demo=(docker compose -p bbui-lab -f lab/compose.yml -f lab/compose.demo.yml)

lab_test() {
  project="bbui-lab-test-$worktree_hash"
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

lab_up() {
  local port="${LAB_HTTP_PORT:-18080}"
  if [ "$port" = 8080 ]; then
    echo "lab-up: port 8080 is the demo's, set LAB_HTTP_PORT to another one" >&2
    exit 1
  fi
  # A second worktree's up would replace the running demo with its own files: refuse it, and name
  # the worktree whose lab runs.
  local other
  other=$(docker ps --filter label=com.docker.compose.project=bbui-lab \
    --format '{{.Label "org.bluebanquise-ui.lab.worktree"}}' | grep -vxF -e "$LAB_WORKTREE" -e '' | sort -u | head -n 1 || true)
  if [ -n "$other" ]; then
    echo "lab-up: the lab of $other is running: run make lab-down there first" >&2
    exit 1
  fi
  export LAB_HTTP_PORT="$port"
  "${demo[@]}" up -d --wait --wait-timeout 60
  local pack
  for pack in supervision operation slurm; do
    echo "http://127.0.0.1:$port/webui/$pack/"
  done
  echo "Logins: lab/users/users.yml"
}

case "${1:-}" in
  image) docker build -t "$LAB_SITE_IMAGE" -f lab/site/Dockerfile . ;;
  test) lab_test ;;
  up) lab_up ;;
  down) "${demo[@]}" down ;;
  clean) "${demo[@]}" down --volumes --remove-orphans ;;
  *)
    echo "usage: lab/lab.sh image | test | up | down | clean" >&2
    exit 2
    ;;
esac
