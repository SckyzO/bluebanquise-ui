#!/usr/bin/env bash
# The build carries the license of everything it bundles: dist/licenses.txt for the page,
# dist-server/licenses.txt for the server, both written by vite.licenses.ts. MIT, ISC, BSD and
# OFL-1.1 all ask for their text to go with the copies, and the minified chunks keep none. This
# fails when a file is missing, when a section has no license text, or when one of these has no
# section:
# - a runtime dependency of package.json, in the file of the bundle that uses it;
# - a font of dist/assets, under the OFL-1.1;
# - Tailwind CSS, whose base styles are in the stylesheet.
# Reads dist/ and dist-server/ as `make build` left them.
set -euo pipefail

cd "$(dirname "$0")/../.."

page=dist/licenses.txt
server=dist-server/licenses.txt
status=0
fail() {
  echo "FAIL: $*" >&2
  status=1
}

for f in "$page" "$server"; do
  [ -f "$f" ] || fail "no $f: run make build first, or the build no longer writes it"
done
[ "$status" -eq 0 ] || exit 1

# The sections of a file, as "name (license)". A license text may hold "## " titles of its own: a
# section's has a version.
section='^## (@?[^ ]+) - [0-9][^ ]*( [(].+[)])?$'
sections() { # file...
  sed -nE "s/$section/\1\2/p" "$@"
}

# The word "MIT" alone is no license text: each of these licenses says what it permits.
for f in "$page" "$server"; do
  empty=$(awk -v section="$section" '
    $0 ~ section { if (name != "" && !text) print name; name = $2; text = 0; next }
    tolower($0) ~ /permission|permitted/ { text = 1 }
    END { if (name != "" && !text) print name }
  ' "$f")
  for name in $empty; do fail "$f has no license text for $name"; done
done

# package.json's "dependencies" block, one name per line.
runtime=$(sed -nE '/^  "dependencies": \{/,/^  \}/s/^    "([^"]+)":.*/\1/p' package.json)
[ -n "$runtime" ] || fail "no dependencies read from package.json"
for name in $runtime; do
  case "$name" in
    pg | yaml) f=$server ;; # the server's own: the page uses the others
    *) f=$page ;;
  esac
  grep -qE "^$name( |\$)" <<< "$(sections "$f")" || fail "$f has no section for $name, a dependency of package.json"
done

grep -qE '^tailwindcss \(MIT\)$' <<< "$(sections "$page")" || fail "$page has no section for tailwindcss (MIT)"

# open-sans-latin-wght-normal-….woff2 comes from @fontsource-variable/open-sans.
families=$(sections "$page" | sed -nE 's/^@fontsource(-variable)?\/([^ ]+) \(OFL-1\.1\)$/\2/p')
fonts=0
for f in dist/assets/*.woff dist/assets/*.woff2; do
  [ -e "$f" ] || continue
  fonts=$((fonts + 1))
  found=
  for family in $families; do
    case "${f##*/}" in "$family"-*) found=1 ;; esac
  done
  [ -n "$found" ] || fail "$page has no OFL-1.1 section for ${f##*/}"
done
[ "$fonts" -gt 0 ] || fail "no font in dist/assets"

[ "$status" -eq 0 ] && echo "ok: the build carries the licenses of what it bundles"
exit "$status"
