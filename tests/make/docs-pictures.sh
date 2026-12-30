#!/usr/bin/env bash
# make docs-pictures replaces the wiki's pictures only by a whole new set: a run that fails, or that
# makes none, leaves the last set as it was, and a picture that is no longer made goes away. It holds
# the machine lock once for its build and its browser, builds one image and removes all it started.
# make docs says to run it when a page shows a picture that is not there. Checked with a stand-in
# docker first in PATH, in a directory of its own, so that the worktree's pictures are left alone.
set -euo pipefail

cd "$(dirname "$0")/../.."

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
unset PICTURES_RESULTS
export E2E_LOCK="$dir/lock" FAKE_LOG="$dir/docker.log"

mkdir "$dir/bin"
cat > "$dir/bin/docker" << 'FAKE'
#!/usr/bin/env bash
# Logs each call with the state of the lock (held or free). The Playwright run writes the pictures
# that FAKE_PICTURES names, where the script tells it to, and ends with FAKE_STATUS.
# The lock's look for what a killed run left: none, not logged.
if [ "$1" = ps ] || [ "$1 ${2:-}" = 'network ls' ]; then exit 0; fi
if flock -n "$E2E_LOCK" true; then state=free; else state=held; fi
printf '%s | %s\n' "$state" "$*" >> "$FAKE_LOG"
[ "$1" = inspect ] && echo healthy
if [[ "$*" == *'/playwright test --config tests/pictures/'* ]]; then
  results=$(sed -n 's/.* PICTURES_RESULTS=\([^ ]*\) .*/\1/p' <<< "$*")
  for picture in ${FAKE_PICTURES:-}; do
    mkdir -p "$(dirname "$results/images/$picture")"
    echo new > "$results/images/$picture"
  done
  exit "${FAKE_STATUS:-0}"
fi
# make docs builds a site, which tests/docs/site.sh then reads: a page, its path and a link of its menu.
if [[ "$*" == *' build --strict' ]]; then
  mkdir -p dist-wiki
  printf '%s\n' '<html><nav class="md-path" aria-label="Breadcrumb">' \
    '<a href="./a/" class="md-nav__link"><svg></svg>' '<span class="md-ellipsis">' > dist-wiki/index.html
fi
exit 0
FAKE
chmod +x "$dir/bin/docker"
export PATH="$dir/bin:$PATH"

copy="$dir/copy"
mkdir "$copy"
cp -r Makefile docker-compose.yml tests "$copy/"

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
  (cd "$copy" && timeout 60 env -u MAKEFLAGS -u MFLAGS -u MAKELEVEL -u E2E_IMAGE make -s --no-print-directory "$@") > "$dir/out" 2>&1 || code=$?
}
images="$copy/wiki/images"
pictures() { (cd "$images" && find . -type f -printf '%P\n' | sort | tr '\n' ' '); }
old_set() {
  rm -rf "$images"
  mkdir -p "$images/shots" "$images/readme"
  echo old | tee "$images/shots/a-light.png" "$images/shots/gone-light.png" "$images/readme/b-light.png" > "$images/by-hand.png"
}
kept() { # what
  [ "$(pictures)" = "by-hand.png readme/b-light.png shots/a-light.png shots/gone-light.png " ] || fail "$1: the last set is not whole: $(pictures)"
  ! grep -rq new "$images" || fail "$1: a new picture is among the last set"
}
cleaned() { # what: the containers, the network and the image are removed, under the lock
  local call
  for call in 'rm -f bbui-pictures-[0-9]+-playwright bbui-pictures-[0-9]+-demo' 'network rm bbui-pictures-[0-9]+' 'image rm [^ ]+-pictures'; do
    grep -qE "^held \| $call\$" "$FAKE_LOG" || fail "$1: no '$call' under the lock"
  done
}

# 1. A run that passes: the new set takes the place of the old one, and nothing else of the folder goes.
old_set
export FAKE_PICTURES="shots/a-light.png readme/b-light.png"
mk docs-pictures
[ "$code" -eq 0 ] || fail "make docs-pictures exits $code"
[ "$(pictures)" = "by-hand.png readme/b-light.png shots/a-light.png " ] || fail "a new set leaves: $(pictures)"
[ "$(cat "$images/shots/a-light.png" "$images/readme/b-light.png" "$images/by-hand.png" | tr '\n' ' ')" = "new new old " ] || fail "the pictures are not the new ones"
[ "$(grep -c ' | build ' "$FAKE_LOG")" -eq 1 ] || fail "make docs-pictures does not build one image"
grep -q '^free | ' "$FAKE_LOG" && fail "make docs-pictures calls docker without the lock"
cleaned "a run that passes"

# 2. A view that fails after others were taken: the target fails, the last set stays.
old_set
export FAKE_STATUS=1
mk docs-pictures
unset FAKE_STATUS
[ "$code" -ne 0 ] || fail "make docs-pictures exits 0 when a view fails"
grep -q '^pictures: .*the last ones are left as they were' "$dir/out" || fail "a view that fails: it does not say the last pictures stay"
kept "a view that fails"
cleaned "a view that fails"

# 3. A run that passes without all the folders it replaces is no new set either.
old_set
export FAKE_PICTURES="shots/a-light.png"
mk docs-pictures
[ "$code" -ne 0 ] || fail "make docs-pictures exits 0 without the pictures of readme/"
kept "a run without the pictures of readme/"

# 3b. The script empties its results folder: one that is not under test-results/ is refused before
#     anything runs.
mkdir "$copy/victim"
for bad in . victim "$copy/victim" test-results test-results/ test-results/. test-results/../victim test-results//x; do
  PICTURES_RESULTS="$bad" mk docs-pictures
  [ "$code" -ne 0 ] || fail "PICTURES_RESULTS=$bad: exits 0"
  grep -q '^pictures: PICTURES_RESULTS must be a folder under test-results/' "$dir/out" || fail "PICTURES_RESULTS=$bad is not refused"
  [ -s "$FAKE_LOG" ] && fail "PICTURES_RESULTS=$bad runs docker"
done
[ -d "$copy/victim" ] || fail "a refused PICTURES_RESULTS removed a folder"

# 4. make docs, when a page shows a picture of either folder that is not there: one line names the
#    target, and the site is not built. Any other missing image is for the strict build to find.
rm -rf "$images"
mkdir -p "$images/readme" "$copy/wiki/use" "$copy/dist-wiki"
cat > "$copy/wiki/use/page.md" << 'PAGE'
![Hosts](../images/shots/hosts-light.png#only-light)
![Hosts](../images/shots/hosts-dark.png#only-dark)
![Overview](../images/readme/overview-light.png#only-light)
![A host](../images/readme/host-light.png#only-light)
![Other](../images/other.png)
PAGE
touch "$images/readme/overview-light.png"
mk docs
[ "$code" -ne 0 ] || fail "make docs exits 0 without the pictures"
[ "$(grep -c 'run make docs-pictures first' "$dir/out")" -eq 1 ] || fail "make docs does not say, once, to run make docs-pictures"
grep -q ' readme/host-light\.png shots/hosts-dark\.png shots/hosts-light\.png: ' "$dir/out" || fail "make docs does not name the missing pictures"
grep -qE 'overview|other' "$dir/out" && fail "make docs names an image that is there, or not one of the script's"
grep -q ' | run ' "$FAKE_LOG" && fail "make docs builds the site without the pictures"
mkdir "$images/shots"
touch "$images/shots/hosts-light.png" "$images/shots/hosts-dark.png" "$images/readme/host-light.png"
mk docs
[ "$code" -eq 0 ] || fail "make docs exits $code with the pictures there"
grep -q ' build --strict$' "$FAKE_LOG" || fail "make docs does not build the site with the pictures there"

# 5. No picture shown at all: nothing to ask for.
rm "$copy/wiki/use/page.md"
mk docs
[ "$code" -eq 0 ] || fail "make docs exits $code when no page shows a picture"

[ "$status" -eq 0 ] && echo "ok: make docs-pictures replaces the pictures by a whole set or not at all, under the lock, and make docs says when they are missing"
exit "$status"
