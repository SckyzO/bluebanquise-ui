#!/usr/bin/env bash
# The full lucide set behind the link icons' "All icons" (src/app/linkIcons.ts) loads on demand,
# in a chunk of its own. This fails when it lands in what every page loads: the entry chunk (the
# module script of dist/index.html) or a chunk dist/index.html preloads. It also fails when no
# chunk holds it, so a build that dropped the lazy import does not pass for one that kept it.
# `a-arrow-down` is lucide's first icon, one no page imports. Reads dist/ as `make build` left it.
set -euo pipefail

cd "$(dirname "$0")/../.."

marker='[^a-z-]a-arrow-down[^a-z-]'
index=dist/index.html

if [ ! -f "$index" ]; then
  echo "FAIL: no $index: run make build first" >&2
  exit 1
fi

# src="./assets/index-….js" and href="./assets/….js" of the module script and the modulepreloads.
eager=$(grep -oE '(src|href)="[^"]*\.js"' "$index" | sed -E 's/^(src|href)="(\.\/)?//; s/"$//' | sort -u)
if [ -z "$eager" ]; then
  echo "FAIL: no script in $index" >&2
  exit 1
fi

status=0
for f in $eager; do
  if grep -qE "$marker" "dist/$f"; then
    echo "FAIL: dist/$f, loaded by every page, holds the full icon set" >&2
    status=1
  fi
done

if ! grep -lE "$marker" dist/assets/*.js > /dev/null; then
  echo "FAIL: no chunk in dist/assets holds the full icon set" >&2
  status=1
fi

[ "$status" -eq 0 ] && echo "ok: the full icon set is in a chunk of its own, loaded on demand"
exit "$status"
