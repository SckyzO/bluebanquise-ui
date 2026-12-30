#!/usr/bin/env bash
# docker/e2e-image.sh runs whole, for one part of the browser tests, or for the checks of the image
# alone. The CI runs the parts and the checks in jobs of their own, so a mode that leaves out more than
# it says would lose tests while every job is green. Runs the script in each mode with a stand-in docker
# first in PATH, and reads what it asked for. No docker is needed.
set -euo pipefail

cd "$(dirname "$0")/../.."

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
export TMPDIR="$dir" FAKE_LOG="$dir/log" E2E_LOCK="$dir/lock"

mkdir "$dir/bin"
cat > "$dir/bin/docker" << 'EOF'
#!/usr/bin/env bash
# Answers what the script expects of a good image.
printf '%s\n' "$*" >> "$FAKE_LOG"
case "$*" in
  inspect*Labels*) echo https://github.com/SckyzO/bluebanquise-ui ;;
  inspect*ExitCode*) echo 0 ;;
  inspect*) echo healthy ;;
  exec*licenses.txt) echo OFL-1.1 ;;
  exec*process.versions.node) echo "${FAKE_NODE:-26.15.1}" ;;
  exec*-good*) printf '%s' '{"nodeMapStyle":{"preset":"bluebanquise"}}' ;;
  exec*) printf '%s' '{"kpis":{"gpuAllocated":"avg(gpu_util{job=\"dcgm\"})"}}' ;;
  logs*-kpi) echo 'stops being read two releases from now' ;;
  wait*) echo 0 ;;
  *'playwright test'*) exit "${FAKE_TESTS:-0}" ;;
  # The server that is stopped while it starts: it opens its template, a pipe.
  run*-early*) for arg; do case "$arg" in /*:*) timeout 10 cat "${arg%%:*}" > /dev/null 2>&1 & ;; esac; done ;;
esac
EOF
chmod +x "$dir/bin/docker"
export PATH="$dir/bin:$PATH"

status=0
fail() {
  echo "FAIL: docker/e2e-image.sh $1" >&2
  sed 's/^/  | /' "$dir/out" "$FAKE_LOG" >&2
  status=1
}
runs() { # <what the mode is> <mode, or nothing>
  what="$1"
  : > "$FAKE_LOG"
  docker/e2e-image.sh image ${2:+"$2"} > "$dir/out" 2>&1 || fail "$what: exits $?"
}
# One line of each check of the image: the version of Node, the licenses, the two templates, the node map style, the early stop.
checks=('exec .*-good .*process.versions.node' '/app/dist/licenses.txt' 'run .*-mounted ' 'run .*-kpi ' 'exec .*-good .*config.json' 'kill -s TERM .*-early')
does() { grep -qE -- "$1" "$FAKE_LOG" || fail "$what: does not do '$1'"; }
leaves_out() { if grep -qE -- "$1" "$FAKE_LOG"; then fail "$what: does '$1'"; fi; }

runs 'whole'
for check in "${checks[@]}" 'playwright test$' 'stop .*-good'; do does "$check"; done
runs 'for one part' 2/4
for check in 'playwright test --shard=2/4$' 'stop .*-good'; do does "$check"; done
for check in "${checks[@]}"; do leaves_out "$check"; done
runs 'for the checks' check
for check in "${checks[@]}" 'stop .*-good'; do does "$check"; done
leaves_out 'playwright test'

# A browser test that fails fails the run, whole or in parts.
for part in '' 2/4; do
  if FAKE_TESTS=1 docker/e2e-image.sh image ${part:+"$part"} > "$dir/out" 2>&1; then
    fail "${part:-whole}: exits 0 when a browser test fails"
  fi
done

# A Node 26 with CVE-2026-143945 fails the checks.
if FAKE_NODE=26.13.0 docker/e2e-image.sh image check > "$dir/out" 2>&1; then
  fail 'check: exits 0 with Node 26.13.0'
fi

[ "$status" -eq 0 ] && echo "ok: docker/e2e-image.sh runs everything, one part of the browser tests, or every check of the image"
exit "$status"
