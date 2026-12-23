#!/usr/bin/env bash
# The real BlueBanquise packs beside the lab, driven by make. Usage: lab/packs/packs.sh image [site] | up | down | clean-image
#
#   image [site] The images built: the packs' and their nodes', and the lab's site for the comparison.
#   up    The real packs and their three nodes, without the lab's side (make lab-packs-up), on
#         127.0.0.1:18180, one per machine. The probe daemon starts once the nodes answer.
#   down  The packs of up stopped, and their volume dropped (make lab-packs-down).
#   clean-image The packs' and the nodes' images removed (make clean-lab-packs). The site's is
#         lab-image's.
#
# PACKS_DIR=<clone of bluebanquise> builds from that clone instead of the pinned commit, and mounts
# its probe scripts.
#
# The host needs docker and git.
set -euo pipefail

cd "$(dirname "$0")/../.."
# The one place that names the commit of bluebanquise/bluebanquise. Moving it: README, "The real packs".
PACKS_COMMIT=dfaa2f15db1d652fd3c0d881b120425c1ef31113

# The containers carry this path (org.bluebanquise-ui.lab.worktree).
LAB_WORKTREE=$(pwd -P)
LAB_UID=$(id -u)
LAB_GID=$(id -g)
# One tag per worktree for each image, as in lab/lab.sh, which names the site's.
worktree_hash=$(printf '%s' "$LAB_WORKTREE" | git hash-object --stdin | cut -c1-8)
LAB_PACKS_IMAGE=${LAB_PACKS_IMAGE:-bluebanquise-ui-lab-packs:$worktree_hash}
LAB_PACKS_NODE_IMAGE=${LAB_PACKS_NODE_IMAGE:-bluebanquise-ui-lab-packs-node:$worktree_hash}
LAB_SITE_IMAGE=${LAB_SITE_IMAGE:-bluebanquise-ui-lab-site:$worktree_hash}
export LAB_WORKTREE LAB_UID LAB_GID LAB_PACKS_IMAGE LAB_PACKS_NODE_IMAGE LAB_SITE_IMAGE

# The collection the image installs, and the compose file that a clone adds.
management=https://github.com/bluebanquise/bluebanquise.git#$PACKS_COMMIT:collections/management
clone_file=()
# Reads PACKS_DIR, for the commands that build or start the packs. Empty is unset: make exports it.
use_clone() {
  [ -n "${PACKS_DIR:-}" ] || return 0
  if [ ! -f "$PACKS_DIR/collections/management/galaxy.yml" ]; then
    echo "lab-packs: $PACKS_DIR/collections/management/galaxy.yml not found: PACKS_DIR must be a clone of bluebanquise" >&2
    exit 1
  fi
  management=$(cd "$PACKS_DIR/collections/management" && pwd -P)
  PACKS_PROBES=$management/roles/bluebanquise_supervision/files/probes
  export PACKS_PROBES
  clone_file=(-f lab/packs/compose.clone.yml)
}

up_project="bbui-lab-packs-$worktree_hash-up"
up=(docker compose -p "$up_project" -f lab/packs/compose.yml -f lab/packs/compose.up.yml)

packs_up() {
  # The port is one per machine: name the worktree that has it.
  local other
  other=$(docker ps --filter publish=18180 --format '{{.Label "org.bluebanquise-ui.lab.worktree"}}' \
    | grep -vxF -e "$LAB_WORKTREE" -e '' | head -n 1 || true)
  if [ -n "$other" ]; then
    echo "lab-packs-up: the real packs of $other are running: run make lab-packs-down there first" >&2
    exit 1
  fi
  up+=("${clone_file[@]}")
  "${up[@]}" up -d --wait --wait-timeout 60 packs c001 c002 g001
  # The daemon latches an error on a node that does not answer SSH yet.
  # shellcheck disable=SC2016 # The variables are the container's.
  "${up[@]}" exec -T packs bash -c 'for host in c001 c002 g001; do until (exec 3<> "/dev/tcp/$host/22" && read -r -t 2 line <&3 && [[ $line == SSH-* ]]) 2> /dev/null; do [ "$SECONDS" -lt 30 ] || { echo "lab-packs-up: $host does not answer on SSH" >&2; exit 1; }; sleep 0.2; done; done; touch /faults/start-probes'
  echo "Supervision: http://127.0.0.1:18180/webui/supervision/"
  echo "Logins: lab/users/users.yml"
  echo "A fault on c001, which its next probe finds:"
  echo "  docker compose -p $up_project exec packs sh -c 'mkdir -p /faults/c001 && echo \"crit|EXT4-fs error\" > /faults/c001/dmesg'"
}

case "${1:-}" in
  image)
    use_clone
    docker build -t "$LAB_PACKS_IMAGE" --build-context "management=$management" lab/packs/image
    docker build -t "$LAB_PACKS_NODE_IMAGE" lab/packs/node
    if [ "${2:-}" = site ]; then docker build -t "$LAB_SITE_IMAGE" -f lab/site/Dockerfile .; fi
    ;;
  up)
    use_clone
    packs_up
    ;;
  # With the runner's profile: a runner that a signal left would keep both networks.
  down) "${up[@]}" --profile runner down --volumes --remove-orphans ;;
  # docker removes the one that exists and exits 1 when the other does not.
  clean-image) docker image rm "$LAB_PACKS_IMAGE" "$LAB_PACKS_NODE_IMAGE" ;;
  *)
    echo "usage: lab/packs/packs.sh image [site] | up | down | clean-image" >&2
    exit 2
    ;;
esac
