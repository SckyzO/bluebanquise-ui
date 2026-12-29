#!/usr/bin/env bash
# make test-e2e, test-e2e-image, test-screens, docs-pictures and test-pg, stopped while their tests
# run, must take their containers with them, and so must docker/db-image.sh, which make
# test-e2e-image runs last: the machine lock is free again as soon as the target ends, and a container
# left behind would run beside the next heavy run. Checked with a stand-in docker first in PATH, in
# which a container is a file that outlives the client that started it, as a real one does.
# The same for the private network of each.
# A run killed outright (SIGKILL) cannot clean up: the next one that takes the lock does, and leaves
# every other container and network alone. (tests/make/lab.sh checks the same of make lab-test.) No
# docker is needed. Conditions are polled with a deadline, no fixed sleep.
set -euo pipefail

cd "$(dirname "$0")/../.."
. tests/make/wait-for.sh

dir=$(mktemp -d)
# The scripts killed below cannot remove their own temporary directories: this test's cleanup does.
export TMPDIR="$dir"
pids=()
cleanup() {
  for p in "${pids[@]}"; do kill "$p" 2> /dev/null || true; done
  rm -f "$kept"
  rmdir test-results/pictures 2> /dev/null || true
  # The stand-in's clients end with their container's file.
  rm -rf "$dir"
}
trap cleanup EXIT

mkdir "$dir/bin"
cat > "$dir/bin/docker" << 'EOF'
#!/usr/bin/env bash
# The stand-in docker. $FAKE/up holds a file per container, named after it (anonymous-<pid> without
# --name), with its label and its network inside; $FAKE/nets one per network, with its label. As the
# real one, it refuses to remove a network that a container is still on. Without FAKE_BLOCK=1 a
# container in the foreground ends at once. docker run's client lasts as long as its container and
# ignores TERM: the real one hands TERM to the container, whose PID 1 may ignore it. compose run's
# client ends on TERM and leaves its container, which compose down removes only with
# --remove-orphans.
# FAKE_LATE=1: the foreground container only comes up after a first removal has found nothing.
# FAKE_DOWN_FAILS=1: the first compose down fails. FAKE_STUCK=1: docker rm removes nothing.
# FAKE_NET_STUCK=1: docker network rm removes nothing.
printf '%s\n' "$*" >> "$FAKE/log"
remove_network() { # name
  if [ "${FAKE_NET_STUCK:-}" = 1 ] || grep -qxF -- "network=$1" "$FAKE"/up/* 2> /dev/null; then return 1; fi
  rm -f "$FAKE/nets/$1"
}
foreground() { # container, label, network
  if [ "${FAKE_BLOCK:-}" != 1 ]; then exit "${FAKE_RUN_STATUS:-0}"; fi
  trap '' TERM
  : > "$FAKE/client"
  if [ "${FAKE_LATE:-}" = 1 ]; then
    until [ -e "$FAKE/removal" ] || [ ! -d "$FAKE" ]; do sleep 0.05; done
  fi
  printf '%s\n' "$2" "network=$3" > "$FAKE/up/$1"
  if [ "$1" = compose-playwright ]; then trap 'exit 143' TERM; fi
  while [ -e "$FAKE/up/$1" ]; do sleep 0.05; done
  exit 137
}
case "$1" in
  compose)
    case " $* " in
      *' run '*)
        # As docker-compose.yml labels them.
        label="org.bluebanquise-ui.e2e-lock=${E2E_RUN_LOCK:-}"
        # Not labelled: make dev is on it too, and compose would make it again for each of the two.
        echo > "$FAKE/nets/compose-default"
        printf '%s\n' "$label" network=compose-default > "$FAKE/up/compose-dev"
        foreground compose-playwright "$label" compose-default
        ;;
      *' down '*)
        if [ "${FAKE_DOWN_FAILS:-}" = 1 ] && [ ! -e "$FAKE/failed" ]; then
          : > "$FAKE/failed"
          exit 1
        fi
        rm -f "$FAKE/up/compose-dev"
        case " $* " in *' --remove-orphans '*) rm -f "$FAKE/up/compose-playwright" ;; esac
        remove_network compose-default
        : > "$FAKE/removal"
        ;;
    esac
    ;;
  run)
    name="anonymous-$$" detached= label= network=
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --name) name="$2" ;;
        --label) label="$2" ;;
        --network) network="$2" ;;
        -d) detached=1 ;;
      esac
      shift
    done
    if [ -z "$detached" ]; then foreground "$name" "$label" "$network"; fi
    printf '%s\n' "$label" "network=$network" > "$FAKE/up/$name"
    ;;
  ps)
    call="$*"
    (cd "$FAKE/up" && grep -lxF -- "${call##*--filter label=}" * 2> /dev/null) || true
    ;;
  rm)
    shift
    if [ "${FAKE_STUCK:-}" = 1 ]; then exit 1; fi
    for name in "$@"; do rm -f "$FAKE/up/$name"; done
    : > "$FAKE/removal"
    ;;
  network)
    case "$2" in
      create)
        label=
        if [ "$3" = --label ]; then label="$4"; fi
        echo "$label" > "$FAKE/nets/${*: -1}"
        ;;
      ls)
        call="$*"
        (cd "$FAKE/nets" && grep -lxF -- "${call##*--filter label=}" * 2> /dev/null) || true
        ;;
      rm)
        shift 2
        code=0
        for name in "$@"; do remove_network "$name" || code=1; done
        exit "$code"
        ;;
    esac
    ;;
  # What docker/e2e-image.sh reads from the image and its containers before it runs Playwright.
  inspect)
    case "$*" in
      *Labels*) echo https://github.com/SckyzO/bluebanquise-ui ;;
      *) echo healthy ;;
    esac
    ;;
  exec)
    case "$*" in *licenses.txt) echo OFL-1.1 && exit 0 ;; esac
    case "$2" in
      *-good) printf '%s' '{"nodeMapStyle":{"preset":"bluebanquise"}}' ;;
      *) printf '%s' '{"kpis":{"gpuAllocated":"avg(gpu_util{job=\"dcgm\"})"}}' ;;
    esac
    ;;
  logs) case "$2" in *-kpi) echo 'stops being read two releases from now' ;; esac ;;
esac
exit 0
EOF
chmod +x "$dir/bin/docker"
export PATH="$dir/bin:$PATH"
export SCREENS_BASE=HEAD
# Folders of this test's: the scripts empty theirs, which hold the report of the last real run.
export SCREENS_RESULTS="test-results/screens-teardown-test-$$"
export PICTURES_RESULTS="test-results/pictures-teardown-test-$$"
kept="test-results/pictures/teardown-test-$$"
mkdir -p test-results/pictures
: > "$kept"
# Run from make check, MAKEFLAGS and friends would hand its flags to these makes.
unset MAKEFLAGS MFLAGS MAKELEVEL

status=0
fail() {
  {
    echo "FAIL: $1"
    echo "  docker calls:"
    sed 's/^/  | /' "$FAKE/log"
    echo "  make said:"
    sed 's/^/  | /' "$dir/out"
  } >&2
  status=1
}
fresh() { # a new world for the stand-in
  export FAKE="$dir/$1"
  mkdir -p "$FAKE/up" "$FAKE/nets"
  : > "$FAKE/log"
  # A lock per case: a client left behind keeps the lock it inherited.
  export E2E_LOCK="$FAKE/lock"
}
# What a case runs, in $command: a make target, or docker/db-image.sh, which the make target reaches
# only once its Playwright run has ended.
command_of() { # target or script
  case "$1" in
    *.sh) command=(tests/e2e-lock.sh "$1" image) ;;
    *) command=(make -s --no-print-directory "$1") ;;
  esac
}
left() { find "$FAKE/up" -type f -printf '%f '; }
networks_left() { find "$FAKE/nets" -type f -printf '%f '; }

# 1. TERM to make, as a session that stops its run sends it: no container is left once make has
#    ended, the lock is free and the exit status is not 0. The same when the signal comes before
#    the tests' container exists: a single removal finds nothing, and the container starts after it.
make_ended() { ! kill -0 "$run" 2> /dev/null; }
client_started() { [ -e "$FAKE/client" ]; }
client_up() { [ -n "$(find "$FAKE/up" -name '*playwright*' -o -name '*-vitest' -o -name '*-hash' -o -name 'anonymous-*')" ]; }
lock_free() { flock -n "$E2E_LOCK" true; }
for target in test-e2e test-e2e-image test-screens docs-pictures test-pg docker/db-image.sh; do
  command_of "$target"
  for late in 0 1; do
    what="$target, TERM $([ "$late" = 1 ] && echo before || echo while) its tests run"
    fresh "${target##*/}-$late"
    FAKE_BLOCK=1 FAKE_LATE="$late" "${command[@]}" > "$dir/out" 2>&1 &
    run=$!
    pids+=("$run")
    if [ "$late" = 1 ]; then started=client_started; else started=client_up; fi
    if ! wait_for "$target to start its tests" "$started"; then
      kill -TERM "$run"
      fail "$what: they never started"
      continue
    fi
    kill -TERM "$run"
    if ! wait_for "$target to end" make_ended; then
      fail "$what: it does not end"
      rm -rf "$FAKE/up"
      continue
    fi
    code=0
    wait "$run" || code=$?
    [ "$code" -ne 0 ] || fail "$what: exits 0"
    wait_for "the lock" lock_free || fail "$what: the lock is still held"
    [ -z "$(left)" ] || fail "$what: still running after it ended: $(left)"
    [ -z "$(networks_left)" ] || fail "$what: its network is still there after it ended: $(networks_left)"
    # Lets a client that was left behind end.
    rm -rf "$FAKE/up"
  done
done
rm -rf "$SCREENS_RESULTS" "$PICTURES_RESULTS"

# 1b. A removal that fails once is tried again, and the exit status stays the signal's.
fresh down-fails
FAKE_BLOCK=1 FAKE_DOWN_FAILS=1 tests/e2e-dev.sh > "$dir/out" 2>&1 &
run=$!
pids+=("$run")
if wait_for "e2e-dev.sh to start Playwright" client_up; then
  kill -TERM "$run"
  wait_for "e2e-dev.sh to end" make_ended || fail "a removal that fails once: e2e-dev.sh does not end"
  code=0
  wait "$run" || code=$?
  [ "$code" -eq 143 ] || fail "a removal that fails once: exits $code, not 143"
  [ -z "$(left)" ] || fail "a removal that fails once: still running: $(left)"
else
  fail "a removal that fails once: Playwright never started"
fi

# 1c. A container that cannot be removed does not keep the run, and the machine lock with it, for ever.
fresh stuck
FAKE_BLOCK=1 FAKE_STUCK=1 TEARDOWN_SECONDS=1 tests/e2e-lock.sh docker/e2e-image.sh image > "$dir/out" 2>&1 &
run=$!
pids+=("$run")
if wait_for "e2e-image.sh to start Playwright" client_up; then
  kill -TERM "$run"
  wait_for "e2e-image.sh to end" make_ended || fail "a container that cannot be removed: e2e-image.sh does not end"
  wait_for "the lock" lock_free || fail "a container that cannot be removed: the lock is still held"
else
  fail "a container that cannot be removed: Playwright never started"
fi
rm -rf "$FAKE/up"

# 2. A run killed outright, client and all, leaves its containers and its network: the next run that
#    takes the lock, whichever it is, removes them before it starts, and says so. Those that are not an
#    e2e run's, or are that of a run under another lock, stay. So does the compose network of make
#    test-e2e, which has one name per worktree: the next make test-e2e takes it down.
for target in test-e2e test-e2e-image test-screens docs-pictures test-pg docker/db-image.sh; do
  command_of "$target"
  fresh "${target##*/}-killed"
  FAKE_BLOCK=1 setsid "${command[@]}" > "$dir/out" 2>&1 &
  run=$!
  pids+=("$run")
  if ! wait_for "$target to start its tests" client_up; then
    fail "$target, then SIGKILL: its tests never started"
    continue
  fi
  kill -KILL -- "-$run"
  wait "$run" 2> /dev/null || true
  [ -n "$(left)" ] || fail "$target, then SIGKILL: nothing left, so this checks nothing"
  [ -n "$(networks_left)" ] || fail "$target, then SIGKILL: no network left, so this checks nothing"
  : > "$FAKE/up/bbui-demo"
  echo "org.bluebanquise-ui.e2e-lock=" > "$FAKE/up/make-dev"
  echo "org.bluebanquise-ui.e2e-lock=$E2E_LOCK-other" > "$FAKE/up/other-lock"
  cp "$FAKE"/up/{bbui-demo,make-dev,other-lock} "$FAKE/nets/"
  # shellcheck disable=SC2016 # Expanded by the inner shell.
  tests/e2e-lock.sh sh -c 'ls "$FAKE/up" > "$FAKE/seen"; ls "$FAKE/nets" > "$FAKE/seen-nets"' > "$dir/out" 2>&1 || fail "the run after a killed $target fails"
  [ "$(tr '\n' ' ' < "$FAKE/seen")" = "bbui-demo make-dev other-lock " ] || fail "the run after a killed $target starts beside: $(tr '\n' ' ' < "$FAKE/seen")"
  grep -q '^e2e-lock: removing the containers a killed e2e run left behind$' "$dir/out" || fail "the run after a killed $target does not say what it removes"
  if [ "$target" = test-e2e ]; then
    kept_networks="bbui-demo compose-default make-dev other-lock "
  else
    kept_networks="bbui-demo make-dev other-lock "
    grep -q '^e2e-lock: removing the networks a killed e2e run left behind$' "$dir/out" || fail "the run after a killed $target does not say that it removes its network"
  fi
  [ "$(tr '\n' ' ' < "$FAKE/seen-nets")" = "$kept_networks" ] || fail "the run after a killed $target starts beside the networks: $(tr '\n' ' ' < "$FAKE/seen-nets")"
done
[ "$(grep -c "org.bluebanquise-ui.e2e-lock: '\${E2E_RUN_LOCK:-}'" docker-compose.yml)" -eq 2 ] || fail "docker-compose.yml does not label both services"

# 2a. A network that cannot be removed does not stop the next run, nor change its exit status.
fresh network-stuck
echo "org.bluebanquise-ui.e2e-lock=$E2E_LOCK" > "$FAKE/nets/stuck"
code=0
FAKE_NET_STUCK=1 tests/e2e-lock.sh sh -c 'exit 7' > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 7 ] || fail "a network that cannot be removed: the next run exits $code, not its command's 7"

# 2b. A run still going, in this worktree or another, holds the lock: a run that waits for it leaves
#     its container and its network alone, and removes them only once the lock is free.
fresh live
label="org.bluebanquise-ui.e2e-lock=$E2E_LOCK"
printf '%s\n' "$label" network=live > "$FAKE/up/live"
echo "$label" > "$FAKE/nets/live"
flock "$E2E_LOCK" sh -c 'touch "$0/held"; until [ -e "$0/release" ] || [ ! -d "$0" ]; do sleep 0.05; done' "$FAKE" &
holder=$!
pids+=("$holder")
held() { [ -e "$FAKE/held" ]; }
waits() { grep -q '^e2e-lock: another heavy run holds ' "$dir/out"; }
wait_for "a live run to hold the lock" held || fail "a live run: it never held the lock"
tests/e2e-lock.sh true > "$dir/out" 2>&1 &
run=$!
pids+=("$run")
wait_for "the next run to wait" waits || fail "a live run: the next one does not wait"
[ "$(left)$(networks_left)" = "live live " ] || fail "a live run: the next one, waiting for the lock, removed what it uses"
: > "$FAKE/release"
wait "$holder" "$run" || fail "a live run: the next one fails"
[ -z "$(left)$(networks_left)" ] || fail "a live run that has ended: the next one leaves $(left)$(networks_left)"

# 2c. The label names the lock file, not the way its path was written: one relative path in two
#     directories is two locks, and a run under one leaves the live containers of the other alone.
fresh relative-lock
root=$(pwd -P)
mkdir "$FAKE/a" "$FAKE/b"
# shellcheck disable=SC2016 # Expanded by the inner shells.
run_in() { (cd "$FAKE/$1" && E2E_LOCK=./lock "$root/tests/e2e-lock.sh" bash -c ". '$root/tests/teardown.sh'; $2") > "$dir/out" 2>&1 || fail "a relative E2E_LOCK, run in $1: fails"; }
run_in a 'docker run -d --name of-a --label "$E2E_LABEL" image; docker network create --label "$E2E_LABEL" of-a'
run_in b true
[ "$(left)$(networks_left)" = "of-a of-a " ] || fail "a relative E2E_LOCK: a run under another lock removed a live container or its network"
run_in a true
[ -z "$(left)$(networks_left)" ] || fail "a relative E2E_LOCK: the next run under the same lock leaves $(left)$(networks_left)"

# 3. Not stopped, make test-e2e keeps the tests' verdict and removes its containers just the same.
for tests in 0 1; do
  fresh "verdict-$tests"
  code=0
  FAKE_RUN_STATUS="$tests" make -s --no-print-directory test-e2e > "$dir/out" 2>&1 || code=$?
  if [ "$tests" -eq 0 ]; then
    [ "$code" -eq 0 ] || fail "make test-e2e exits $code when the tests pass"
  else
    [ "$code" -ne 0 ] || fail "make test-e2e exits 0 when the tests fail"
  fi
  [ -z "$(left)" ] || fail "make test-e2e, the tests exit $tests: still running: $(left)"
  [ -z "$(networks_left)" ] || fail "make test-e2e, the tests exit $tests: its network is still there"
done

# 4. The report of the last real run of docs-pictures is still there: make check runs this test.
[ -e "$kept" ] || fail "this test empties test-results/pictures"

[ "$status" -eq 0 ] && echo "ok: make test-e2e, test-e2e-image, test-screens, docs-pictures and test-pg, and docker/db-image.sh, leave no container and no network behind when they are stopped, and the next run removes what a killed one left"
exit "$status"
