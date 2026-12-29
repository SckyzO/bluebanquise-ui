#!/usr/bin/env bash
# The CI cuts `make check` and `make test-e2e-image` in jobs (.github/workflows/ci.yml): together they
# must run every step of check-steps, and every part of the unit and of the end-to-end tests. A step
# added to the Makefile alone, or a part taken out of a matrix, fails here, and so does a job or a part
# that is there without counting (skipped, or its failure dropped). SHARD=<n>/<count> runs one part of
# `make test` or of `make test-e2e-image`, and `make check` always runs every unit test. Reads files and
# `make -n`: nothing is run, docker is not needed.
set -euo pipefail

cd "$(dirname "$0")/../.."

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT

status=0
fail() {
  echo "FAIL: $1" >&2
  status=1
}

# deps is left out: it stands for make install, which every job runs.
steps=$(sed -n 's/^check-steps: deps //p' Makefile)
if [ -z "$steps" ] || [ "$(grep -c '^check-steps:' Makefile)" -ne 1 ]; then
  echo "FAIL: the Makefile needs one 'check-steps: deps …' line, with every step on it" >&2
  exit 1
fi

# What <workflow> leaves out of the two, or runs without counting it, one line each.
missing() { # <workflow>
  local step made
  made=$(sed -nE 's/^ *- run: make (.*)$/ \1 /p' "$1")
  # What is there and does not count: a job or a part that is skipped, or whose failure is dropped.
  grep -E '^ *(- )?(if|continue-on-error|exclude|include):|- run: .*[|&;]' "$1" || true
  for step in $steps; do
    grep -qF " $step " <<< "$made" || echo "the step $step"
  done
  parts test shard 'the unit tests' "$1"
  parts test-e2e-image part 'the end-to-end tests' "$1"
}

# What <workflow> leaves out of a target that runs whole, or once for each part of its job's matrix.
parts() { # <target> <matrix key> <what it runs> <workflow>
  local made parts count n
  made=$(sed -nE 's/^ *- run: make (.*)$/ \1 /p' "$4")
  grep -qE " $1( [^S]|  *\$)" <<< "$made" && return
  # GitHub's expression, as ci.yml writes it.
  grep -qF " $1 SHARD=\${{ matrix.$2 }} " <<< "$made" || { echo "the parts of $3"; return; }
  parts=$(sed -nE "s/^ *$2: \[(.*)\]\$/\1/p" "$4" | tr -d ' ' | tr ',' '\n')
  count=$(sed -n '1s,.*/,,p' <<< "$parts")
  for n in $(seq 1 "${count:-1}"); do
    grep -qx "$n/$count" <<< "$parts" || echo "the part $n/$count of $3"
  done
  grep -vqE "^[0-9]+/$count\$" <<< "$parts" && echo "one count of parts for $3: $(tr '\n' ' ' <<< "$parts")"
  return 0
}

# 1. The workflow leaves nothing out.
left=$(missing .github/workflows/ci.yml)
[ -z "$left" ] || fail "ci.yml does not run all of make check and make test-e2e-image. Missing, or there without counting: $left"

# 2. The reading above sees what is taken out: each step, each part, and a count that changes.
sees() { # <what it must say> <sed expression>
  sed -E "$2" .github/workflows/ci.yml > "$dir/ci.yml"
  cmp -s .github/workflows/ci.yml "$dir/ci.yml" && fail "'$2' changes nothing in ci.yml"
  local said
  said=$(missing "$dir/ci.yml")
  grep -qF "$1" <<< "$said" || fail "ci.yml without it, and nothing says '$1'"
}
for step in $steps; do
  sees "the step $step" "/- run: make /s/ $step( |\$)/\\1/"
done
sees 'the part 1/3 of the unit tests' 's,\[1/3\, ,[,'
sees 'the part 3/3' 's,\, 3/3\],],'
sees 'the part 4/4' 's,\[1/3\, 2/3\, 3/3\],[1/4\, 2/4\, 3/4],'
sees 'one count of parts' 's,\[1/3\, 2/3\, 3/3\],[1/3\, 2/3\, 3/3\, 1/4],'
sees 'the part 1/2 of the end-to-end tests' 's,\[1/2\, ,[,'
sees 'the part 2/2 of the end-to-end tests' 's,\, 2/2\],],'
sees 'the parts of the end-to-end tests' 's,test-e2e-image SHARD=.*,,'
sees 'if: false' 's/^  unit:$/&\n    if: false/'
sees 'continue-on-error: true' 's/^  unit:$/&\n    continue-on-error: true/'
sees 'exclude: ' 's,^( *)shard: .*,&\n\1exclude: [{ shard: 3/3 }],'
sees '|| true' 's,- run: make .* test SHARD=.*,& || true,'

# 3. SHARD reaches Vitest and docker/e2e-image.sh, and make check runs every test even when the caller
#    has set it. A lock of this check's own: make -n check runs check's own line, which takes it.
mk() { env -u MAKEFLAGS -u MFLAGS -u MAKELEVEL -u SHARD E2E_LOCK="$dir/lock" make -s -n --no-print-directory "$@"; }
prints() { # <end of a line> <what make -n printed>
  grep -q -- "$1\$" <<< "$2"
}
prints 'pnpm test' "$(mk test)" || fail "make test does not run every test"
prints 'pnpm test --shard=2/3' "$(mk test SHARD=2/3)" || fail "make test SHARD=2/3 does not run that part"
prints 'e2e-image\.sh x:y' "$(mk test-e2e-image E2E_IMAGE=x:y)" || fail "make test-e2e-image does not run every test"
prints 'e2e-image\.sh x:y 1/2' "$(mk test-e2e-image E2E_IMAGE=x:y SHARD=1/2)" || fail "make test-e2e-image SHARD=1/2 does not run that part"
prints 'pnpm test' "$(mk check SHARD=2/3)" || fail "make check SHARD=2/3 does not run every test"

[ "$status" -eq 0 ] && echo "ok: the CI runs every step of make check, and every part of the unit and of the end-to-end tests; make check runs every unit test"
exit "$status"
