#!/usr/bin/env bash
# Sourced by the scripts that start the e2e containers (tests/e2e-dev.sh, docker/e2e-image.sh,
# docker/db-image.sh, tests/screens/screens.sh, tests/pictures/pictures.sh, tests/pages/demo.sh,
# tests/speed/speed.sh, tests/pg.sh), so that a run that is stopped takes its containers with it: they
# are the daemon's, and outlive the docker client that started them.
#
# A script runs its long docker commands through spawn, and calls end_child <removal> first thing in
# its EXIT trap. SIGKILL runs no trap: the containers and the networks therefore carry $E2E_LABEL, and
# the next run that takes the lock removes those of a dead one (tests/e2e-lock.sh).
# shellcheck disable=SC2034 # Read by the scripts that source this file.
E2E_LABEL="org.bluebanquise-ui.e2e-lock=${E2E_LOCK:-}"

trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# Set while spawn's command runs, so also when a signal cuts its wait short: $! is its process.
spawning=
# Runs a command in the background and waits for it: bash runs a trap only once the command in the
# foreground has ended, while a wait ends as soon as a signal comes.
spawn() {
  spawning=1
  "$@" &
  local status=0
  wait "$!" || status=$?
  spawning=
  return "$status"
}

# end_child <removal...>: ends the client a signal left behind. The client may not have created its
# container yet, and one removal would then find nothing: repeat it until the client has ended, whether
# it succeeds or not. More signals are ignored from here on, so that they do not cut the removal short:
# after a minute (TEARDOWN_SECONDS), a client that has not ended is killed instead, so that a container
# or a daemon that is stuck does not keep the machine lock. The next run removes what is left.
end_child() {
  trap '' HUP INT TERM
  # A signal between the two lines of spawn leaves no $! yet, or that of a command that has ended.
  local child=${!:-}
  [ -n "$spawning" ] && [ -n "$child" ] || return 0
  kill -TERM "$child" 2> /dev/null || true
  local deadline=$((SECONDS + ${TEARDOWN_SECONDS:-60}))
  while kill -0 "$child" 2> /dev/null; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "teardown: the containers of this run could not be removed" >&2
      kill -KILL "$child" 2> /dev/null || true
      return 0
    fi
    "$@" || true
    sleep 0.2
  done
}
