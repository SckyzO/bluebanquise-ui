#!/usr/bin/env bash
# make docs-demo leaves a demo in dist-wiki/demo/ only once a browser has tried it: a server that does
# not answer, a test that fails or a run that is stopped takes it away, so that docs.yml cannot publish it. It asks for the
# site of make docs, holds the machine lock for its build and its browser, and removes all it started.
# Checked with a stand-in docker first in PATH, on a copy, so that the worktree's site is left alone.
set -euo pipefail

cd "$(dirname "$0")/../.."

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
export E2E_LOCK="$dir/lock" FAKE_LOG="$dir/docker.log"

mkdir "$dir/bin"
cat > "$dir/bin/docker" << 'FAKE'
#!/usr/bin/env bash
# Logs each call with the state of the lock (held or free). FAKE_FAILS names the call that fails: exec
# (the page of the server) or browser (the Playwright run), or stop: TERM comes during the Playwright run.
# The lock's look for what a killed run left: none, not logged.
if [ "$1" = ps ] || [ "$1 ${2:-}" = 'network ls' ]; then exit 0; fi
if flock -n "$E2E_LOCK" true; then state=free; else state=held; fi
printf '%s | %s\n' "$state" "$*" >> "$FAKE_LOG"
case "$1" in
  inspect) echo healthy ;;
  cp) echo app > "${!#}/app.js" ;;
  exec)
    [ "${FAKE_FAILS:-}" != exec ] || exit 1
    echo served
    ;;
  run)
    if [[ "$*" == *'/playwright test --config tests/pages/'* ]]; then
      case "${FAKE_FAILS:-}" in
        browser) exit 1 ;;
        # Its parent is demo.sh, which then ends this sleep.
        stop) kill -TERM "$PPID" && exec sleep 30 ;;
      esac
    fi
    ;;
esac
exit 0
FAKE
chmod +x "$dir/bin/docker"
export PATH="$dir/bin:$PATH"

copy="$dir/copy"
mkdir "$copy"
cp -r Makefile docker-compose.yml tests "$copy/"
site="$copy/dist-wiki"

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
  (cd "$copy" && timeout 60 env -u MAKEFLAGS -u MFLAGS -u MAKELEVEL -u E2E_IMAGE make -s --no-print-directory docs-demo) > "$dir/out" 2>&1 || code=$?
}
files() { (cd "$site" && find . -type f -printf '%P\n' | sort | tr '\n' ' '); }
cleaned() { # what
  local call
  for call in 'rm -f bbui-pages-[0-9]+-playwright bbui-pages-[0-9]+-demo' 'network rm bbui-pages-[0-9]+' 'image rm [^ ]+-pages'; do
    grep -qE "^held \| $call\$" "$FAKE_LOG" || fail "$1: no '$call' under the lock"
  done
}

# 1. No site: it says what to run first, and starts nothing.
mk
[ "$code" -ne 0 ] || fail "make docs-demo exits 0 without the site"
grep -q 'run make docs first' "$dir/out" || fail "make docs-demo does not say to run make docs"
[ -s "$FAKE_LOG" ] && fail "make docs-demo runs docker without the site"

# 2. A run that passes: the demo of the image in place of the last one, and the wiki as it was.
mkdir -p "$site/demo"
touch "$site/404.html" "$site/demo/old.js"
mk
[ "$code" -eq 0 ] || fail "make docs-demo exits $code"
[ "$(files)" = "404.html demo/address.js demo/app.js demo/config.json demo/index.html " ] || fail "a run that passes leaves: $(files)"
grep -q '^free | ' "$FAKE_LOG" && fail "make docs-demo calls docker without the lock"
cleaned "a run that passes"

# 3. Anything that fails, or a stop, leaves no demo.
for what in exec browser stop; do
  FAKE_FAILS="$what" mk
  [ "$code" -ne 0 ] || fail "$what: make docs-demo exits 0"
  [ "$(files)" = "404.html " ] || fail "$what: it leaves $(files)"
  cleaned "$what"
done

[ "$status" -eq 0 ] && echo "ok: make docs-demo leaves a demo beside the wiki only once it has been tried in a browser"
exit "$status"
