#!/usr/bin/env bash
# No JavaScript chunk of the production build may pass 500 kB, the size above which Vite warns.
# Vite only warns, and a warning in the middle of the build log goes unread: this fails instead.
# Reads dist/ as `make build` left it.
set -euo pipefail

cd "$(dirname "$0")/../.."

limit=500000 # bytes: Vite counts kB of 1000 bytes
assets=dist/assets

if ! compgen -G "$assets/*.js" > /dev/null; then
  echo "FAIL: no $assets/*.js: run make build first" >&2
  exit 1
fi

status=0
for f in "$assets"/*.js; do
  size=$(wc -c < "$f")
  if [ "$size" -gt "$limit" ]; then
    echo "FAIL: $f is $size bytes, over $limit" >&2
    status=1
  fi
done

[ "$status" -eq 0 ] && echo "ok: every JavaScript chunk is under $limit bytes"
exit "$status"
