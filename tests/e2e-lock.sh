#!/usr/bin/env bash
# Runs a command while holding the machine lock, so that two heavy runs on one machine (make check,
# an image build, the e2e or the lab tests) take turns instead of saturating it. The lock file is
# $E2E_LOCK (the Makefile sets it). The lock is held on file descriptor 9, which the command inherits
# through exec, so it is released when the command ends. The exit status is the command's.
# Usage: tests/e2e-lock.sh <command...>
set -euo pipefail

: "${E2E_LOCK:?E2E_LOCK is not set (run through make, or set it to a lock file path)}"
if ! command -v flock > /dev/null; then
  echo "e2e-lock: flock (util-linux) is needed to run make check, the image builds and the e2e and lab tests one at a time" >&2
  exit 1
fi

if [ -L "$E2E_LOCK" ]; then
  echo "e2e-lock: $E2E_LOCK is a symbolic link, refusing to use it as the lock" >&2
  exit 1
fi
# One lock file, one name, whatever way its path was written: the e2e runs label their containers and
# their networks with it.
E2E_LOCK="$(cd "$(dirname "$E2E_LOCK")" && pwd -P)/$(basename "$E2E_LOCK")"
export E2E_LOCK
# This run, its parent or a process further up that has the lock file open holds the lock: an outer
# flock on it around a make target that takes it (with -o, the lock is not handed down, so the
# parents are read too), or a locked command that starts another locked one. Taking it here would
# wait for that process, which waits for this run, for ever, and every other heavy run of the
# machine would wait behind them: stop instead. The open files are read in /proc (Linux; elsewhere,
# or for a process of another user, nothing matches).
pid=$$
while [ -n "$pid" ] && [ "$pid" -gt 1 ]; do
  for fd in /proc/"$pid"/fd/*; do
    if [ "$fd" -ef "$E2E_LOCK" ]; then
      echo "e2e-lock: a parent of this run has $E2E_LOCK open, so taking it here would wait on itself: run the make target without an outer flock on that file" >&2
      exit 1
    fi
  done
  pid=$(sed -n 's/^PPid:[[:space:]]*//p' /proc/"$pid"/status 2> /dev/null || true)
done
# A lock file this user cannot write (another user's, in /tmp) is opened read-only: flock locks it
# just the same, so the users of one machine take turns too.
{ exec 9>> "$E2E_LOCK"; } 2> /dev/null || exec 9< "$E2E_LOCK"
if ! flock -n 9; then
  echo "e2e-lock: another heavy run holds $E2E_LOCK, waiting for it to end" >&2
  flock 9
fi
# With the lock held, no e2e run of this lock is alive: a container that carries it was left by one
# that was killed outright (SIGKILL runs no trap, see tests/teardown.sh), and would run beside this
# one. The same for its network. Only the e2e scripts set that label. Without docker, or with a daemon
# that does not answer, there is nothing to remove here: the command says so itself if it needs it.
leftovers=$(docker ps -aq --filter "label=org.bluebanquise-ui.e2e-lock=$E2E_LOCK" 2> /dev/null || true)
if [ -n "$leftovers" ]; then
  echo "e2e-lock: removing the containers a killed e2e run left behind" >&2
  # shellcheck disable=SC2086 # One id per word.
  docker rm -f $leftovers > /dev/null || true
fi
# After the containers: docker refuses to remove a network that a running one is still on. The network
# of make test-e2e, which compose names after the worktree, has no label: make dev is on it too.
networks=$(docker network ls -q --filter "label=org.bluebanquise-ui.e2e-lock=$E2E_LOCK" 2> /dev/null || true)
if [ -n "$networks" ]; then
  echo "e2e-lock: removing the networks a killed e2e run left behind" >&2
  # shellcheck disable=SC2086 # One id per word.
  docker network rm $networks > /dev/null || true
fi
exec "$@"
