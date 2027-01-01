#!/usr/bin/env bash
# Several worktrees of this repository run on one machine and share the docker daemon. `make
# test-e2e-image` must build and test a tag of its own (bluebanquise-ui:e2e-<8 hex of the worktree
# path>, as lab/lab.sh tags the lab's site), never bluebanquise-ui:latest, which stays the tag of
# `make run` and of a release. Reads the command line with `make -n`: nothing is built or run,
# docker is not needed.
set -euo pipefail

cd "$(dirname "$0")/../.."

# MAKEFLAGS and friends too: run from `make check IMAGE=...`, they would hand it to the sub-make.
clean_env=(-u MAKEFLAGS -u MFLAGS -u MAKELEVEL -u IMAGE -u E2E_IMAGE -u SCREENS_BASE)
mk() { env "${clean_env[@]}" make -s -n "$@"; }

status=0
fail() {
  echo "FAIL: $1" >&2
  echo "$2" | sed 's/^/  | /' >&2
  status=1
}

# The tag lab/lab.sh would give a worktree at this path.
tag_for() { printf 'bluebanquise-ui:e2e-%s' "$(printf '%s' "$1" | git hash-object --stdin | cut -c1-8)"; }
here=$(pwd -P)
expected=$(tag_for "$here")

# 1. The e2e run builds and tests this worktree's tag, never latest, and does not run `image`.
out=$(mk test-e2e-image)
grep -q "docker build -t $expected " <<< "$out" || fail "test-e2e-image does not build $expected" "$out"
grep -q "e2e-image.sh $expected\$" <<< "$out" || fail "test-e2e-image does not pass $expected to docker/e2e-image.sh" "$out"
grep -q "db-image.sh $expected\$" <<< "$out" || fail "test-e2e-image does not pass $expected to docker/db-image.sh" "$out"
grep -q 'bluebanquise-ui:latest' <<< "$out" && fail "test-e2e-image touches bluebanquise-ui:latest" "$out"
[ "$(grep -c 'docker build' <<< "$out")" -eq 1 ] || fail "test-e2e-image builds more than one image" "$out"
out=$(mk test-image)
grep -q "docker build -t $expected " <<< "$out" || fail "test-image does not build $expected" "$out"
grep -q 'bluebanquise-ui:latest' <<< "$out" && fail "test-image touches bluebanquise-ui:latest" "$out"

# 2. run and image keep latest.
out=$(mk image)
grep -q 'docker build -t bluebanquise-ui:latest ' <<< "$out" || fail "make image does not build bluebanquise-ui:latest" "$out"
out=$(mk run)
grep -q 'docker build -t bluebanquise-ui:latest ' <<< "$out" || fail "make run does not build bluebanquise-ui:latest" "$out"
grep -q 'bluebanquise-ui:latest$' <<< "$(grep 'docker run' <<< "$out")" || fail "make run does not run bluebanquise-ui:latest" "$out"

# 3. IMAGE=<tag> builds and runs that tag.
out=$(mk run IMAGE=bluebanquise-ui:demo)
grep -q 'docker build -t bluebanquise-ui:demo ' <<< "$out" || fail "make run IMAGE=... does not build it" "$out"
grep -q 'bluebanquise-ui:demo$' <<< "$(grep 'docker run' <<< "$out")" || fail "make run IMAGE=... does not run it" "$out"
grep -q 'bluebanquise-ui:latest' <<< "$out" && fail "make run IMAGE=... still names latest" "$out"

# 4. E2E_IMAGE overrides the e2e tag.
out=$(mk test-e2e-image E2E_IMAGE=x:y)
grep -q 'docker build -t x:y ' <<< "$out" || fail "E2E_IMAGE=x:y is not built" "$out"
grep -q 'e2e-image.sh x:y$' <<< "$out" || fail "E2E_IMAGE=x:y is not tested" "$out"

# 5. clean-e2e-image removes this worktree's tag and nothing else, without failing when it is absent.
out=$(mk clean-e2e-image)
grep -q "docker image rm $expected" <<< "$out" || fail "clean-e2e-image does not remove $expected" "$out"
grep -q 'latest' <<< "$out" && fail "clean-e2e-image names latest" "$out"
# make -n prints the recipe without its leading `-` (ignore the exit status), so read it in the Makefile.
grep -q "^	-docker image rm \$(E2E_IMAGE)\$" Makefile || fail "clean-e2e-image fails when the image does not exist" "$(grep -n -A2 '^clean-e2e-image' Makefile)"

# 6. test-screens tags its two images after this worktree's e2e tag (the script adds -screens-base
#    and -screens-head), never latest, and compares with origin/main unless SCREENS_BASE says otherwise.
out=$(mk test-screens 2>&1) || true
grep -q "^tests/e2e-lock\.sh tests/screens/screens\.sh origin/main $expected\$" <<< "$out" || fail "test-screens does not compare origin/main under $expected" "$out"
grep -q 'latest' <<< "$out" && fail "test-screens names latest" "$out"
out=$(mk test-screens SCREENS_BASE=v1.2.3 2>&1) || true
grep -q "screens\.sh v1\.2\.3 $expected\$" <<< "$out" || fail "SCREENS_BASE=v1.2.3 is not the base" "$out"

# 7. docs-pictures tags its image after it too (the script adds -pictures).
out=$(mk docs-pictures 2>&1) || true
grep -q "^tests/e2e-lock\.sh tests/pictures/pictures\.sh $expected\$" <<< "$out" || fail "docs-pictures does not use a tag of $expected" "$out"

# 8. docs-demo too (the script adds -pages).
out=$(mk docs-demo 2>&1) || true
grep -q "^tests/e2e-lock\.sh tests/pages/demo\.sh $expected\$" <<< "$out" || fail "docs-demo does not use a tag of $expected" "$out"

# 9. Two paths, two tags (the Makefile's directory is the path).
[ "$(tag_for /a/worktree)" != "$(tag_for /b/worktree)" ] || fail "two paths gave one tag" ""
copy=$(mktemp -d)
trap 'rm -rf "$copy"' EXIT
ln -s "$here/Makefile" "$copy/Makefile"
out=$(cd "$copy" && env "${clean_env[@]}" make -s -n test-e2e-image)
other=$(tag_for "$(cd "$copy" && pwd -P)")
grep -q "e2e-image.sh $other\$" <<< "$out" || fail "another directory does not get its own tag $other" "$out"
grep -q "e2e-image.sh $expected\$" <<< "$out" && fail "another directory got this worktree's tag" "$out"

[ "$status" -eq 0 ] && echo "ok: test-e2e-image, test-image, test-screens, docs-pictures and docs-demo have tags per worktree, run and image keep latest"
exit "$status"
