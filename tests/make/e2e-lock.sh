#!/usr/bin/env bash
# make check, the image builds and the e2e and lab test targets run through tests/e2e-lock.sh, so
# that two heavy runs on one machine take turns instead of saturating it. Checked with a temporary
# lock: a second run waits while the first holds the lock and says so, it starts when the first
# ends, the wrapped command's exit status is kept, and a run whose parent holds the lock stops
# instead of waiting on itself. Then the targets, with a stand-in docker: make check holds the lock
# once for all its steps, every image build and test run holds it (make test-screens once for its
# builds and runs, cleaning up after itself), no server does, no target waits on itself, and make
# check installs first when node_modules is behind pnpm-lock.yaml. Conditions are polled with a
# deadline, no fixed sleep. Needs flock (util-linux) and timeout (coreutils).
set -euo pipefail

cd "$(dirname "$0")/../.."
. tests/make/wait-for.sh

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
wait_for "the waiting line" grep -q '^e2e-lock: another heavy run holds .*, waiting for it to end$' "$dir/second.err" || exit 1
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

# 5. A lock file that is a symbolic link is refused: the command does not run and the link's
#    target is left alone (a predictable path in /tmp must not let another user aim a run at a file).
printf 'keep\n' > "$dir/target"
ln -s "$dir/target" "$dir/link"
code=0
E2E_LOCK="$dir/link" tests/e2e-lock.sh touch "$dir/ran-link" 2> "$dir/link.err" || code=$?
[ "$code" -eq 1 ] || fail "a symbolic link as lock: exit status 1 expected, got $code"
grep -q 'is a symbolic link, refusing to use it as the lock' "$dir/link.err" || fail "a symbolic link as lock: no refusal message"
exists ran-link && fail "a symbolic link as lock: the command ran"
[ "$(cat "$dir/target")" = keep ] || fail "a symbolic link as lock: the target was modified"

# 6. An existing lock file keeps its contents: opening it does not truncate it.
printf 'keep\n' > "$dir/lock2"
E2E_LOCK="$dir/lock2" tests/e2e-lock.sh true || fail "an existing lock file: the run failed"
[ "$(cat "$dir/lock2")" = keep ] || fail "an existing lock file was truncated"

# 6b. A lock file this user cannot write (another user's, in /tmp) still makes runs take turns: it is
#     opened read-only, which flock locks just the same.
: > "$dir/lock-ro"
chmod 444 "$dir/lock-ro"
# shellcheck disable=SC2016 # $E2E_LOCK is the inner shell's.
out=$(E2E_LOCK="$dir/lock-ro" tests/e2e-lock.sh sh -c 'if flock -n "$E2E_LOCK" true; then echo free; else echo held; fi' 2>&1) || fail "a read-only lock file: the run failed: $out"
[ "$out" = held ] || fail "a read-only lock file: the command did not run under the lock: $out"

# 7. A run whose parent, or a process further up, already has the lock open stops at once and says
#    so, instead of waiting on itself for ever, and every other run of the machine behind it: an
#    outer flock on the lock around a target that takes it, with -o (the lock not handed down) or
#    not, or a locked command that starts another locked one. The inner command does not run.
nested() { # <what> <command...>
  local what="$1" code=0
  shift
  timeout 10 "$@" 2> "$dir/nested.err" || code=$?
  [ "$code" -eq 1 ] || fail "$what: exit status 1 expected, got $code (124: it waited on itself)"
  grep -q '^e2e-lock: a parent of this run has .* open, so taking it here would wait on itself' "$dir/nested.err" || fail "$what: no message"
  if exists nested; then fail "$what: the inner command ran"; fi
}
nested "an outer flock on the lock" flock "$E2E_LOCK" tests/e2e-lock.sh touch "$dir/nested"
nested "an outer flock -o on the lock" flock -o "$E2E_LOCK" tests/e2e-lock.sh touch "$dir/nested"
# shellcheck disable=SC2016 # $1 is the inner shell's.
nested "a locked command that starts another" tests/e2e-lock.sh sh -c 'tests/e2e-lock.sh touch "$1"; exit $?' sh "$dir/nested"

# The make targets from here on run with a stand-in docker first in PATH. It logs each call with the
# state of the lock at that moment (held: a parent of the call holds it, free: nobody does) and
# answers FAKE_STATUS, 0 by default, or 1 to a call that FAKE_FAIL (an ERE) matches. With FAKE_HOLD
# set (a directory), each call lasts until another call runs beside it, or 0.3 s, and logs
# "overlap | <call>" when one does.
mkdir "$dir/bin"
cat > "$dir/bin/docker" << 'EOF'
#!/usr/bin/env bash
# The lock's look for what a killed run left (tests/make/e2e-teardown.sh checks it): none, not logged.
if [ "$1" = ps ] || [ "$1 ${2:-}" = 'network ls' ]; then exit 0; fi
if flock -n "$E2E_LOCK" true; then state=free; else state=held; fi
printf '%s | %s\n' "$state" "$*" >> "$FAKE_LOG"
# The containers a script starts and waits for are up at once.
[ "$1" = inspect ] && echo healthy
# packs.sh asks which of its containers still run after the requests: all of them.
[[ "$*" == *" ps --status running --services "* ]] && printf '%s\n' packs bmc
if [ -n "${FAKE_FAIL:-}" ] && grep -qE -- "$FAKE_FAIL" <<< "$*"; then exit 1; fi
if [ -n "${FAKE_HOLD:-}" ]; then
  mkdir -p "$FAKE_HOLD"
  : > "$FAKE_HOLD/$$"
  for _ in $(seq 1 6); do
    if [ "$(find "$FAKE_HOLD" -type f | wc -l)" -gt 1 ]; then
      printf 'overlap | %s\n' "$*" >> "$FAKE_LOG"
      break
    fi
    sleep 0.05
  done
  rm -f "$FAKE_HOLD/$$"
fi
exit "${FAKE_STATUS:-0}"
EOF
chmod +x "$dir/bin/docker"
export PATH="$dir/bin:$PATH"
export FAKE_LOG="$dir/docker.log"
if [ "$(command -v docker)" != "$dir/bin/docker" ]; then
  echo "FAIL: the stand-in docker is not the one in PATH" >&2
  exit 1
fi
# MAKEFLAGS and friends unset: run from make check, they would hand its flags to these makes. The
# deadline turns a make that waits on its own lock into a failure (exit status 124).
mk() { timeout 60 env -u MAKEFLAGS -u MFLAGS -u MAKELEVEL make -s --no-print-directory "$@"; }

# 8. make check takes the lock once, for the whole run, and none of its steps takes it again. With
#    the lock held elsewhere it waits and says so, then runs every step, node_modules checked first.
#    -n prints the steps without running them, but runs check's own line, which starts make again
#    (with -n too) under the lock.
tests/e2e-lock.sh sh -c "touch '$dir/held-check'; until [ -e '$dir/release-check' ] || [ ! -d '$dir' ]; do sleep 0.05; done" &
pids+=($!)
holder=$!
wait_for "another run to hold the lock" exists held-check || exit 1
mk -n check > "$dir/check.out" 2> "$dir/check.err" &
pids+=($!)
check=$!
wait_for "make check to wait for the lock" grep -q '^e2e-lock: another heavy run holds .*, waiting for it to end$' "$dir/check.err" || fail "make check does not wait for the lock"
grep -q 'pnpm lint' "$dir/check.out" && fail "make check ran its steps while another run held the lock"
: > "$dir/release-check"
wait "$holder" || fail "the other run did not end cleanly"
code=0
wait "$check" || code=$?
[ "$code" -eq 0 ] || fail "make -n check exits $code (124: it waited on its own lock)"
locked=$(grep -c 'tests/e2e-lock\.sh' "$dir/check.out" || true)
[ "$locked" -eq 1 ] || fail "make check takes the lock $locked times, not once"
head -n 1 "$dir/check.out" | grep -q '^tests/e2e-lock\.sh make ' || fail "make check does not run its steps under the lock"
sed -n 2p "$dir/check.out" | grep -qF 'cmp -s pnpm-lock.yaml node_modules/.pnpm/lock.yaml' || fail "make check does not check node_modules first"
for step in 'pnpm lint' 'pnpm dead-code' 'prettier --check' 'pnpm typecheck' 'pnpm test' 'tests/make/e2e-lock.sh' 'pnpm build' 'tests/build/chunk-size.sh'; do
  grep -qF "$step" "$dir/check.out" || fail "make check does not run '$step'"
done
[ "$status" -eq 0 ] || sed 's/^/  | /' "$dir/check.out" "$dir/check.err" >&2

# 9. Every image build of every target runs under the lock: a docker build, lab/lab.sh image or
#    lab/packs/packs.sh image, that a target adds outside tests/e2e-lock.sh fails here. -n again: printed, not run.
for target in $(awk -F: '/^[a-zA-Z0-9_-]+:.*##/ {print $1}' Makefile); do
  out=$(mk -n "$target" 2>&1) || fail "make -n $target fails"
  bad=$(grep -E 'docker build|lab/lab\.sh image|lab/packs/packs\.sh image' <<< "$out" | grep -v '^tests/e2e-lock\.sh ' || true)
  [ -z "$bad" ] || fail "make $target builds an image outside the lock: $bad"
done

# 10. The targets run, with the stand-in docker: each ends, so none waits on its own lock; every
#     image build and every test run holds the lock; a server never does, since it would hold it for
#     as long as it runs. lab-test builds the site and then runs the tests: two takes in a row, never
#     one inside the other. (test-e2e-image needs a real image: 9 and image-tags.sh check it.)
real_run() { # <target>
  : > "$FAKE_LOG"
  local code=0
  mk "$1" > "$dir/out" 2>&1 || code=$?
  if [ "$code" -ne 0 ]; then
    fail "make $1 exits $code (124: it waited on its own lock)"
    sed 's/^/  | /' "$dir/out" >&2
  fi
}
# expect <target> <held|free> <ERE> <what>: at least one call matched, each in that state.
expect() {
  local matched
  matched=$(grep -E "^[a-z]+ \| ($3)" "$FAKE_LOG" || true)
  if [ -z "$matched" ] || grep -qv "^$2 | " <<< "$matched"; then
    fail "make $1: $4 does not run with the lock $2"
    sed 's/^/  | /' "$FAKE_LOG" >&2
  fi
}
real_run build-image
expect build-image held 'build ' "the dev image's build"
real_run image
expect image held 'build ' "the build"
real_run run
expect run held 'build ' "the build"
expect run free 'run --rm --read-only ' "the server"
real_run dev
expect dev free 'compose up dev$' "the dev server"
real_run lab-image
expect lab-image held 'build ' "the build"
real_run test-e2e
expect test-e2e held 'compose run --rm playwright ' "the tests"
real_run lab-test
expect lab-test held 'build ' "the site's build"
expect lab-test held 'compose .* run --rm runner$' "the tests"
real_run lab-test-slow
expect lab-test-slow held 'build ' "the site's build"
expect lab-test-slow held 'compose .* run --rm runner pnpm vitest run --config lab/tests/vitest\.slow\.config\.ts$' "the tests"
real_run lab-up
expect lab-up held 'build ' "the site's build"
expect lab-up free 'compose .* up -d --wait ' "the lab"
# The Makefile exports them: the caller's clone and repository are not this test's.
unset PACKS_DIR PACKS_FROM
real_run lab-packs-up
expect lab-packs-up held 'build ' "the images' build"
expect lab-packs-up free 'compose .* up -d --wait ' "the real packs"
# Its results go to a folder of this test's, as test-screens's do below.
packs_results="dist-lab/packs-make-lock-$$"
export LAB_PACKS_RESULTS="$packs_results"
real_run lab-packs
rm -rf "$packs_results"
unset LAB_PACKS_RESULTS
expect lab-packs held 'build ' "the images' build"
expect lab-packs held 'compose .* run --rm runner ' "the comparison"
# test-screens holds the lock once, around both builds and both runs, from a base that exists here,
# and removes what it started. Its pictures go to a folder of this test's, so that make check leaves
# the last real run's alone.
screens_results="test-results/screens-make-test-$$"
export SCREENS_BASE=HEAD SCREENS_RESULTS="$screens_results"
real_run test-screens
expect test-screens held 'build ' "the builds"
expect test-screens held 'run --rm --network .*/playwright test --config tests/screens/' "the pictures and the comparison"
builds=$(grep -c '^held | build ' "$FAKE_LOG" || true)
[ "$builds" -eq 2 ] || fail "make test-screens builds $builds images, not the base's and the working tree's"
runs=$(grep -c '/playwright test --config tests/screens/' "$FAKE_LOG" || true)
[ "$runs" -eq 2 ] || fail "make test-screens runs Playwright $runs times, not on the base and then on the working tree"
grep -q 'SCREENS_SIDE=base .*--update-snapshots=all$' "$FAKE_LOG" || fail "make test-screens does not picture the base first"
grep -q 'SCREENS_SIDE=head .*--update-snapshots=none$' "$FAKE_LOG" || fail "make test-screens does not compare the working tree"
cleaned() { # what: the containers, the network and both images are removed
  expect test-screens held 'rm -f bbui-screens-[0-9]+-playwright bbui-screens-[0-9]+-base bbui-screens-[0-9]+-head$' "$1: the containers' removal"
  expect test-screens held 'network rm bbui-screens-[0-9]+$' "$1: the network's removal"
  expect test-screens held 'image rm [^ ]+-screens-base [^ ]+-screens-head$' "$1: the images' removal"
}
cleaned "a run that passes"
# A working tree that changes a page: the comparison fails, so does the target, and it still cleans up.
: > "$FAKE_LOG"
code=0
FAKE_FAIL='SCREENS_SIDE=head ' mk test-screens > "$dir/out" 2>&1 || code=$?
[ "$code" -ne 0 ] || fail "make test-screens exits 0 when the working tree's pages differ"
grep -q '^screens: the working tree changes what a page shows' "$dir/out" || fail "make test-screens does not say the pages differ"
cleaned "a run that fails"
rm -rf "$screens_results"
unset SCREENS_BASE SCREENS_RESULTS
# The script empties its results folder: one that is not under test-results/, or that . or .. take
# elsewhere, is refused before anything runs. Checked in a copy outside any git repository, so that
# a script that let one through would stop at the base ref, before emptying anything.
shots="$dir/screens-copy"
mkdir -p "$shots/tests/screens" "$shots/victim"
ln -s "$(pwd -P)/Makefile" "$shots/Makefile"
ln -s "$(pwd -P)/tests/e2e-lock.sh" "$shots/tests/e2e-lock.sh"
cp tests/screens/screens.sh "$shots/tests/screens/screens.sh"
cp tests/teardown.sh tests/runtime.sh "$shots/tests/"
cp docker-compose.yml "$shots/"
for bad in . victim "$shots/victim" test-results test-results/ test-results/. test-results/../victim test-results//x; do
  : > "$FAKE_LOG"
  code=0
  (cd "$shots" && SCREENS_RESULTS="$bad" mk test-screens) > "$dir/out" 2>&1 || code=$?
  [ "$code" -ne 0 ] || fail "make test-screens SCREENS_RESULTS=$bad exits 0"
  grep -q '^screens: SCREENS_RESULTS must be a folder under test-results/' "$dir/out" || fail "make test-screens SCREENS_RESULTS=$bad is not refused"
  [ -s "$FAKE_LOG" ] && fail "make test-screens SCREENS_RESULTS=$bad runs docker"
done
[ -d "$shots/victim" ] || fail "a refused SCREENS_RESULTS removed a folder"

# 11. make check installs first when node_modules does not hold what pnpm-lock.yaml records (a merge
#     that changed it), with make install's own command, a frozen install, and only then. pnpm keeps
#     the lockfile it installed in node_modules/.pnpm/lock.yaml. Run in a directory of its own, with
#     this Makefile, so that the worktree's files are left alone.
copy="$dir/copy"
mkdir -p "$copy/node_modules/.pnpm"
ln -s "$(pwd -P)/Makefile" "$copy/Makefile"
printf 'lockfileVersion: a\n' > "$copy/pnpm-lock.yaml"
install=$(cd "$copy" && mk -n install)
[[ "$install" == "docker run "*" pnpm install --frozen-lockfile" ]] || fail "make install is not a frozen install in the dev image: $install"
deps() {
  : > "$FAKE_LOG"
  code=0
  (cd "$copy" && mk deps) > "$dir/out" 2>&1 || code=$?
}
said() { grep -qxF 'deps: node_modules does not match pnpm-lock.yaml, running make install' "$dir/out"; }
installed() { [ "$(sed 's/^[a-z]* | /docker /' "$FAKE_LOG")" = "$install" ]; }

cp "$copy/pnpm-lock.yaml" "$copy/node_modules/.pnpm/lock.yaml"
deps
[ "$code" -eq 0 ] || fail "deps, that lockfile installed: exits $code"
[ -s "$FAKE_LOG" ] && fail "deps, that lockfile installed: installs again"
said && fail "deps, that lockfile installed: says it installs"

printf 'lockfileVersion: b\n' > "$copy/node_modules/.pnpm/lock.yaml"
deps
[ "$code" -eq 0 ] || fail "deps, another lockfile installed: exits $code"
said || fail "deps, another lockfile installed: does not say so"
installed || fail "deps, another lockfile installed: does not run make install's command, once"

rm -rf "$copy/node_modules"
deps
[ "$code" -eq 0 ] || fail "deps, no node_modules: exits $code"
installed || fail "deps, no node_modules: does not run make install's command, once"

export FAKE_STATUS=1
deps
unset FAKE_STATUS
[ "$code" -ne 0 ] || fail "deps, the install fails: exits 0"

# 12. Under make -j too, make check runs its steps one after the other, node_modules first: an install
#     that runs while vitest or tsc read node_modules brings "Cannot find module" back. In the copy,
#     node_modules is behind (11 removed it), and the scripts check runs are stand-ins that pass.
#     The copy is a repository: test-docs asks git for its files.
git init -q "$copy"
mkdir -p "$copy/tests"
ln -s "$(pwd -P)/tests/e2e-lock.sh" "$copy/tests/e2e-lock.sh"
for script in $(cd "$copy" && mk -n test-make test-build); do
  mkdir -p "$copy/$(dirname "$script")"
  printf '#!/bin/sh\nexit 0\n' > "$copy/$script"
  chmod +x "$copy/$script"
done
: > "$FAKE_LOG"
code=0
(cd "$copy" && FAKE_HOLD="$dir/hold" mk -j8 check) > "$dir/out" 2>&1 || code=$?
[ "$code" -eq 0 ] || fail "make -j8 check exits $code"
if grep -q '^overlap | ' "$FAKE_LOG"; then
  fail "make -j8 check runs steps at the same time"
  sed 's/^/  | /' "$FAKE_LOG" >&2
fi
head -n 1 "$FAKE_LOG" | grep -q ' pnpm install --frozen-lockfile$' || fail "make -j8 check does not install first"

[ "$status" -eq 0 ] && echo "ok: heavy runs take turns under the lock, keep the command's exit status and never wait on themselves; make check, the image builds and the test runs hold it, no server does; make check installs when node_modules is behind pnpm-lock.yaml"
exit "$status"
