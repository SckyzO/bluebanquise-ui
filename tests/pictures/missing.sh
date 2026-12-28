#!/usr/bin/env bash
# Fails when a page of wiki/ shows a picture that make docs-pictures takes and that is not there: the
# strict build would fail on each one without saying where they come from. make docs runs it first.
set -euo pipefail

cd "$(dirname "$0")/../.."
missing=()
while read -r picture; do
  [ -z "$picture" ] || [ -e "wiki/images/$picture" ] || missing+=("$picture")
done <<< "$(grep -rhoE --include='*.md' 'images/(shots|readme)/[A-Za-z0-9._-]+\.png' wiki | sed 's|^images/||' | sort -u)"
[ "${#missing[@]}" -eq 0 ] && exit 0
echo "docs: missing in wiki/images/: ${missing[*]}: run make docs-pictures first" >&2
exit 1
