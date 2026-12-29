#!/usr/bin/env bash
# The real BlueBanquise packs beside the lab, driven by make. Usage: lab/packs/packs.sh image [site] | test | up | down | clean-image
#
#   image [site] The images built: the packs' and their nodes', and the lab's site for the comparison.
#   test  The comparison (make lab-packs): the real packs, their nodes and the lab's site under a
#         project of this worktree's own, the same requests to both sides (ask.ts), the logs of both
#         and of the BMCs, the report (report.ts), then everything down, whatever happened. What each
#         side gave stays in dist-lab/packs/<repository>/, or in that folder of LAB_PACKS_RESULTS,
#         another one under dist-lab/. It also fails when the packs or the BMCs have stopped, even with
#         every answer in.
#   up    The real packs, their three nodes and the BMCs, without the lab's side (make lab-packs-up),
#         on 127.0.0.1:18180, one per machine. The probe daemon and the workers of Operation and of
#         Slurm start once the nodes answer.
#   down  The packs of up stopped, and their volume dropped (make lab-packs-down).
#   clean-image The packs' and the nodes' images removed (make clean-lab-packs). The site's is
#         lab-image's.
#
# The packs come from two repositories, which count the same: bluebanquise/bluebanquise, which the sites
# install, and bluebanquise/user_interface, where they are developed. The comparison takes both, side by
# side. PACKS_FROM=bluebanquise or PACKS_FROM=user_interface takes one, and PACKS_DIR=<clone of either>
# that clone instead of a pinned commit, with its probe scripts mounted. `up` has one port, so one
# repository: bluebanquise unless they say otherwise.
#
# The host needs docker and git.
set -euo pipefail

cd "$(dirname "$0")/../.."
# The one place that names the commits, of the two repositories and of the collections below. Moving
# them: wiki/develop/real-packs.md, "Moving a pinned commit".
PACKS_COMMIT=dfaa2f15db1d652fd3c0d881b120425c1ef31113
USER_INTERFACE_COMMIT=31b159c62f0e053acbf1383b2d41ad924aa8eb82
# The public collections that the roles use, at the commit of a release: ansible.posix 2.2.2 and
# community.general 14.1.0. From GitHub as the packs, not from Ansible Galaxy, which can be down.
ANSIBLE_POSIX_COMMIT=e98d9a0756458be1ac710988498000973889075c
COMMUNITY_GENERAL_COMMIT=cc761228a823927e5e9e85a6d8b0683aa0269ddd

# The containers carry this path (org.bluebanquise-ui.lab.worktree).
LAB_WORKTREE=$(pwd -P)
LAB_UID=$(id -u)
LAB_GID=$(id -g)
# One tag per worktree for each image, as in lab/lab.sh, which names the site's.
worktree_hash=$(printf '%s' "$LAB_WORKTREE" | git hash-object --stdin | cut -c1-8)
LAB_PACKS_NODE_IMAGE=${LAB_PACKS_NODE_IMAGE:-bluebanquise-ui-lab-packs-node:$worktree_hash}
LAB_SITE_IMAGE=${LAB_SITE_IMAGE:-bluebanquise-ui-lab-site:$worktree_hash}
LAB_PACKS_RESULTS=${LAB_PACKS_RESULTS:-dist-lab/packs}
export LAB_WORKTREE LAB_UID LAB_GID LAB_PACKS_NODE_IMAGE LAB_SITE_IMAGE LAB_PACKS_RESULTS

repositories=(bluebanquise user_interface)
clone_file=()
# Sets what depends on the repository: the two collections the image installs, `infrastructure` being in
# bluebanquise only, and what compose.yml reads. LAB_PACKS_FROM is what the runner expects of the packs,
# LAB_PACKS_SOURCE the first line of the report. Reads PACKS_DIR: empty is unset, as make exports it.
use_source() { # <repository>
  LAB_PACKS_FROM=$1
  local bluebanquise=https://github.com/bluebanquise/bluebanquise.git#$PACKS_COMMIT:collections
  infrastructure=$bluebanquise/infrastructure
  case "$1" in
    bluebanquise)
      management=$bluebanquise/management
      LAB_PACKS_SOURCE="bluebanquise ${PACKS_COMMIT:0:8}"
      ;;
    user_interface)
      management=https://github.com/bluebanquise/user_interface.git#$USER_INTERFACE_COMMIT:collections/management
      LAB_PACKS_SOURCE="user_interface ${USER_INTERFACE_COMMIT:0:8}"
      ;;
    *)
      echo "lab-packs: PACKS_FROM must be bluebanquise or user_interface: $1" >&2
      exit 1
      ;;
  esac
  [ -z "${PACKS_DIR:-}" ] || use_clone
  LAB_PACKS_IMAGE=bluebanquise-ui-lab-packs:$worktree_hash-$LAB_PACKS_FROM
  LAB_PACKS_FOLDER=$LAB_PACKS_RESULTS/$LAB_PACKS_FROM
  export LAB_PACKS_FROM LAB_PACKS_SOURCE LAB_PACKS_IMAGE LAB_PACKS_FOLDER
}
# Whether nothing names one repository: the comparison then takes both.
both() { [ -z "${PACKS_FROM:-}${PACKS_DIR:-}" ]; }
# The clone says which of the two it is: user_interface has no collections/infrastructure, and the
# pinned one is used.
use_clone() {
  if [ ! -f "$PACKS_DIR/collections/management/galaxy.yml" ]; then
    echo "lab-packs: $PACKS_DIR/collections/management/galaxy.yml not found: PACKS_DIR must be a clone of bluebanquise or of user_interface" >&2
    exit 1
  fi
  local clone
  clone=$(cd "$PACKS_DIR" && pwd -P)
  management=$clone/collections/management
  if [ -d "$clone/collections/infrastructure" ]; then
    infrastructure=$clone/collections/infrastructure
    LAB_PACKS_FROM=bluebanquise
  else
    LAB_PACKS_FROM=user_interface
  fi
  PACKS_PROBES=$management/roles/bluebanquise_supervision/files/probes
  LAB_PACKS_SOURCE="the clone at $clone, read as $LAB_PACKS_FROM, not a pinned commit"
  export PACKS_PROBES
  clone_file=(-f lab/packs/compose.clone.yml)
}

up_project="bbui-lab-packs-$worktree_hash-up"
up=(docker compose -p "$up_project" -f lab/packs/compose.yml -f lab/packs/compose.up.yml)

# The compose client still running, if a signal cut its wait short, and spawn: as in lab/lab.sh.
child=
spawn() {
  "$@" &
  child=$!
  local status=0
  wait "$child" || status=$?
  child=
  return "$status"
}

# Before anything is emptied: nothing but a folder right under dist-lab/ may be.
check_results() {
  [[ ! "$LAB_PACKS_RESULTS" =~ ^dist-lab/[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || return 0
  echo "lab-packs: LAB_PACKS_RESULTS must be a folder under dist-lab/, as dist-lab/packs: $LAB_PACKS_RESULTS" >&2
  exit 1
}

# The comparison with each repository, both at once: each is a run of this script, with a project, an
# image and a folder of its own. What they say comes once they have ended, one after the other.
runs=()
packs_test_both() {
  check_results
  mkdir -p "$LAB_PACKS_RESULTS"
  trap 'stop_runs 130' INT
  trap 'stop_runs 143' TERM
  echo "lab-packs: comparing with ${repositories[*]} at once, the reports come at the end"
  local repository i code status=0
  for repository in "${repositories[@]}"; do
    PACKS_FROM=$repository lab/packs/packs.sh test > "$LAB_PACKS_RESULTS/$repository.log" 2>&1 &
    runs+=("$!")
  done
  for i in "${!runs[@]}"; do
    code=0
    wait "${runs[i]}" || code=$?
    cat "$LAB_PACKS_RESULTS/${repositories[i]}.log"
    [ "$code" -eq 0 ] || status=$code
  done
  exit "$status"
}
# A signal stops both, and waits: each takes its containers down. TERM, since a command in the
# background ignores Ctrl-C.
stop_runs() {
  trap '' INT TERM
  kill -TERM "${runs[@]}" 2> /dev/null || true
  wait || true
  # What may be left on the machine: a report would have shown their logs, and none runs.
  grep -hF 'lab-packs: could not tear down' "$LAB_PACKS_RESULTS"/{bluebanquise,user_interface}.log >&2 || true
  exit "$1"
}

packs_test() {
  check_results
  rm -rf "$LAB_PACKS_FOLDER"
  # docker would create it as root, and the runner could not write there.
  mkdir -p "$LAB_PACKS_FOLDER"
  project="bbui-lab-packs-$worktree_hash-$LAB_PACKS_FROM"
  compose=(docker compose -p "$project" -f lab/packs/compose.yml)
  # With the runner's profile, so that a runner a signal left behind goes too.
  compose_down=("${compose[@]}" --profile runner down --volumes --remove-orphans)
  compose+=("${clone_file[@]}")
  trap test_down EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  # A run killed outright left its containers, and its faults in their volume.
  "${compose_down[@]}"

  local status=0 stopped=0
  if ! spawn "${compose[@]}" up -d --wait --wait-timeout 60; then
    local service
    for service in packs bmc; do
      echo "lab-packs: a container did not start, the last lines of $service:" >&2
      tail_of "$service"
    done
    exit 1
  fi
  spawn "${compose[@]}" run --rm runner node lab/packs/ask.ts || status=$?
  still_running || stopped=1
  "${compose[@]}" logs --no-color --no-log-prefix packs > "$LAB_PACKS_FOLDER/packs.log"
  "${compose[@]}" logs --no-color --no-log-prefix bmc > "$LAB_PACKS_FOLDER/bmc.log"
  "${compose[@]}" logs --no-color --no-log-prefix site > "$LAB_PACKS_FOLDER/site.log"
  # After a side that stopped too: the report says what is missing.
  spawn "${compose[@]}" run --rm runner node lab/packs/report.ts dist-lab/packs || status=$?
  # Last, or the report would hide it. It fails nothing: a refused call that changes an answer is in
  # the report.
  if [ -s "$LAB_PACKS_FOLDER/bmc.log" ]; then
    echo "lab-packs: the log of the BMCs is not empty. They write the calls that they refuse (upstream may ask for something new) and their own errors:" >&2
    cat "$LAB_PACKS_FOLDER/bmc.log" >&2
  fi
  local refused
  refused=$(grep -F 'lab-slurm: refused' "$LAB_PACKS_FOLDER/packs.log" || true)
  if [ -n "$refused" ]; then
    echo "lab-packs: Slurm's stand-in commands have refused command lines (upstream may ask for something new):" >&2
    echo "$refused" >&2
  fi
  # Every answer may be in: a daemon can crash after the last request.
  [ "$status" -ne 0 ] || status=$stopped
  exit "$status"
}

# Whether the packs and the BMCs still run, with the last lines of the one that does not. A daemon
# that ends stops the packs' container.
still_running() {
  local running service all=0
  running=$("${compose[@]}" ps --status running --services packs bmc) || running=
  for service in packs bmc; do
    if ! grep -qxF "$service" <<< "$running"; then
      echo "lab-packs: the container of $service has stopped, its last lines:" >&2
      tail_of "$service"
      all=1
    fi
  done
  return "$all"
}

# Never fails: the caller has an error of its own to give.
tail_of() { "${compose[@]}" logs --no-color --no-log-prefix --tail 20 "$1" >&2 || true; }

# On every exit of packs_test: the project down, the exit status kept. When a signal cut a client
# short, a first down ends a run, and the one below removes what an up that went on has started
# (lab/lab.sh, test_down). A second Ctrl-C must not leave the containers: it is ignored here, and
# setsid keeps it from docker, which would stop at it.
test_down() {
  local status=$?
  trap '' INT TERM
  if [ -n "$child" ]; then
    setsid --wait "${compose_down[@]}" || true
    wait "$child" 2> /dev/null || true
  fi
  if ! setsid --wait "${compose_down[@]}"; then
    echo "lab-packs: could not tear down $project (docker ps -a --filter label=com.docker.compose.project=$project)" >&2
    [ "$status" -ne 0 ] || status=1
  fi
  exit "$status"
}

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
  trap '[ $? -eq 0 ] || echo "lab-packs-up: failed: make lab-packs-down removes what it left" >&2' EXIT
  "${up[@]}" up -d --wait --wait-timeout 60 packs c001 c002 g001 bmc
  # The probe daemon latches an error on a node that does not answer SSH yet. The BMCs answer: up waited.
  # shellcheck disable=SC2016 # The variables are the container's.
  "${up[@]}" exec -T packs bash -c 'for host in c001 c002 g001; do until (exec 3<> "/dev/tcp/$host/22" && read -r -t 2 line <&3 && [[ $line == SSH-* ]]) 2> /dev/null; do [ "$SECONDS" -lt 30 ] || { echo "lab-packs-up: $host does not answer on SSH" >&2; exit 1; }; sleep 0.2; done; done; touch /faults/start-probes /faults/start-worker /faults/start-slurm'
  echo "Federator: http://127.0.0.1:18180/webui/cluster/"
  echo "Supervision: http://127.0.0.1:18180/webui/supervision/"
  echo "Operation: http://127.0.0.1:18180/webui/operation/"
  echo "Slurm: http://127.0.0.1:18180/webui/slurm/"
  echo "Logins: lab/users/users.yml"
  echo "A fault on c001, which its next probe finds:"
  echo "  docker compose -p $up_project exec packs sh -c 'mkdir -p /faults/c001 && echo \"crit|EXT4-fs error\" > /faults/c001/dmesg'"
  echo "The BMC of c001 dead, until that file goes:"
  echo "  docker compose -p $up_project exec packs sh -c 'mkdir -p /faults/c001 && echo dead > /faults/c001/bmc'"
  echo "A line in the console of c001:"
  echo "  docker compose -p $up_project exec packs sh -c 'echo \"c001 login:\" >> /faults/console/c001.log'"
  echo "A job on c001, until that file goes:"
  echo "  docker compose -p $up_project exec packs sh -c 'mkdir -p /faults/c001 && echo job > /faults/c001/slurm'"
}

build_packs() { # <repository>
  use_source "$1"
  local ansible=https://github.com/ansible-collections
  docker build -t "$LAB_PACKS_IMAGE" \
    --build-context "ansible-posix=$ansible/ansible.posix.git#$ANSIBLE_POSIX_COMMIT" \
    --build-context "community-general=$ansible/community.general.git#$COMMUNITY_GENERAL_COMMIT" \
    --build-context "infrastructure=$infrastructure" \
    --build-context "management=$management" \
    lab/packs/image
}
one=${PACKS_FROM:-bluebanquise}
case "${1:-}" in
  image)
    if [ "${2:-}" = site ] && both; then
      for repository in "${repositories[@]}"; do build_packs "$repository"; done
    else
      build_packs "$one"
    fi
    docker build -t "$LAB_PACKS_NODE_IMAGE" lab/packs/node
    if [ "${2:-}" = site ]; then docker build -t "$LAB_SITE_IMAGE" -f lab/site/Dockerfile .; fi
    ;;
  test)
    if both; then packs_test_both; fi
    use_source "$one"
    packs_test
    ;;
  up)
    use_source "$one"
    packs_up
    ;;
  # Whatever is up: compose.yml wants its variables all the same. With the runner's profile: a runner
  # that a signal left would keep both networks.
  down)
    PACKS_DIR='' use_source bluebanquise
    "${up[@]}" --profile runner down --volumes --remove-orphans
    ;;
  # docker removes those that exist and exits 1 when one does not.
  clean-image)
    docker image rm "${repositories[@]/#/bluebanquise-ui-lab-packs:$worktree_hash-}" "$LAB_PACKS_NODE_IMAGE"
    ;;
  *)
    echo "usage: lab/packs/packs.sh image [site] | test | up | down | clean-image" >&2
    exit 2
    ;;
esac
