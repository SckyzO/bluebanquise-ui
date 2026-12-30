#!/usr/bin/env bash
# What a build of the wiki must keep and that the strict build does not see: a change of the theme can
# undo what overrides/ does, and the site would still look right. make docs runs it on what it built.
# Usage: tests/docs/site.sh [folder of the site]
set -euo pipefail

site="${1:-dist-wiki}"
status=0
fail() {
  echo "docs: $1" >&2
  status=1
}
pages() { grep -r --include='*.html' "$@" "$site"; }

if ! pages -q '<html'; then
  fail "no page in $site/"
fi
if pages -q 'data-md-component="source"'; then
  fail "the theme's own repository link is in $site/, which asks api.github.com from each reader's browser: check overrides/partials/source.html"
fi
# Read whole: grep -q would end the pipe early, and pipefail would take that for no picture at all.
if [ -n "$(pages -ohE '<img.{0,15}' | grep -v '^<img loading="lazy"')" ]; then
  fail "a picture in $site/ has no loading=\"lazy\": each reader would load them all, those of the other theme too: check overrides/main.html"
fi
exit "$status"
