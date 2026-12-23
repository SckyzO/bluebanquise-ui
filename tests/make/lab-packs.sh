#!/usr/bin/env bash
# `make lab-packs-up` and its companions run lab/packs/packs.sh: the images it builds, from the pinned
# commit or from a clone (PACKS_DIR), one worktree at a time on the published port, and nothing left
# behind. Checked with a stand-in docker first in PATH, as tests/make/lab.sh does. No docker is needed.
set -euo pipefail

cd "$(dirname "$0")/../.."
. tests/make/wait-for.sh
# The Makefile exports it: a run under make check must not read the caller's.
unset PACKS_DIR

here=$(pwd -P)
hash=$(printf '%s' "$here" | git hash-object --stdin | cut -c1-8)
commit=dfaa2f15db1d652fd3c0d881b120425c1ef31113
packs_tag="bluebanquise-ui-lab-packs:$hash"
node_tag="bluebanquise-ui-lab-packs-node:$hash"
site_tag="bluebanquise-ui-lab-site:$hash"

dir=$(mktemp -d)
pids=()
cleanup() {
  for p in "${pids[@]}"; do kill "$p" 2> /dev/null || true; done
  rm -rf "$dir"
}
trap cleanup EXIT

mkdir "$dir/bin"
cat > "$dir/bin/docker" << 'EOF'
#!/usr/bin/env bash
# The stand-in docker. `ps` answers FAKE_PS, the worktrees whose packs are published, and is not
# logged. Every other call is logged, with PACKS_PROBES and the images' tags beside it.
if [ "${1:-}" = ps ]; then
  printf '%s' "${FAKE_PS:-}"
  exit 0
fi
printf '%s\n' "$*" >> "$FAKE_LOG"
printf '%s %s %s %s\n' "${LAB_PACKS_IMAGE-unset}" "${LAB_PACKS_NODE_IMAGE-unset}" "${LAB_SITE_IMAGE-unset}" "${PACKS_PROBES-unset}" >> "$FAKE_ENV"
EOF
chmod +x "$dir/bin/docker"
export PATH="$dir/bin:$PATH"
export FAKE_LOG="$dir/log" FAKE_ENV="$dir/env"

status=0
fail() {
  {
    echo "FAIL: $1"
    echo "  docker calls:"
    sed 's/^/  | /' "$FAKE_LOG"
    echo "  packs.sh said:"
    sed 's/^/  | /' "$dir/out"
  } >&2
  status=1
}
# packs <expected status> <argument...>: packs.sh, its calls and its output kept.
packs() {
  local expected=$1 code=0
  shift
  : > "$FAKE_LOG"
  : > "$FAKE_ENV"
  lab/packs/packs.sh "$@" > "$dir/out" 2>&1 || code=$?
  [ "$code" -eq "$expected" ] || fail "packs.sh $*: exit status $expected expected, got $code"
}
expect_calls() { # <what> <line...>
  [ "$(cat "$FAKE_LOG")" = "$(printf '%s\n' "${@:2}")" ] || fail "$1"
}
no_docker() { [ ! -s "$FAKE_LOG" ] || fail "$1: docker was called"; }

build_packs() { echo "build -t $packs_tag --build-context management=$1 lab/packs/image"; }
pinned=$(build_packs "https://github.com/bluebanquise/bluebanquise.git#$commit:collections/management")
build_node="build -t $node_tag lab/packs/node"

# 1. The images: the packs' from the pinned commit, the nodes', and the site's when it is asked for.
packs 0 image
expect_calls "image: two builds" "$pinned" "$build_node"
packs 0 image site
expect_calls "image site: three builds" "$pinned" "$build_node" "build -t $site_tag -f lab/site/Dockerfile ."

# 2. PACKS_DIR: a clone, by an absolute or a relative path.
clone="$dir/clone"
mkdir -p "$clone/collections/management"
: > "$clone/collections/management/galaxy.yml"
clone=$(cd "$clone" && pwd -P)
for path in "$clone" "$(realpath --relative-to=. "$clone")"; do
  PACKS_DIR="$path" packs 0 image
  expect_calls "PACKS_DIR=$path: the clone's collection is built" "$(build_packs "$clone/collections/management")" "$build_node"
done

# 3. A PACKS_DIR that is no clone stops before any docker call.
for cmd in image up; do
  PACKS_DIR=/nowhere packs 1 "$cmd"
  grep -qxF "lab-packs: /nowhere/collections/management/galaxy.yml not found: PACKS_DIR must be a clone of bluebanquise" "$dir/out" || fail "PACKS_DIR=/nowhere $cmd: no message"
  no_docker "PACKS_DIR=/nowhere $cmd"
done

# 4. up: the packs and their nodes only, then the probe daemon let go once the nodes answer.
up_files="-f lab/packs/compose.yml -f lab/packs/compose.up.yml"
project="bbui-lab-packs-$hash-up"
up_calls() { # <what> <compose files>
  [ "$(sed -n 1p "$FAKE_LOG")" = "compose -p $project $2 up -d --wait --wait-timeout 60 packs c001 c002 g001" ] || fail "$1: the services started"
  sed -n 2p "$FAKE_LOG" | grep -qE "^compose -p $project $2 exec -T packs bash -c .*/dev/tcp/.*touch /faults/start-probes" || fail "$1: the probe daemon is not let go after the nodes answer"
  [ "$(wc -l < "$FAKE_LOG")" -eq 2 ] || fail "$1: not two docker calls"
  [ "$(cut -d' ' -f1-3 "$FAKE_ENV" | sort -u)" = "$packs_tag $node_tag $site_tag" ] || fail "$1: the images are not this worktree's"
}
packs 0 up
up_calls "up" "$up_files"
for line in "http://127.0.0.1:18180/webui/supervision/" "lab/users/users.yml" \
  "docker compose -p $project exec packs sh -c 'mkdir -p /faults/c001 && echo \"crit|EXT4-fs error\" > /faults/c001/dmesg'"; do
  grep -qF "$line" "$dir/out" || fail "up does not print: $line"
done
FAKE_PS="$here" packs 0 up
up_calls "up, this worktree's packs running" "$up_files"
# With a clone, its probe scripts are mounted, read-only.
PACKS_DIR="$clone" packs 0 up
up_calls "up with PACKS_DIR" "$up_files -f lab/packs/compose.clone.yml"
[ "$(cut -d' ' -f4 "$FAKE_ENV" | sort -u)" = "$clone/collections/management/roles/bluebanquise_supervision/files/probes" ] || fail "up with PACKS_DIR: the probes are not the clone's"
grep -qxF '      - ${PACKS_PROBES:?}:/usr/lib/bluebanquise/bluebanquise-supervision/probes:ro' lab/packs/compose.clone.yml || fail "compose.clone.yml: the clone's probes are not mounted :ro"

# 5. Another worktree's packs hold the port: up names it and starts nothing.
FAKE_PS=/elsewhere/bbui-ui packs 1 up
grep -qxF "lab-packs-up: the real packs of /elsewhere/bbui-ui are running: run make lab-packs-down there first" "$dir/out" || fail "another worktree's packs run: no message naming it"
no_docker "another worktree's packs run"

# 6. down: nothing of the project is left, a runner included, even when PACKS_DIR is wrong.
PACKS_DIR=/nowhere packs 0 down
expect_calls "down" "compose -p $project $up_files --profile runner down --volumes --remove-orphans"

# 7. clean-image leaves the site's image, which lab-image owns.
packs 0 clean-image
expect_calls "clean-image" "image rm $packs_tag $node_tag"
grep -q '^	-lab/packs/packs\.sh clean-image$' Makefile || fail "make clean-lab-packs fails when an image does not exist"

# 8. One place holds the pinned commit.
named=$(git grep --untracked -l dfaa2f15db1d -- lab Makefile || true)
[ "$named" = lab/packs/packs.sh ] || fail "the pinned commit is in: $named"

# 9. The published port is the up project's only, on 127.0.0.1.
grep -q '^ *ports:' lab/packs/compose.yml && fail "compose.yml publishes a port"
[ "$(grep -A 1 '^ *ports:' lab/packs/compose.up.yml | tr -d ' \n')" = "ports:-127.0.0.1:18180:80" ] || fail "compose.up.yml: not 127.0.0.1:18180:80 alone"

[ "$status" -eq 0 ] && echo "ok: lab/packs/packs.sh builds the pinned commit or a clone, keeps one worktree on the port and leaves nothing behind"
exit "$status"
