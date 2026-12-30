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
# The path keeps the name that overrides/main.html gives it.
if pages -q 'class="md-path" aria-label="Navigation"'; then
  fail "the path at the top of the pages of $site/ has the name of the menu, and a screen reader cannot tell them apart: check overrides/main.html"
fi
# A name that Lucide does not have fails the build. A page with no icon at all does not. The links to
# the titles of the page itself start with #.
bare=$([ ! -f "$site/index.html" ] || awk '
  match($0, /<a href="[^"#][^"]*" class="md-nav__link/) { split($0, part, "\""); link = part[2] }
  /<svg/ { link = "" }
  /md-ellipsis/ && link { print link; link = "" }' "$site/index.html")
if [ -n "$bare" ]; then
  fail "these pages of the menu have no icon, which the YAML header of a page names (icon: lucide/...): ${bare//$'\n'/ }"
fi
# What a page loads comes from the site: scripts, styles, fonts and pictures. The theme gets the
# library of the Mermaid diagrams from unpkg.com. A canonical link loads nothing.
elsewhere=$(
  pages -ohE '<(script|link|img|iframe|source|video|audio|object|embed)[^>]*(src|srcset|href|data)="(https?:)?//[^>]*>' | grep -v 'rel="canonical"'
  pages -ohE 'class="mermaid"'
  grep -rohE --include='*.css' '(url\(|@import)[^);]{0,3}(https?:)?//[^);]*' "$site"
) || true
if [ -n "$elsewhere" ]; then
  fail "a page of $site/ asks another site from each reader's browser: $(sort -u <<< "$elsewhere" | tr '\n' ' ')"
fi
exit "$status"
