#!/usr/bin/env bash
# `make help` lists every target whose rule line carries a `##` comment, in the Makefile's order,
# whatever characters its name has (test-e2e, test-e2e-image and clean-e2e-image have digits).
# Reads the Makefile and runs `make help` only: docker is not needed.
set -euo pipefail

cd "$(dirname "$0")/../.."

# Every rule with a `##` comment: a name at the start of the line, then `:` (not `:=`), then `##`.
expected=$(grep -E '^[^#[:space:]=:]+:([^=].*)?##' Makefile | cut -d: -f1)
if [ -z "$expected" ]; then
  echo "FAIL: no target with a ## comment found in the Makefile" >&2
  exit 1
fi

# What make help prints, colours removed, and the first word of each line.
out=$(env -u MAKEFLAGS -u MFLAGS -u MAKELEVEL make -s help | sed 's/\x1b\[[0-9;]*m//g')
printed=$(awk '{ print $1 }' <<< "$out")

if [ "$printed" != "$expected" ]; then
  echo "FAIL: make help does not list the ## targets of the Makefile, in order" >&2
  diff <(echo "$expected") <(echo "$printed") | sed 's/^/  | /' >&2 || true
  exit 1
fi

# Each description starts in the same column, the longest name included.
columns=$(awk '{ match($0, /^ *[^ ]+ +/); print RLENGTH }' <<< "$out" | sort -u)
if [ "$(wc -l <<< "$columns")" -ne 1 ]; then
  echo "FAIL: make help does not start every description in the same column" >&2
  sed 's/^/  | /' <<< "$out" >&2
  exit 1
fi

echo "ok: make help lists every ## target of the Makefile, in order, descriptions aligned"
