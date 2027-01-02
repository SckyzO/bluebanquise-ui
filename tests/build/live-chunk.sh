#!/usr/bin/env bash
# A live site never loads the simulator. Each mode is a chunk of its own (startDemo-….js and
# startLive-….js) that src/main.tsx loads on demand: this fails when one is missing, when
# dist/index.html loads either, or when the simulator lands in what a live page loads. That is the
# static import closure of index.html's scripts and preloads and of startLive-….js: each chunk's
# `import … from "./x.js"` and `import "./x.js"`, followed to the end. The simulator is known by its
# marker, the seed of src/sim/world.ts, which must be in startDemo-….js and in no other file of
# dist/assets: a chunk that a live page would load on demand may not hold it either. Reads dist/ as
# `make build` left it.
#
# A live site reads all that its pages show, so no file of dist/assets says "Not connected yet"
# either, the words of a page whose source had no code.
#
# The login page of the demo, known by its words, and the portraits of its accounts, known by the id
# of their SVG, are in startDemo-….js alone too.
set -euo pipefail

cd "$(dirname "$0")/../.."

marker=20261211
index=dist/index.html

if [ ! -f "$index" ]; then
  echo "FAIL: no $index: run make build first" >&2
  exit 1
fi

# The one chunk of a mode.
chunk() { # name
  local found
  found=$(compgen -G "dist/assets/$1-*.js" || true)
  if [ -z "$found" ] || [ "$(wc -l <<< "$found")" -ne 1 ]; then
    echo "FAIL: dist/assets must hold one $1-….js, found: ${found:-none}" >&2
    return 1
  fi
  echo "${found#dist/assets/}"
}
demo=$(chunk startDemo)
live=$(chunk startLive)

# src="./assets/index-….js" and href="./assets/….js" of the module script and the modulepreloads.
eager=$(grep -oE '(src|href)="[^"]*\.js"' "$index" | sed -E 's/^.*\///; s/"$//' | sort -u)
if [ -z "$eager" ]; then
  echo "FAIL: no script in $index" >&2
  exit 1
fi

# The chunks a chunk imports statically: import("./x.js"), with its parenthesis, is on demand.
imports() { # chunk
  grep -oE '(from|import) ?"\./[^"]+\.js"' "dist/assets/$1" | sed -E 's/^.*"\.\///; s/"$//' | sort -u || true
}

# The chunks given and all they import, one per line.
closure() { # chunk...
  local queue=("$@") seen=' ' f
  while [ "${#queue[@]}" -gt 0 ]; do
    f=${queue[0]}
    queue=("${queue[@]:1}")
    case "$seen" in *" $f "*) continue ;; esac
    seen+="$f "
    echo "$f"
    mapfile -t -O "${#queue[@]}" queue < <(imports "$f")
  done
}

status=0
for f in "$demo" "$live"; do
  if grep -qxF "$f" <<< "$eager"; then
    echo "FAIL: $index loads dist/assets/$f, which must be loaded on demand" >&2
    status=1
  fi
done

# An entry chunk that imports nothing would mean that the closure below reads nothing.
if [ -z "$(for f in $eager; do imports "$f"; done)" ]; then
  echo "FAIL: no static import found in the scripts of $index: did the bundler change how it writes them?" >&2
  status=1
fi

if ! grep -qF "$marker" "dist/assets/$demo"; then
  echo "FAIL: dist/assets/$demo does not hold the simulator's seed ($marker)" >&2
  status=1
fi
for f in dist/assets/*; do
  if [ "$f" != "dist/assets/$demo" ] && grep -qF "$marker" "$f"; then
    echo "FAIL: $f holds the simulator ($marker), which belongs in dist/assets/$demo alone" >&2
    status=1
  fi
done
# shellcheck disable=SC2086 # One chunk per word.
loaded=$(closure $eager "$live")
if grep -qxF "$demo" <<< "$loaded"; then
  echo "FAIL: dist/assets/$demo, the demo, is loaded on a live site" >&2
  status=1
fi

login='The password of everyone is'
if [ "$(grep -rlF "$login" dist/assets)" != "dist/assets/$demo" ]; then
  echo "FAIL: \"$login\", of the demo's login page, must be in dist/assets/$demo and in no other file" >&2
  status=1
fi

portrait='demo-portrait'
if [ "$(grep -rlF "$portrait" dist/assets)" != "dist/assets/$demo" ]; then
  echo "FAIL: \"$portrait\", of the portraits of the demo's accounts, must be in dist/assets/$demo and in no other file" >&2
  status=1
fi

waiting='Not connected yet'
if found=$(grep -rlF "$waiting" dist/assets); then
  echo "FAIL: \"$waiting\" is in $found: a live site reads all that its pages show" >&2
  status=1
fi

[ "$status" -eq 0 ] && echo "ok: the simulator is in a chunk of its own, which a live site never loads, and no page waits for its code"
exit "$status"
