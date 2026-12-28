#!/usr/bin/env bash
# `make lab-packs-up` and its companions run lab/packs/packs.sh: the images it builds, from a pinned
# commit of either repository (PACKS_FROM) or from a clone (PACKS_DIR), one worktree at a time on the
# published port, and nothing left behind. Checked with a stand-in docker first in PATH, as tests/make/lab.sh does. No docker is needed.
set -euo pipefail

cd "$(dirname "$0")/../.."
. tests/make/wait-for.sh
# The Makefile exports them: a run under make check must not read the caller's.
unset PACKS_DIR PACKS_FROM

here=$(pwd -P)
hash=$(printf '%s' "$here" | git hash-object --stdin | cut -c1-8)
commit=dfaa2f15db1d652fd3c0d881b120425c1ef31113
ui_commit=31b159c62f0e053acbf1383b2d41ad924aa8eb82
ansible=https://github.com/ansible-collections
public="--build-context ansible-posix=$ansible/ansible.posix.git#e98d9a0756458be1ac710988498000973889075c --build-context community-general=$ansible/community.general.git#cc761228a823927e5e9e85a6d8b0683aa0269ddd"
packs_tag="bluebanquise-ui-lab-packs:$hash-bluebanquise"
ui_packs_tag="bluebanquise-ui-lab-packs:$hash-user_interface"
node_tag="bluebanquise-ui-lab-packs-node:$hash"
site_tag="bluebanquise-ui-lab-site:$hash"

dir=$(mktemp -d)
# The runs' results, in a folder of this check's: make check leaves those of the last real run alone.
results="dist-lab/packs-make-test-$$"
export LAB_PACKS_RESULTS="$results"
pids=()
cleanup() {
  for p in "${pids[@]}"; do kill "$p" 2> /dev/null || true; done
  rm -rf "$dir" "$results"
}
trap cleanup EXIT

mkdir "$dir/bin"
cat > "$dir/bin/docker" << 'EOF'
#!/usr/bin/env bash
# The stand-in docker. `ps` answers FAKE_PS, the worktrees whose packs are published, and is not
# logged. Every other call is logged, with PACKS_PROBES, the images' tags and LAB_PACKS_FROM beside it. `up` answers
# FAKE_UP_STATUS, the runner FAKE_ASK_STATUS and FAKE_REPORT_STATUS, by the program it runs, and `down`
# FAKE_DOWN_STATUS (0 by default); `ps --status` of compose names FAKE_RUNNING, `packs` and `bmc` by
# default. The log of a service is a line that names it, that of `packs` FAKE_PACKS_LOG and that of
# `bmc` FAKE_BMC_LOG when they are set.
# FAKE_FAILS names a repository whose report fails.
# FAKE_LAST_DOWN_STATUS is the status of a `down` that comes after a blocked command.
# FAKE_BLOCK names `up` or `run`: that command blocks until the file FAKE_RELEASE exists, which a
# `down` that comes after it creates, then logs "<command> returned". Each repository has its own
# file, FAKE_RELEASE and its name: the `down` of one does not let go the command of the other. A
# blocked command also ends with the check's files.
# FAKE_LATE names a repository whose `down` waits until a command is blocked: the other's.
if [ "${1:-}" = ps ]; then
  printf '%s' "${FAKE_PS:-}"
  exit 0
fi
printf '%s\n' "$*" >> "$FAKE_LOG"
release=${FAKE_RELEASE:-}
[ -z "$release" ] || FAKE_RELEASE="$release-${LAB_PACKS_FROM:-}"
if [[ " $* " == *" run "* ]] && [ ! -d "${LAB_PACKS_FOLDER:-}" ]; then
  echo "no results folder when the runner starts" >> "$FAKE_LOG"
fi
printf '%s %s %s %s %s\n' "${LAB_PACKS_IMAGE-unset}" "${LAB_PACKS_NODE_IMAGE-unset}" "${LAB_SITE_IMAGE-unset}" "${PACKS_PROBES-unset}" "${LAB_PACKS_FROM-unset} ${LAB_PACKS_SOURCE-unset}" >> "$FAKE_ENV"
for arg in "$@"; do
  case "$arg" in
    build | exec | rm) exit 0 ;;
    up | run)
      if [ "${FAKE_BLOCK:-}" = "$arg" ]; then
        : > "$FAKE_RELEASE.wanted"
        until [ -e "$FAKE_RELEASE" ] || [ ! -e "$FAKE_LOG" ]; do sleep 0.05; done
        echo "$arg returned" >> "$FAKE_LOG"
      fi
      [ "$arg" = up ] && exit "${FAKE_UP_STATUS:-0}"
      [[ "$*" == *report.ts* ]] && [ "${FAKE_FAILS:-}" = "$LAB_PACKS_FROM" ] && exit 1
      [[ "$*" == *report.ts* ]] && exit "${FAKE_REPORT_STATUS:-0}"
      exit "${FAKE_ASK_STATUS:-0}"
      ;;
    ps)
      printf '%s\n' "${FAKE_RUNNING-packs bmc}" | tr ' ' '\n'
      exit 0
      ;;
    logs)
      if [ "${!#}" = packs ] && [ -n "${FAKE_PACKS_LOG:-}" ]; then
        printf '%s\n' "$FAKE_PACKS_LOG"
      elif [ "${!#}" != bmc ] || [ -z "${FAKE_BMC_LOG+set}" ]; then
        echo "the log of ${!#}"
      elif [ -n "$FAKE_BMC_LOG" ]; then
        echo "$FAKE_BMC_LOG"
      fi
      exit 0
      ;;
    down)
      if [ -n "${FAKE_LATE:-}" ] && [ "$FAKE_LATE" = "${LAB_PACKS_FROM:-}" ]; then
        until compgen -G "$release*.wanted" > /dev/null || [ ! -e "$FAKE_LOG" ]; do sleep 0.05; done
      fi
      if [ -n "${FAKE_RELEASE:-}" ] && [ -e "$FAKE_RELEASE.wanted" ]; then : > "$FAKE_RELEASE"; fi
      # FAKE_HOLD_DOWN: the down that comes after a blocked command lasts until that file exists.
      if [ -n "${FAKE_HOLD_DOWN:-}" ] && [ -e "$FAKE_RELEASE.wanted" ] && [ ! -e "$FAKE_HOLD_DOWN" ]; then
        echo "down waits" >> "$FAKE_LOG"
        until [ -e "$FAKE_HOLD_DOWN" ] || [ ! -e "$FAKE_LOG" ]; do sleep 0.05; done
      fi
      if [ -n "${FAKE_RELEASE:-}" ] && [ -e "$FAKE_RELEASE.wanted" ]; then exit "${FAKE_LAST_DOWN_STATUS:-0}"; fi
      exit "${FAKE_DOWN_STATUS:-0}"
      ;;
  esac
done
echo "stand-in docker: unexpected call: $*" >&2
exit 99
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
from_is() { [ "$(cut -d' ' -f5 "$FAKE_ENV" | sort -u)" = "$1" ] || fail "$2: the runner is not told $1"; }
source_is() { [ "$(cut -d' ' -f6- "$FAKE_ENV" | sort -u)" = "$1" ] || fail "$2: the report's first line does not say: $1"; }
no_docker() { [ ! -s "$FAKE_LOG" ] || fail "$1: docker was called"; }

build_packs() { # <infrastructure> <management> [tag]
  echo "build -t ${3:-$packs_tag} $public --build-context infrastructure=$1 --build-context management=$2 lab/packs/image"
}
bluebanquise="https://github.com/bluebanquise/bluebanquise.git#$commit:collections"
pinned=$(build_packs "$bluebanquise/infrastructure" "$bluebanquise/management")
ui_pinned=$(build_packs "$bluebanquise/infrastructure" "https://github.com/bluebanquise/user_interface.git#$ui_commit:collections/management" "$ui_packs_tag")
build_node="build -t $node_tag lab/packs/node"

# 1. The images: the packs' from the pinned commits, the nodes', and the site's when it is asked for,
#    for the comparison. That one takes both repositories, the packs of `up` come from one.
build_site="build -t $site_tag -f lab/site/Dockerfile ."
packs 0 image
expect_calls "image: two builds" "$pinned" "$build_node"
from_is bluebanquise "image"
# A site that is down must not stop the build: every collection comes from a commit on GitHub.
grep 'ansible-galaxy collection install' lab/packs/image/Dockerfile | grep -qvE 'install --no-deps( /src/[a-z.-]+)+$' && fail "the Dockerfile: ansible-galaxy installs something else than the folders of /src"
packs 0 image site
expect_calls "image site: the packs of both repositories, the nodes and the site" "$pinned" "$ui_pinned" "$build_node" "$build_site"
# PACKS_FROM: one repository. The infrastructure is in bluebanquise only.
PACKS_FROM=user_interface packs 0 image
expect_calls "PACKS_FROM=user_interface" "$ui_pinned" "$build_node"
from_is user_interface "PACKS_FROM=user_interface"
PACKS_FROM=user_interface packs 0 image site
expect_calls "PACKS_FROM=user_interface, image site" "$ui_pinned" "$build_node" "$build_site"
PACKS_FROM=bluebanquise packs 0 image site
expect_calls "PACKS_FROM=bluebanquise, image site" "$pinned" "$build_node" "$build_site"
for cmd in image up test; do
  PACKS_FROM=elsewhere packs 1 "$cmd"
  grep -qxF "lab-packs: PACKS_FROM must be bluebanquise or user_interface: elsewhere" "$dir/out" || fail "PACKS_FROM=elsewhere, $cmd: no message"
  no_docker "PACKS_FROM=elsewhere, $cmd"
done

# 2. PACKS_DIR: a clone, by an absolute or a relative path.
clone="$dir/clone"
for collection in management infrastructure; do
  mkdir -p "$clone/collections/$collection"
  : > "$clone/collections/$collection/galaxy.yml"
done
clone=$(cd "$clone" && pwd -P)
for path in "$clone" "$(realpath --relative-to=. "$clone")"; do
  PACKS_DIR="$path" packs 0 image
  expect_calls "PACKS_DIR=$path: the clone's collections are built" "$(build_packs "$clone/collections/infrastructure" "$clone/collections/management")" "$build_node"
done
# A clone of user_interface, which has no infrastructure: the pinned one, whatever PACKS_FROM says.
ui_clone="$(dirname "$clone")/ui-clone"
mkdir -p "$ui_clone/collections"
cp -R "$clone/collections/management" "$ui_clone/collections/"
PACKS_FROM=user_interface PACKS_DIR="$clone" packs 0 image
from_is bluebanquise "a clone of bluebanquise, PACKS_FROM=user_interface"
for from in '' bluebanquise; do
  PACKS_FROM="$from" PACKS_DIR="$ui_clone" packs 0 image
  expect_calls "a clone of user_interface, PACKS_FROM=$from" "$(build_packs "$bluebanquise/infrastructure" "$ui_clone/collections/management" "$ui_packs_tag")" "$build_node"
  from_is user_interface "a clone of user_interface, PACKS_FROM=$from"
done

# 3. A PACKS_DIR that is no clone stops before any docker call and names the file it misses.
PACKS_DIR=/nowhere packs 1 image
grep -qxF "lab-packs: /nowhere/collections/management/galaxy.yml not found: PACKS_DIR must be a clone of bluebanquise or of user_interface" "$dir/out" || fail "PACKS_DIR=/nowhere: no message"
no_docker "PACKS_DIR=/nowhere"

# 4. up: the packs, their nodes and the BMCs only, then the probe daemon and the workers of Operation
#    and of Slurm let go once the nodes answer.
up_files="-f lab/packs/compose.yml -f lab/packs/compose.up.yml"
project="bbui-lab-packs-$hash-up"
up_calls() { # <what> <compose files>
  [ "$(sed -n 1p "$FAKE_LOG")" = "compose -p $project $2 up -d --wait --wait-timeout 60 packs c001 c002 g001 bmc" ] || fail "$1: the services started"
  sed -n 2p "$FAKE_LOG" | grep -qE "^compose -p $project $2 exec -T packs bash -c .*/dev/tcp/.*touch /faults/start-probes /faults/start-worker /faults/start-slurm$" || fail "$1: the probe daemon and the workers are not let go after the nodes answer"
  [ "$(wc -l < "$FAKE_LOG")" -eq 2 ] || fail "$1: not two docker calls"
  [ "$(cut -d' ' -f1-3 "$FAKE_ENV" | sort -u)" = "$packs_tag $node_tag $site_tag" ] || fail "$1: the images are not this worktree's"
}
packs 0 up
up_calls "up" "$up_files"
for line in "Federator: http://127.0.0.1:18180/webui/cluster/" "http://127.0.0.1:18180/webui/supervision/" "http://127.0.0.1:18180/webui/operation/" "http://127.0.0.1:18180/webui/slurm/" "lab/users/users.yml" \
  "docker compose -p $project exec packs sh -c 'mkdir -p /faults/c001 && echo job > /faults/c001/slurm'" \
  "docker compose -p $project exec packs sh -c 'mkdir -p /faults/c001 && echo \"crit|EXT4-fs error\" > /faults/c001/dmesg'" \
  "docker compose -p $project exec packs sh -c 'mkdir -p /faults/c001 && echo dead > /faults/c001/bmc'" \
  "docker compose -p $project exec packs sh -c 'echo \"c001 login:\" >> /faults/console/c001.log'"; do
  grep -qF "$line" "$dir/out" || fail "up does not print: $line"
done
FAKE_PS="$here" packs 0 up
up_calls "up, this worktree's packs running" "$up_files"
# With a clone, its probe scripts are mounted, read-only.
PACKS_DIR="$clone" packs 0 image site
expect_calls "image site with PACKS_DIR: the clone alone" "$(build_packs "$clone/collections/infrastructure" "$clone/collections/management")" "$build_node" "$build_site"
PACKS_DIR="$clone" packs 0 up
up_calls "up with PACKS_DIR" "$up_files -f lab/packs/compose.clone.yml"
[ "$(cut -d' ' -f4 "$FAKE_ENV" | sort -u)" = "$clone/collections/management/roles/bluebanquise_supervision/files/probes" ] || fail "up with PACKS_DIR: the probes are not the clone's"
grep -qxF '      - ${PACKS_PROBES:?}:/usr/lib/bluebanquise/bluebanquise-supervision/probes:ro' lab/packs/compose.clone.yml || fail "compose.clone.yml: the clone's probes are not mounted :ro"

# 5. Another worktree's packs hold the port: up names it and starts nothing.
FAKE_PS=/elsewhere/bbui-ui packs 1 up
grep -qxF "lab-packs-up: the real packs of /elsewhere/bbui-ui are running: run make lab-packs-down there first" "$dir/out" || fail "another worktree's packs run: no message naming it"
no_docker "another worktree's packs run"

# 6. down: nothing of the project is left, a runner included, even when PACKS_DIR or PACKS_FROM is wrong.
#    compose.yml asks for the runner's variables all the same.
PACKS_FROM=elsewhere PACKS_DIR=/nowhere packs 0 down
from_is bluebanquise "down"
expect_calls "down" "compose -p $project $up_files --profile runner down --volumes --remove-orphans"

# 7. clean-image leaves the site's image, which lab-image owns.
packs 0 clean-image
expect_calls "clean-image" "image rm $packs_tag $ui_packs_tag $node_tag"
grep -q '^	-lab/packs/packs\.sh clean-image$' Makefile || fail "make clean-lab-packs fails when an image does not exist"

# 8. One place holds the pinned commits.
for pinned_commit in dfaa2f15db1d 31b159c62f0e e98d9a075645 cc761228a823; do
  named=$(git grep --untracked -l "$pinned_commit" -- lab Makefile || true)
  [ "$named" = lab/packs/packs.sh ] || fail "the pinned commit $pinned_commit is in: $named"
done

# 9. The published port is the up project's only, on 127.0.0.1.
grep -q '^ *ports:' lab/packs/compose.yml && fail "compose.yml publishes a port"
[ "$(grep -A 1 '^ *ports:' lab/packs/compose.up.yml | tr -d ' \n')" = "ports:-127.0.0.1:18180:80" ] || fail "compose.up.yml: not 127.0.0.1:18180:80 alone"

# 10. test: a clean start, since a run killed outright leaves its containers and its faults; both sides
#     up; the requests; the logs of both sides and of the BMCs; the report; then down, whatever happened.
#     One repository here: section 14 has the two at once.
export PACKS_FROM=bluebanquise
folder="$results/bluebanquise"
project="bbui-lab-packs-$hash-bluebanquise"
compose="compose -p $project -f lab/packs/compose.yml"
down="$compose --profile runner down --volumes --remove-orphans"
up="$compose up -d --wait --wait-timeout 60"
ask="$compose run --rm runner node lab/packs/ask.ts"
running="$compose ps --status running --services packs bmc"
logs_packs="$compose logs --no-color --no-log-prefix packs"
logs_bmc="$compose logs --no-color --no-log-prefix bmc"
logs_site="$compose logs --no-color --no-log-prefix site"
report="$compose run --rm runner node lab/packs/report.ts dist-lab/packs"
whole=("$down" "$up" "$ask" "$running" "$logs_packs" "$logs_bmc" "$logs_site" "$report" "$down")
mkdir -p "$folder"
: > "$folder/old.json"
packs 0 test
expect_calls "test: the whole run" "${whole[@]}"
[ ! -e "$folder/old.json" ] || fail "test: the results of the last run are still there"
[ "$(cat "$folder"/{packs,bmc,site}.log)" = "$(printf 'the log of %s\n' packs bmc site)" ] || fail "test: the logs are not kept"
FAKE_REPORT_STATUS=1 packs 1 test
expect_calls "test, the report fails: down all the same" "${whole[@]}"
FAKE_ASK_STATUS=1 packs 1 test
expect_calls "test, a side stops: the report still runs" "${whole[@]}"
FAKE_UP_STATUS=1 packs 1 test
expect_calls "test, up fails: no request, the last lines of packs and of bmc, running or not, and down" "$down" "$up" "$compose logs --no-color --no-log-prefix --tail 20 packs" "$compose logs --no-color --no-log-prefix --tail 20 bmc" "$down"
# A container that has stopped fails the run, after the report, even when every answer is in: a worker
# may crash after the last request.
stops() { # <service> <what still runs>
  FAKE_RUNNING="$2" packs 1 test
  expect_calls "test, $1 stopped: its last lines are shown, and the report still runs" "$down" "$up" "$ask" "$running" "$compose logs --no-color --no-log-prefix --tail 20 $1" "$logs_packs" "$logs_bmc" "$logs_site" "$report" "$down"
  grep -qxF "lab-packs: the container of $1 has stopped, its last lines:" "$dir/out" || fail "test, $1 stopped: no message naming it"
}
stops packs bmc
stops bmc packs
# The status of a run that fails already is kept.
FAKE_RUNNING=packs FAKE_REPORT_STATUS=3 packs 3 test
# What the BMCs have refused is shown, and does not fail the run.
bmc_log="lab-packs: the log of the BMCs is not empty."
FAKE_BMC_LOG='c001-bmc: "GET /redfish/v1/New HTTP/1.1" 404' packs 0 test
grep -qF "$bmc_log" "$dir/out" || fail "test, the BMCs refused a call: no message"
grep -qxF 'c001-bmc: "GET /redfish/v1/New HTTP/1.1" 404' "$dir/out" || fail "test, the BMCs refused a call: it is not shown"
FAKE_BMC_LOG='' packs 0 test
grep -qF "$bmc_log" "$dir/out" && fail "test, the BMCs refused nothing: a message all the same"
# The command lines that the stand-in commands of Slurm have refused too: the worker and on_fail log
# them, inside lines of their own. No other line of that log is shown.
slurm_log="lab-packs: Slurm's stand-in commands have refused command lines"
refused='12:00:00 [ERROR] drain of c001 failed: lab-slurm: refused: scontrol show node c001'
FAKE_PACKS_LOG=$'12:00:00 [INFO] starting\n'"$refused" packs 0 test
grep -qF "$slurm_log" "$dir/out" || fail "test, Slurm's stand-in refused a command: no message"
grep -qxF "$refused" "$dir/out" || fail "test, Slurm's stand-in refused a command: its line is not shown"
grep -qF '[INFO] starting' "$dir/out" && fail "test, Slurm's stand-in refused a command: the rest of the log is shown"
FAKE_PACKS_LOG='12:00:00 [INFO] starting' packs 0 test
grep -qF "$slurm_log" "$dir/out" && fail "test, Slurm's stand-in refused nothing: a message all the same"
FAKE_DOWN_STATUS=1 packs 1 test
grep -qF "could not tear down $project" "$dir/out" || fail "test, down fails: no message naming $project"
PACKS_DIR="$clone" packs 0 test
grep -qF "$compose -f lab/packs/compose.clone.yml up -d --wait" "$FAKE_LOG" || fail "test with PACKS_DIR: the clone's probes are not mounted"
source_is "the clone at $clone, read as bluebanquise, not a pinned commit" "test with PACKS_DIR"
PACKS_DIR="$ui_clone" packs 0 test
source_is "the clone at $ui_clone, read as user_interface, not a pinned commit" "test with PACKS_DIR, a clone of user_interface"
PACKS_DIR=/nowhere packs 1 test
no_docker "PACKS_DIR=/nowhere test"

# 11. The results folder is emptied: one that is not under dist-lab/ is refused before anything runs.
for bad in . lab "$dir" dist-lab dist-lab/ dist-lab/. dist-lab/../lab dist-lab//x; do
  LAB_PACKS_RESULTS="$bad" packs 1 test
  grep -qF "lab-packs: LAB_PACKS_RESULTS must be a folder under dist-lab/" "$dir/out" || fail "LAB_PACKS_RESULTS=$bad is not refused"
  no_docker "LAB_PACKS_RESULTS=$bad"
done

# 12. TERM while up starts the containers, or while the runner works: not 0, and a down after the
#     interrupted command has ended, since an up that had created nothing yet goes on (tests/make/lab.sh).
ended() { ! kill -0 "$run" 2> /dev/null; }
for step in up run; do
  : > "$FAKE_LOG"
  FAKE_BLOCK="$step" FAKE_RELEASE="$dir/$step-released" lab/packs/packs.sh test > "$dir/out" 2>&1 &
  run=$!
  pids+=("$run")
  call=$up
  [ "$step" = up ] || call=$ask
  wait_for "$step to start" grep -qxF "$call" "$FAKE_LOG" || exit 1
  kill -TERM "$run"
  wait_for "packs.sh to end after TERM during $step" ended || exit 1
  code=0
  wait "$run" || code=$?
  [ "$code" -ne 0 ] || fail "TERM during $step: exits 0"
  [ "$(tail -n 2 "$FAKE_LOG")" = "$(printf '%s\n' "$step returned" "$down")" ] || fail "TERM during $step: no down after it returned"
  grep -qF report.ts "$FAKE_LOG" && fail "TERM during $step: the report runs"
done

# 13. A second Ctrl-C during the teardown does not cut it short. It goes to the whole process group,
#     docker included: the teardown's docker is in a session of its own.
: > "$FAKE_LOG"
FAKE_BLOCK=run FAKE_RELEASE="$dir/twice" FAKE_HOLD_DOWN="$dir/hold-down" setsid lab/packs/packs.sh test > "$dir/out" 2>&1 &
run=$!
pids+=("$run")
wait_for "the runner to start" grep -qxF "$ask" "$FAKE_LOG" || exit 1
kill -TERM -- "-$run"
wait_for "the teardown to start" grep -qx "down waits" "$FAKE_LOG" || exit 1
kill -TERM -- "-$run"
: > "$dir/hold-down"
wait_for "packs.sh to end after a second TERM" ended || exit 1
[ "$(grep -cxF "$down" "$FAKE_LOG")" -eq 3 ] && [ "$(tail -n 1 "$FAKE_LOG")" = "$down" ] || fail "a second TERM during the teardown cuts it short"

# 14. test, both repositories at once: the whole run of each, their reports one after the other, and
#     the failure of one kept.
unset PACKS_FROM
both_projects() { # <what>: each project has made the calls of a whole run, in order
  local from
  for from in bluebanquise user_interface; do
    [ "$(grep -F "compose -p bbui-lab-packs-$hash-$from " "$FAKE_LOG")" = "$(printf '%s\n' "${whole[@]//-bluebanquise /-$from }")" ] || fail "$1: not the whole run of $from"
  done
  [ "$(wc -l < "$FAKE_LOG")" -eq $((2 * ${#whole[@]})) ] || fail "$1: other docker calls"
}
packs 0 test
both_projects "test, both"
[ "$(cut -d' ' -f1,5 "$FAKE_ENV" | sort -u)" = "$(printf '%s\n' "$packs_tag bluebanquise" "$ui_packs_tag user_interface")" ] || fail "test, both: an image or what the runner is told is not its repository's"
for from in bluebanquise user_interface; do
  [ "$(cat "$results/$from/packs.log")" = "the log of packs" ] || fail "test, both: the results of $from are not in their folder"
done
FAKE_REPORT_STATUS=3 packs 3 test
both_projects "test, both, the reports fail"
FAKE_FAILS=user_interface packs 1 test
both_projects "test, both, user_interface fails"
FAKE_FAILS=bluebanquise packs 1 test
both_projects "test, both, bluebanquise fails"
LAB_PACKS_RESULTS=lab packs 1 test
no_docker "test, both, LAB_PACKS_RESULTS=lab"
# TERM: both are stopped, and take their containers down before the script ends. user_interface
# begins, with a down, once the runner of bluebanquise is blocked: it must not let that runner go.
: > "$FAKE_LOG"
FAKE_BLOCK=run FAKE_LATE=user_interface FAKE_RELEASE="$dir/both" lab/packs/packs.sh test > "$dir/out" 2> "$dir/err" &
run=$!
pids+=("$run")
both_ask() { [ "$(grep -c 'node lab/packs/ask.ts$' "$FAKE_LOG")" -eq 2 ]; }
wait_for "both runners to start" both_ask || exit 1
kill -TERM "$run"
wait_for "packs.sh to end after TERM, both repositories running" ended || exit 1
code=0
wait "$run" || code=$?
[ "$code" -eq 143 ] || fail "TERM, both: exits $code"
for from in bluebanquise user_interface; do
  [ "$(grep -F "compose -p bbui-lab-packs-$hash-$from " "$FAKE_LOG" | tail -n 1)" = "${down//-bluebanquise /-$from }" ] || fail "TERM, both: $from is not down"
done
grep -qF report.ts "$FAKE_LOG" && fail "TERM, both: a report runs"
[ ! -s "$dir/err" ] || fail "TERM, both: something on stderr: $(cat "$dir/err")"
# The same, and what they started cannot be removed: the terminal says it, not the logs alone.
: > "$FAKE_LOG"
FAKE_BLOCK=run FAKE_LATE=user_interface FAKE_RELEASE="$dir/both-left" FAKE_LAST_DOWN_STATUS=1 lab/packs/packs.sh test > "$dir/out" 2> "$dir/err" &
run=$!
pids+=("$run")
wait_for "both runners to start" both_ask || exit 1
kill -TERM "$run"
wait_for "packs.sh to end after TERM, its teardowns failing" ended || exit 1
code=0
wait "$run" || code=$?
[ "$code" -eq 143 ] || fail "TERM, both, down fails: exits $code"
for from in bluebanquise user_interface; do
  grep -qF "lab-packs: could not tear down bbui-lab-packs-$hash-$from " "$dir/err" || fail "TERM, both, down fails: no message naming the project of $from"
done

# 15. An up that fails says how to remove what it left.
: > "$FAKE_LOG"
if FAKE_UP_STATUS=1 lab/packs/packs.sh up > "$dir/out" 2>&1; then fail "a failed up exits 0"; fi
grep -q "make lab-packs-down removes" "$dir/out" || fail "a failed up does not name make lab-packs-down"

[ "$status" -eq 0 ] && echo "ok: lab/packs/packs.sh builds the pinned commits or a clone, compares with both repositories at once, keeps one worktree on the port, and tears a comparison down on every exit"
exit "$status"
