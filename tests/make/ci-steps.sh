#!/usr/bin/env bash
# The CI cuts `make check` and `make test-e2e-image` in jobs (.github/workflows/ci.yml): together they
# must run every step of check-steps, every part of the unit and of the end-to-end tests, the checks of
# the image, and the database tests. A step added to the Makefile alone, or a part taken out of a
# matrix, fails here, and so does a job or a part that is there without counting (skipped, or its
# failure dropped). The browser tests that fail must leave their traces. A pull request that
# changes only Markdown leaves ci.yml out: its filter must skip nothing else, and no Markdown file that
# a test reads. wiki.yml checks the Markdown of every pull request and of main, docs.yml builds and
# publishes the wiki of each release. SHARD=<n>/<count> runs one part of `make test` or of
# `make test-e2e-image`, and `make check` always runs every unit test.
# Reads files and `make -n`: nothing is run, docker is not needed.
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

# Which of <steps> <workflow> leaves out, and what it runs without counting it, one line each: a job or
# a part that is skipped, or whose failure is dropped. The upload of what a failed run leaves is the one
# step that may wait for a failure.
left_out() { # <workflow> <steps>
  local step made
  made=$(sed -nE 's/^ *- run: make (.*)$/ \1 /p' "$1")
  sed -E '/^ *- if: failure\(\)$/ { N; /\n *uses: actions\/upload-artifact@/d }' "$1" |
    grep -E '^ *(- )?(if|continue-on-error|exclude|include):|- run: .*[|&;]' || true
  for step in $2; do
    grep -qF " $step " <<< "$made" || echo "the step $step"
  done
}

# The events that start <workflow>, without the comments.
events() { sed -n '/^on:/,/^[^ #o]/p' "$1" | grep -E '^on:|^ +[^ #]'; }

# The files that a test or a script names whole, in quotes, and that end in .md: by their last name, so
# a README.md stands for each of them. Not tests/docs/, which wiki.yml runs, nor docs-pictures.sh, which
# writes a page of its own.
read_by_tests() {
  local name
  git grep -hoE "['\"\`}][A-Za-z0-9_./\$-]+\.md['\"\`]" -- '*.ts' '*.tsx' '*.js' '*.mjs' '*.sh' ':!tests/docs' ':!tests/make/docs-pictures.sh' |
    sed -E "s,^.(.*/)?,,; s,.\$,," | sort -u | while read -r name; do git ls-files -- "$name" "**/$name"; done
}

# What the filter of <workflow> skips and must not, or how it is not written as this check reads it:
# everything, but Markdown, and after it the files and folders (/**) that run all the same.
skipped() { # <workflow>
  local kept file folder pattern
  pattern="^      - '([A-Za-z0-9_./-]+(/\*\*)?)'\$"
  kept=$(events "$1" | sed -n "/- '!\*\*\.md'/,\$p" | sed -nE "s,$pattern,\1,p")
  [ "$(events "$1" | sed -E "/- '!\*\*\.md'/,\$ { \,$pattern,d }")" = "on:
  pull_request:
    branches: [main]
    paths:
      - '**'
      - '!**.md'
  push:
    branches: [main]" ] || echo "a filter of pull requests that only leaves Markdown out, and none of pushes"
  while read -r file; do
    grep -qxF "$file" <<< "$kept" && continue
    while read -r folder; do
      case "$folder" in *'/**') [[ "$file" != "${folder%'**'}"* ]] || continue 2 ;; esac
    done <<< "$kept"
    echo "$file, which a test reads"
  done <<< "$markdown"
}
markdown=$(read_by_tests) || true
[ -n "$markdown" ] || fail "no test reads a Markdown file any more: does this check still find them?"

# What <workflow> leaves out of the two, or runs without counting it, one line each.
missing() { # <workflow>
  left_out "$1" "$steps test-image test-pg"
  skipped "$1"
  parts test shard 'the unit tests' "$1"
  parts test-e2e-image part 'the end-to-end tests' "$1"
  untraced "$1"
}

# The lines of the job <name> of <workflow>.
job() { sed -n "/^  $1:\$/,/^  [^ ]/p" "$2"; }

# The upload of the traces, when it is not in the job of the browser tests, after them, and the line that
# leaves error-context.md out, when it is missing or is not the last of the two: the last match decides.
untraced() { # <workflow>
  local after
  after=$(job e2e-image "$1" | sed -n '/- run: make .* test-e2e-image /,$p')
  grep -qE '^ *uses: actions/upload-artifact@' <<< "$(grep -A1 -E '^ *- if: failure\(\)$' <<< "$after")" &&
    grep -qE '^ *test-results/$' <<< "$(grep -A1 -E '^ *path: \|$' <<< "$after")" ||
    echo "the traces of the browser tests that fail"
  grep -A2 -E '^ *test-results/$' <<< "$after" | tr -d ' \n' |
    grep -qF 'test-results/!test-results/**/error-context.mdretention-days:' ||
    echo "the line that leaves error-context.md out"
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

# The Markdown of every pull request, whatever else it changes, and of main, and the wiki of a release.
wiki=.github/workflows/wiki.yml
left=$(left_out "$wiki" 'format-check test-docs docs-pictures docs docs-demo')
[ -z "$left" ] || fail "wiki.yml does not check all of the Markdown. Missing, or there without counting: $left"
[ "$(events "$wiki")" = "on:
  pull_request:
    branches: [main]
  push:
    branches: [main]" ] || fail "wiki.yml does not run for every pull request and after every merge"
left=$(left_out .github/workflows/docs.yml 'docs-pictures docs docs-demo')
[ -z "$left" ] || fail "docs.yml does not build the wiki and the demo. Missing, or there without counting: $left"
[ "$(events .github/workflows/docs.yml)" = "on:
  push:
    tags: ['v*']
  workflow_dispatch:" ] || fail "docs.yml does not run at each release, and then only"

# What the publication of <workflow> lacks, one line each. deploy-pages takes the artifact that the build
# has uploaded, so it goes after it, with the rights that GitHub Pages asks for.
unpublished() { # <workflow>
  local build deploy
  build=$(job build "$1")
  deploy=$(job deploy "$1")
  grep -qE '^ *- uses: actions/upload-pages-artifact@' <<< "$build" || echo "the upload of the site"
  grep -qE '^ *path: dist-wiki$' <<< "$build" || echo "dist-wiki, what it uploads"
  grep -qE '^ *- uses: actions/deploy-pages@' <<< "$deploy" || echo "the job that publishes"
  grep -qE '^    needs: build$' <<< "$deploy" || echo "the wait for the build"
  grep -qE '^      pages: write$' <<< "$deploy" || echo "the right to write to the site"
  grep -qE '^      id-token: write$' <<< "$deploy" || echo "the right to an identity token"
}
left=$(unpublished .github/workflows/docs.yml)
[ -z "$left" ] || fail "docs.yml does not publish the wiki. Missing: $left"

# 2. The reading above sees what is taken out: each step, each part, and a count that changes.
sees() { # <what it must say> <sed expression>
  sed -E "$2" .github/workflows/ci.yml > "$dir/ci.yml"
  cmp -s .github/workflows/ci.yml "$dir/ci.yml" && fail "'$2' changes nothing in ci.yml"
  local said
  said=$(missing "$dir/ci.yml")
  grep -qF "$1" <<< "$said" || fail "ci.yml without it, and nothing says '$1'"
}
for step in $steps test-image test-pg; do
  sees "the step $step" "/- run: make /s/ $step( |\$)/\\1/"
done
sees 'the part 1/3 of the unit tests' 's,\[1/3\, ,[,'
sees 'the part 3/3' 's,\, 3/3\],],'
sees 'the part 4/4' 's,\[1/3\, 2/3\, 3/3\],[1/4\, 2/4\, 3/4],'
sees 'one count of parts' 's,\[1/3\, 2/3\, 3/3\],[1/3\, 2/3\, 3/3\, 1/4],'
for n in 1 2 3 4; do
  sees "the part $n/4 of the end-to-end tests" "/part:/s,$n/4(\\, )?,,"
done
sees 'the parts of the end-to-end tests' 's,test-e2e-image SHARD=.*,,'
sees 'if: false' 's/^  unit:$/&\n    if: false/'
sees 'if: failure()' 's/^  unit:$/&\n    if: failure()/'
sees 'if: failure()' 's/^( *)- (run: make .* test-e2e-image .*)/\1- if: failure()\n\1  \2/'
sees 'the traces of the browser tests' '/^ *- if: failure\(\)$/d'
sees 'the traces of the browser tests' '/uses: actions\/upload-artifact@/d'
sees 'the traces of the browser tests' 's,^( *)test-results/$,\1dist/,'
sees 'the line that leaves error-context.md out' '/!test-results\/.*error-context\.md$/d'
# Before the folder, it leaves nothing out.
sees 'the line that leaves error-context.md out' \
  '/!test-results\/.*error-context\.md$/d; s,^( *)test-results/$,\1!test-results/**/error-context.md\n&,'
# A line after it may put the file back, or leave out the traces.
sees 'the line that leaves error-context.md out' 's,^( *)!test-results/.*error-context\.md$,&\n\1test-results/**,'
# In another job, then before the tests.
upload='      - if: failure()\n        uses: actions/upload-artifact@0\n        with:\n          path: |\n            test-results/\n            !test-results/**/error-context.md\n          retention-days: 7'
sees 'the traces of the browser tests' "/^ *- if: failure\(\)\$/,/retention-days:/d; s,^ *- run: make .* test-pg\$,&\n$upload,"
sees 'the traces of the browser tests' "/^ *- if: failure\(\)\$/,/retention-days:/d; s,^ *- run: make .* test-e2e-image .*,$upload\n&,"
sees 'continue-on-error: true' 's/^  unit:$/&\n    continue-on-error: true/'
sees 'exclude: ' 's,^( *)shard: .*,&\n\1exclude: [{ shard: 3/3 }],'
sees '|| true' 's,- run: make .* test SHARD=.*,& || true,'
filter='a filter of pull requests'
sees "$filter" "s,^( *)- '!\*\*\.md',&\n\1- '!src/**',"
sees "$filter" "s,'!\*\*\.md','!**',"
sees "$filter" "/- '\*\*'/d"
sees "$filter" 's,^    paths:,    paths-ignore:,'
sees "$filter" "s,^  push:,&\n    paths: ['src/**'],"
sees 'SOURCE.md, which a test reads' "\,- 'lab/config/rules/prod/\*\*',d"
# Before '!**.md', the pattern that puts the file back does nothing.
sees 'SOURCE.md, which a test reads' "\,- 'lab/config/rules/prod/\*\*',d; s,^( *)- '\*\*',&\n\1- 'lab/config/rules/prod/**',"

# The same of the publication.
sees_unpublished() { # <what it must say> <sed expression>
  sed -E "$2" .github/workflows/docs.yml > "$dir/docs.yml"
  cmp -s .github/workflows/docs.yml "$dir/docs.yml" && fail "'$2' changes nothing in docs.yml"
  local said
  said=$(unpublished "$dir/docs.yml")
  grep -qF "$1" <<< "$said" || fail "docs.yml without it, and nothing says '$1'"
}
sees_unpublished 'the job that publishes' '/^  deploy:$/,$d'
sees_unpublished 'the job that publishes' '/uses: actions\/deploy-pages@/d'
sees_unpublished 'the job that publishes' 's/^( *)- uses: actions\/deploy-pages@/\1# - uses: actions\/deploy-pages@/'
sees_unpublished 'the upload of the site' '/uses: actions\/upload-pages-artifact@/d'
sees_unpublished 'dist-wiki' 's/path: dist-wiki$/path: dist/'
sees_unpublished 'the wait for the build' '/^    needs: build$/d'
sees_unpublished 'the right to write to the site' '/^      pages: write$/d'
sees_unpublished 'the right to an identity token' '/^      id-token: write$/d'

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
grep -q 'db-image' <<< "$(mk test-e2e-image SHARD=1/2)" && fail "make test-e2e-image SHARD=1/2 checks the image with a database, as every other part"
prints 'e2e-image\.sh x:y check' "$(mk test-image E2E_IMAGE=x:y)" || fail "make test-image does not check the image alone"
prints 'db-image\.sh x:y' "$(mk test-image E2E_IMAGE=x:y)" || fail "make test-image does not check the image with a database"
prints 'pnpm test' "$(mk check SHARD=2/3)" || fail "make check SHARD=2/3 does not run every test"

[ "$status" -eq 0 ] && echo "ok: the CI runs every step of make check, and every part of the unit and of the end-to-end tests, and the checks of the image; only Markdown that no test reads leaves them out; make check runs every unit test"
exit "$status"
