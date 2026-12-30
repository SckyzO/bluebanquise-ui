#!/usr/bin/env bash
# make measure-speed takes the machine lock for its build, then again for each part, and is free
# between two of them; a part removes all it started, whether it passes or not; and what it cannot
# measure is refused before anything runs. Checked with a stand-in docker first in PATH, on a copy of
# the files it reads.
set -euo pipefail

cd "$(dirname "$0")/../.."

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
unset SPEED_RESULTS AGAINST PART SIZE
export E2E_LOCK="$dir/lock" FAKE_LOG="$dir/docker.log"

mkdir "$dir/bin"
cat > "$dir/bin/docker" << 'FAKE'
#!/usr/bin/env bash
# Logs each call with the process that holds the lock. The runner of the part FAKE_FAILS fails, that
# of the part FAKE_HANGS lasts 3 s.
case "$1 ${2:-}" in
  'ps -q') exit 0 ;;
  'ps -aq') [[ "$*" != *'name=^'* ]] || echo left-behind; exit 0 ;;
  'network ls') exit 0 ;;
esac
holder=free
flock -n "$E2E_LOCK" true || holder=held
printf '%s | %s\n' "$holder" "$*" >> "$FAKE_LOG"
[[ "$*" != *" SPEED_PART=${FAKE_FAILS:-none} "* ]] || exit 1
[[ "$*" != *" SPEED_PART=${FAKE_HANGS:-none} "* ]] || sleep 3
exit 0
FAKE
chmod +x "$dir/bin/docker"
export PATH="$dir/bin:$PATH"

copy="$dir/copy"
mkdir "$copy"
cp -r Makefile docker-compose.yml tests "$copy/"
# Logs each time the lock is asked for, then takes it.
mv "$copy/tests/e2e-lock.sh" "$copy/tests/e2e-lock.real.sh"
cat > "$copy/tests/e2e-lock.sh" << 'LOCK'
#!/usr/bin/env bash
echo "lock: $*" >> "$FAKE_LOG"
exec "$(dirname "$0")/e2e-lock.real.sh" "$@"
LOCK
chmod +x "$copy/tests/e2e-lock.sh"
git -C "$copy" init -q
git -C "$copy" -c user.name=test -c user.email=test@example.org commit -q --allow-empty -m test

status=0
fail() {
  {
    echo "FAIL: $1"
    sed 's/^/  | /' "$dir/out" "$FAKE_LOG"
  } >&2
  status=1
}
code=0
mk() {
  : > "$FAKE_LOG"
  code=0
  (cd "$copy" && timeout 60 env -u MAKEFLAGS -u MFLAGS -u MAKELEVEL -u E2E_IMAGE make -s --no-print-directory measure-speed "$@") > "$dir/out" 2>&1 || code=$?
}
calls() { grep -cE "$1" "$FAKE_LOG" || true; }
parts() { sed -n 's/.* SPEED_PART=\([a-z]*\) .*/\1/p' "$FAKE_LOG" | uniq | tr '\n' ' '; }

# 1. All of it: one build, then the five parts, all under the lock, which is taken for each of the six.
#    Each part has a network of its own, which it removes.
mk
[ "$code" -eq 0 ] || fail "make measure-speed exits $code"
[ "$(calls ' \| build ')" -eq 1 ] || fail "make measure-speed does not build one image"
[ "$(parts)" = "load refresh memory server worker " ] || fail "the parts are: $(parts)"
[ "$(calls '^free')" -eq 0 ] || fail "make measure-speed calls docker without the lock"
[ "$(calls ' \| network create ')" -eq 5 ] || fail "each part does not have its network"
[ "$(calls ' \| network rm bbui-speed-')" -eq 5 ] || fail "a part leaves its network"
[ "$(calls '^lock: ')" -eq 6 ] || fail "the lock is not taken once for the build and once for each part"
[ "$(calls ' (-p|--publish) ')" -eq 0 ] || fail "a port is published"

# 2. The parts of the server see the processes of BBUI, and the worker has its account in its own part
#    alone.
[ "$(calls ' SPEED_PART=(server|worker) .*--pid container:bbui-speed-|--pid container:.* SPEED_PART=(server|worker) ')" -eq 4 ] || fail "the server's parts do not see BBUI, once a size"
[ "$(calls ' BBUI_SERVICE_PASSWORD_FILE=')" -eq 2 ] || fail "the worker runs in another part than its own"

# 3. One part at one size.
mk PART=load SIZE=488
[ "$code" -eq 0 ] || fail "PART=load SIZE=488 exits $code"
[ "$(parts)" = "load " ] || fail "PART=load runs: $(parts)"
[ "$(calls ' SPEED_SIZE=488 ')" -eq 1 ] && [ "$(calls ' SPEED_SIZE=10000 ')" -eq 0 ] || fail "SIZE=488 starts another site"

# 4. A part that fails ends the run, and leaves nothing.
FAKE_FAILS=refresh mk
[ "$code" -ne 0 ] || fail "make measure-speed exits 0 when a part fails"
[ "$(parts)" = "load refresh " ] || fail "after a part that fails: $(parts)"
[ "$(calls ' \| rm -f left-behind')" -ge 2 ] || fail "a part that fails leaves its containers"
[ "$(calls ' \| network rm bbui-speed-')" -eq 2 ] || fail "a part that fails leaves its network"

# 5. A part that lasts too long is stopped, and named.
FAKE_HANGS=refresh mk SPEED_LIMIT=1
[ "$code" -ne 0 ] || fail "make measure-speed exits 0 when a part lasts too long"
[ "$(parts)" = "load refresh " ] || fail "after a part that lasts too long: $(parts)"
grep -q '^measure-speed: the part refresh was stopped after 1 s' "$dir/out" || fail "a part that lasts too long is not named"

# 6. What it does not know is refused before the build.
for bad in PART=other 'PART=load memory' SIZE=12; do
  mk "$bad"
  [ "$code" -ne 0 ] || fail "$bad: exits 0"
  grep -q "${bad%%=*} must be one of: " "$dir/out" || fail "$bad is not refused by its name"
  [ ! -s "$FAKE_LOG" ] || fail "$bad runs docker"
done

# 7. A kept run that is not there, or that the runner would not see: said before anything is measured.
for bad in test-results/none "$dir" ../copy; do
  mk PART=load AGAINST="$bad"
  [ "$code" -ne 0 ] || fail "AGAINST=$bad: exits 0"
  grep -q '^speed: AGAINST must be the folder of a kept run' "$dir/out" || fail "AGAINST=$bad is not refused"
  [ -z "$(parts)" ] || fail "AGAINST=$bad: it measures all the same"
done

[ "$status" -eq 0 ] && echo "ok: make measure-speed takes the lock part by part, removes all it starts, and refuses what it cannot measure"
exit "$status"
