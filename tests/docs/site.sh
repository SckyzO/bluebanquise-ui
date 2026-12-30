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
# The path at the top of a page keeps the name that overrides/main.html gives it. The page must show
# it: the theme's name written another way would pass unseen.
if pages -q 'class="md-path" aria-label="Navigation"' || ! pages -q 'class="md-path" aria-label="Breadcrumb"'; then
  fail "the path at the top of the pages of $site/ has the name of the menu, and a screen reader cannot tell them apart: check overrides/main.html"
fi
# A name that Lucide does not have fails the build. A page with no icon at all does not. The first
# page has an empty address in its own menu; the links to its titles start with #. One line for each
# link of the menu, "bare" before those with no icon.
menu=$([ ! -f "$site/index.html" ] || awk '
  match($0, /<a href="[^"#]*" class="md-nav__link/) { split($0, part, "\""); link = part[2] ? part[2] : "./"; icon = "" }
  /<svg/ { icon = "icon" }
  /md-ellipsis/ && link { print (icon ? icon : "bare"), link; link = "" }' "$site/index.html")
bare=$(sed -n 's/^bare //p' <<< "$menu" | tr '\n' ' ')
if [ -z "$menu" ]; then
  fail "no link of the menu found in $site/index.html, so none was checked for its icon: the theme writes them another way, correct this check"
elif [ -n "$bare" ]; then
  fail "these pages of the menu have no icon, which the YAML header of a page names (icon: lucide/...): ${bare% }"
fi
# What a page loads comes from the site: scripts, styles, fonts and pictures. The theme gets the
# library of the Mermaid diagrams from unpkg.com. A canonical link loads nothing. A tag may go on over
# several lines, so the pages are read whole.
elsewhere=$(
  pages -zohE "<(script|link|img|iframe|source|video|audio|object|embed)[^>]*[\"'=, ](https?:)?//[^>]*>" | tr '\n\0' ' \n' | grep -v 'rel="canonical"'
  pages -ohE 'class="mermaid"'
  grep -rohE --include='*.css' --include='*.html' '(url\(|@import)[^);]{0,3}(https?:)?//[^);]*' "$site"
) || true
if [ -n "$elsewhere" ]; then
  fail "a page of $site/ asks another site from each reader's browser: $(sort -u <<< "$elsewhere" | tr '\n' ' ')"
fi
exit "$status"
