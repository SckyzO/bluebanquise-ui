#!/usr/bin/env bash
# E2E_WORKERS=<1 to 8> says how many browsers the Playwright runs start at once, for a machine short
# of memory. It must reach the container of make test-e2e, test-e2e-image, test-screens and
# docs-pictures, where tests/workers.ts reads it, and a wrong value must stop them before they wait
# for the machine lock or build anything. Checked with a stand-in docker first in PATH. No docker is
# needed.
set -euo pipefail

cd "$(dirname "$0")/../.."

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
export TMPDIR="$dir" FAKE_LOG="$dir/log" E2E_LOCK="$dir/lock" SCREENS_BASE=HEAD
# Folders of this test's: the scripts empty theirs, which hold the report of the last real run.
export SCREENS_RESULTS="test-results/screens-workers-test-$$"
export PICTURES_RESULTS="test-results/pictures-workers-test-$$"
# Run from make check, MAKEFLAGS and friends would hand its flags to these makes.
unset MAKEFLAGS MFLAGS MAKELEVEL E2E_WORKERS

mkdir "$dir/bin"
cat > "$dir/bin/docker" << 'FAKE'
#!/usr/bin/env bash
# Logs each call, and for a Playwright run the E2E_WORKERS that its container would have. The run
# makes nothing, so docs-pictures fails after it and leaves the wiki's pictures alone.
# The lock's look for what a killed run left: none, not logged.
if [ "$1" = ps ] || [ "$1 ${2:-}" = 'network ls' ]; then exit 0; fi
printf '%s\n' "$*" >> "$FAKE_LOG"
case "$*" in
  *'playwright test'*)
    passed=
    if [ "$1" = compose ]; then
      # The variable of the service, as docker-compose.yml passes it.
      grep -qxF "      E2E_WORKERS: '\${E2E_WORKERS:-}'" docker-compose.yml && passed=1
    else
      [[ " $* " == *' -e E2E_WORKERS '* ]] && passed=1
    fi
    echo "browsers: ${passed:+${E2E_WORKERS:-default}}" >> "$FAKE_LOG"
    ;;
  inspect*Labels*) echo https://github.com/SckyzO/bluebanquise-ui ;;
  inspect*ExitCode*) echo 0 ;;
  inspect*) echo healthy ;;
esac
exit 0
FAKE
chmod +x "$dir/bin/docker"
export PATH="$dir/bin:$PATH"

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
  timeout 60 make -s --no-print-directory "$@" > "$dir/out" 2>&1 || code=$?
}
browsers() { # expected, what
  local runs
  runs=$(grep '^browsers: ' "$FAKE_LOG" | sort -u) || true
  [ "$runs" = "browsers: $1" ] || fail "$2: '$runs' in place of 'browsers: $1'"
}

# SHARD: one part of the browser tests, without the checks of the image, which start no browser.
for target in test-e2e 'test-e2e-image SHARD=1/4' test-screens docs-pictures; do
  read -ra command <<< "$target"
  mk "${command[@]}"
  browsers default "make $target"
  mk "${command[@]}" E2E_WORKERS=4
  browsers 4 "make $target E2E_WORKERS=4"
  E2E_WORKERS=2 mk "${command[@]}"
  browsers 2 "E2E_WORKERS=2 make $target"
  for wrong in 0 9 -1 2.5 four 50% '2 4'; do
    what="make $target E2E_WORKERS='$wrong'"
    rm -f "$E2E_LOCK"
    mk "${command[@]}" E2E_WORKERS="$wrong"
    [ "$code" -ne 0 ] || fail "$what: exits 0"
    [ ! -s "$FAKE_LOG" ] || fail "$what: calls docker"
    # Taking the lock makes its file.
    [ ! -e "$E2E_LOCK" ] || fail "$what: takes the lock"
    grep -q 'E2E_WORKERS must be one of: 1 2 3 4 5 6 7 8' "$dir/out" || fail "$what: does not say what it takes"
  done
done

[ "$status" -eq 0 ] && echo "ok: E2E_WORKERS reaches the four Playwright runs, and a wrong value stops them before the lock"
exit "$status"
