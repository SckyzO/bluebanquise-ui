#!/usr/bin/env bash
# The lab's compose projects, driven by make. Usage: lab/lab.sh image | test | test-slow | up | check | scenario | reset | logs | down | clean | clean-image
#
#   image The two images built (make lab-image), the site's and BBUI's, under the tags compose runs.
#   test  The lab tests (make lab-test): the lab under a project of this worktree's own, its health
#         awaited, the tests from the runner on its network, then those in a browser, then the
#         outage test, during which Prometheus is stopped and started, then the project down,
#         whatever happened. Each of the three runs even when one before it failed. The exit status
#         is that of the first that failed.
#   test-slow The slow lab tests (make lab-test-slow): the same steps, with the slow config, the
#         scenarios that wait for the rules' delays, then two outages as above: of Loki, in a
#         browser, then of Prometheus while an alert holds a claim.
#   up    The demo (make lab-up): the project bbui-lab, one per machine, with BBUI and the packs
#         behind Apache, Grafana, Prometheus and Alertmanager on 127.0.0.1 (18080, 18300, 19090 and
#         19093, set again by LAB_HTTP_PORT, LAB_GRAFANA_PORT, LAB_PROMETHEUS_PORT and
#         LAB_ALERTMANAGER_PORT, never to 8080). A render written again is read by Prometheus,
#         Alertmanager and Alloy (SIGHUP), an edited template by BBUI (a restart), and the lab's
#         health is awaited.
#   check The render checked (make lab-check) by promtool and amtool, at the versions the lab runs
#         and at the floors (the oldest the rules and the configuration must still load in), with
#         the variant of the lab tests, then the questions of a trial (lab/tests/trial.promtool.yml)
#         by promtool, config.alloy by alloy validate and lab/config/loki.yml by loki
#         -verify-config, at the versions the lab runs. Every check runs; the exit status is 1 when
#         one failed.
#   scenario <id> [auto], reset, logs
#         The running demo driven and followed from the terminal (make lab-scenario, lab-reset,
#         lab-logs): the next step of a scenario, or its autoplay; a new world; the site's log. Each
#         refuses when this worktree's lab does not run.
#   down  The demo stopped, its volumes kept: the data of Prometheus, Alertmanager, Loki, Grafana and
#         BBUI (make lab-down).
#   clean The demo stopped and its volumes dropped (make lab-clean).
#   clean-image
#         This worktree's two images removed (make clean-lab-image).
#
# The host needs docker and git.
set -euo pipefail

cd "$(dirname "$0")/.."
# The containers carry this path (org.bluebanquise-ui.lab.worktree), and the runner mounts it.
LAB_WORKTREE=$(pwd -P)
LAB_UID=$(id -u)
LAB_GID=$(id -g)
# One tag per worktree for each image, the site's and BBUI's (the 8 hex of its path, as the test
# project's name has), so that another worktree's build never replaces what this one runs.
# LAB_SITE_IMAGE and LAB_BBUI_IMAGE override them. Git is a host requirement, sha256sum is not.
worktree_hash=$(printf '%s' "$LAB_WORKTREE" | git hash-object --stdin | cut -c1-8)
LAB_SITE_IMAGE=${LAB_SITE_IMAGE:-bluebanquise-ui-lab-site:$worktree_hash}
LAB_BBUI_IMAGE=${LAB_BBUI_IMAGE:-bluebanquise-ui:lab-$worktree_hash}
# The tools' images, the ones the lab runs and the floors lab-check also loads the render in: one
# place to bump them (Docker Hub, 2026-12-18).
LAB_PROMETHEUS_IMAGE=prom/prometheus:v3.17.0@sha256:a6f2ddb4d32d78318cb4b13444db5bc15121785be19b74599ae1067a9a20761c
LAB_ALERTMANAGER_IMAGE=prom/alertmanager:v0.35.1@sha256:4e3d029e69c7f61dd53a2b31a3dc427a2b81736cffca185c0854075e07969e36
PROMETHEUS_FLOOR_IMAGE=prom/prometheus:v2.55.1@sha256:2659f4c2ebb718e7695cb9b25ffa7d6be64db013daba13e05c875451cf51b0d3
ALERTMANAGER_FLOOR_IMAGE=prom/alertmanager:v0.28.1@sha256:27c475db5fb156cab31d5c18a4251ac7ed567746a2483ff264516437a39b15ba
# Loki and Alloy (Docker Hub, 2026-12-16): the lab runs them, lab-check loads their files in them.
LAB_LOKI_IMAGE=grafana/loki:3.7.11@sha256:4c86f2ad5003304c8da84d29da2279b04eb999d716f8089c88e4fa4a44b0781e
LAB_ALLOY_IMAGE=grafana/alloy:v1.23.0@sha256:b209f37fad4426ba7ce4bc9911a5b4db3d369502543558845c7d3699fd48fb74
# Grafana (Docker Hub, 2026-12-16): the demo runs it.
LAB_GRAFANA_IMAGE=grafana/grafana:13.4.0@sha256:0dcf4655bb133fe9f477dadc16c89b28d3da234b4598221ea693c391ac0d68b2
# What the demo publishes, on 127.0.0.1. Set here, for every command that reads compose.demo.yml
# (up, down, clean, scenario, reset and logs), and kept when the environment has them.
LAB_HTTP_PORT=${LAB_HTTP_PORT:-18080}
LAB_GRAFANA_PORT=${LAB_GRAFANA_PORT:-18300}
LAB_PROMETHEUS_PORT=${LAB_PROMETHEUS_PORT:-19090}
LAB_ALERTMANAGER_PORT=${LAB_ALERTMANAGER_PORT:-19093}
export LAB_WORKTREE LAB_UID LAB_GID LAB_SITE_IMAGE LAB_BBUI_IMAGE LAB_PROMETHEUS_IMAGE \
  LAB_ALERTMANAGER_IMAGE LAB_LOKI_IMAGE LAB_ALLOY_IMAGE LAB_GRAFANA_IMAGE LAB_HTTP_PORT \
  LAB_GRAFANA_PORT LAB_PROMETHEUS_PORT LAB_ALERTMANAGER_PORT

# The render (make lab-render): its compose file adds the site's host names. Up, run, exec and kill
# read it; down does not, so that make lab-down and lab-clean work with no render.
render_file=lab/.render/compose.yml
# The health wait, in the site's container: the site's own check, which the lab's health answers.
wait_healthy=(exec -T site node /app/dist-lab/main.js wait-healthy 60)

# The compose client still running, if a signal cut its wait short.
child=
# Runs a command in the background and waits for it: bash runs a trap only once the command in the
# foreground has ended, while a wait ends as soon as a signal comes.
spawn() {
  "$@" &
  child=$!
  local status=0
  wait "$child" || status=$?
  child=
  return "$status"
}

# The compose client of the demo. Its project name is the same for every worktree, which is why up
# checks whose lab runs.
demo=(docker compose -p bbui-lab -f lab/compose.yml -f "$render_file" -f lab/compose.demo.yml)
demo_down=(docker compose -p bbui-lab -f lab/compose.yml -f lab/compose.demo.yml)

# lab_test <quick|slow>: the runner's own command (the quick config), the browser tests and the outage
# of Prometheus, or else the slow config, the outage of Loki and one of Prometheus under a claim.
lab_test() {
  local suite=$1 runner=()
  [ "$suite" = quick ] || runner=(pnpm vitest run --config lab/tests/vitest.slow.config.ts)
  project="bbui-lab-test-$worktree_hash"
  compose=(docker compose -p "$project" -f lab/compose.yml -f "$render_file" -f lab/compose.test.yml)
  compose_down=(docker compose -p "$project" -f lab/compose.yml -f lab/compose.test.yml)
  trap test_down EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  spawn "${compose[@]}" up -d --wait --wait-timeout 60 || exit
  spawn "${compose[@]}" "${wait_healthy[@]}" || exit
  local status=0 browser_status=0 outage_status=0
  spawn "${compose[@]}" run --rm runner "${runner[@]}" || status=$?
  # After a failure too: one run of the lab tells all that is broken. The first status stays.
  if [ "$suite" = quick ]; then
    spawn "${compose[@]}" run --rm browser || browser_status=$?
    [ "$status" -ne 0 ] || status=$browser_status
    lab_outage prometheus outage || outage_status=$?
  else
    lab_outage loki outage-loki || outage_status=$?
    [ "$status" -ne 0 ] || status=$outage_status
    lab_outage prometheus outage-claims || outage_status=$?
  fi
  [ "$status" -ne 0 ] || status=$outage_status
  exit "$status"
}

# An outage test (the outage*.spec.ts of lab/tests/browser/), alone and last: the
# tools keep their data in memory here, so a restart loses all of it. The browser cannot reach docker:
# the test and this script speak through files, which make test-make puts elsewhere than a real run's.
outage_dir=${LAB_OUTAGE_DIR:-test-results/lab-outage}
# How long the test has to be ready, in seconds: its container starts, and the page shows data.
# The test's own limits before that add up to 45 s: on a slow machine it fails first, with its trace.
outage_wait=${LAB_OUTAGE_WAIT:-120}

# lab_outage <service> <project>: runs that Playwright project, during which the service is stopped
# and started.
lab_outage() {
  local service=$1 project_name=$2
  mkdir -p "$outage_dir" && rm -f "$outage_dir"/{ready,stopped,seen} ||
    give_up "could not empty $outage_dir"
  # Not spawn, which waits. `child` is the browser until it has ended, so that a signal during the
  # waits below tears the lab down as during any other command. Nothing else goes through spawn
  # meanwhile: it would write over it.
  "${compose[@]}" run --rm browser node_modules/.bin/playwright test \
    --config lab/tests/playwright.config.ts --project "$project_name" &
  child=$!
  # The test has limits of its own once it is ready: `seen` needs none here.
  if outage_marker ready "$((SECONDS + outage_wait))"; then
    tool stop "$service"
    : > "$outage_dir/stopped"
    if outage_marker seen; then tool start "$service"; fi
  fi
  local outage_status=0
  wait "$child" || outage_status=$?
  child=
  return "$outage_status"
}

# give_up <message>: ends the script during the outage test, with the status of the run before it
# that failed (lab_test's `status`), or 1.
give_up() {
  echo "lab-test: $1" >&2
  [ "$status" -ne 0 ] || exit 1
  exit "$status"
}

# outage_marker <name> [deadline]: waits for the file the test writes. Returns 1 when the test ends
# without it, and ends the script when it runs on past the deadline (in bash's SECONDS).
outage_marker() {
  until [ -e "$outage_dir/$1" ]; do
    if ! kill -0 "$child" 2> /dev/null; then
      # It may have written the file since, and then ended.
      [ -e "$outage_dir/$1" ]
      return
    fi
    if [ -n "${2:-}" ] && [ "$SECONDS" -ge "$2" ]; then
      give_up "the outage test was not $1 after $outage_wait s"
    fi
    sleep 0.2
  done
}

# tool stop|start <service>. A signal that comes meanwhile is handled once it has returned.
tool() {
  "${compose[@]}" "$1" "$2" || give_up "could not $1 $2"
}

# On every exit of lab_test: the project down, the exit status kept. With the runner's profile, so
# that a runner a signal left behind goes too.
test_down() {
  local status=$?
  local down=("${compose_down[@]}" --profile runner down --volumes --remove-orphans)
  if [ -n "$child" ]; then
    # A signal cut a client short. This down ends a run: it removes the runner's container. An up
    # that had not created the network and containers yet finds nothing removed, goes on and starts
    # the lab: the down below, once the client has ended, removes it. The client's status does not
    # matter, the signal's is the script's.
    "${down[@]}" || true
    wait "$child" 2> /dev/null || true
  fi
  if ! "${down[@]}"; then
    echo "lab-test: could not tear down $project (docker ps -a --filter label=com.docker.compose.project=$project)" >&2
    [ "$status" -ne 0 ] || status=1
  fi
  exit "$status"
}

lab_up() {
  local var
  for var in LAB_HTTP_PORT LAB_GRAFANA_PORT LAB_PROMETHEUS_PORT LAB_ALERTMANAGER_PORT; do
    if [ "${!var}" = 8080 ]; then
      echo "lab-up: port 8080 is the demo's, set $var to another one" >&2
      exit 1
    fi
  done
  # A second worktree's up would replace the running demo with its own files: refuse it, and name
  # the worktree whose lab runs.
  local other
  other=$(docker ps --filter label=com.docker.compose.project=bbui-lab \
    --format '{{.Label "org.bluebanquise-ui.lab.worktree"}}' | grep -vxF -e "$LAB_WORKTREE" -e '' | sort -u | head -n 1 || true)
  if [ -n "$other" ]; then
    echo "lab-up: the lab of $other is running: run make lab-down there first" >&2
    exit 1
  fi
  "${demo[@]}" up -d --wait --wait-timeout 60
  # A render written again since the last up is not seen by the running tools until they reload it.
  # Alloy reads config.alloy again on SIGHUP once its first load is done, which its healthcheck,
  # and so the wait above, covers.
  "${demo[@]}" kill -s SIGHUP prometheus alertmanager alloy
  # BBUI reads its template once, at its start, and compose does not recreate a container for a
  # mounted file that changed. The health wait covers its new start.
  "${demo[@]}" restart bbui
  "${demo[@]}" "${wait_healthy[@]}"
  echo "BBUI: http://127.0.0.1:$LAB_HTTP_PORT/webui/bbui/"
  echo "Control page: http://127.0.0.1:$LAB_HTTP_PORT/lab/"
  echo "Supervision API: http://127.0.0.1:$LAB_HTTP_PORT/webui/supervision/"
  echo "Operation API: http://127.0.0.1:$LAB_HTTP_PORT/webui/operation/"
  echo "Slurm API: http://127.0.0.1:$LAB_HTTP_PORT/webui/slurm/"
  echo "Federator API: http://127.0.0.1:$LAB_HTTP_PORT/webui/cluster/"
  echo "Grafana: http://127.0.0.1:$LAB_GRAFANA_PORT/"
  echo "Prometheus: http://127.0.0.1:$LAB_PROMETHEUS_PORT/"
  echo "Alertmanager: http://127.0.0.1:$LAB_ALERTMANAGER_PORT/"
  echo "http://127.0.0.1:$LAB_HTTP_PORT/lab/api/health"
  echo "Logins: lab/users/users.yml"
}

# lab_runs <command>: exits 1, with a message, unless this worktree's lab is the one that runs. The
# lab runs another worktree's build otherwise, whose commands may differ.
lab_runs() {
  local running
  running=$(docker ps --filter label=com.docker.compose.project=bbui-lab \
    --filter label=com.docker.compose.service=site \
    --format '{{.Label "org.bluebanquise-ui.lab.worktree"}}' || true)
  if printf '%s\n' "$running" | grep -qxF -- "$LAB_WORKTREE"; then
    return 0
  fi
  local other
  other=$(printf '%s\n' "$running" | grep -vxF -e '' | head -n 1 || true)
  if [ -z "$other" ]; then
    echo "lab-$1: no lab is running: make lab-up first" >&2
  else
    echo "lab-$1: the lab of $other is running: run it from there" >&2
  fi
  exit 1
}

# <image> -> its tag, without the digest.
version() {
  local tag=${1#*:}
  echo "${tag%%@*}"
}

# promtool and amtool on the render, with each image: the one the lab runs, then the floor. The
# variant of the lab tests has the same rules, which its configuration loads. Then alloy validate on
# the render's config.alloy and loki -verify-config on lab/config/loki.yml, with the images the lab
# runs.
lab_check() {
  local render=${LAB_RENDER:-lab/.render}
  if [ ! -f "$render/prometheus/prometheus.yml" ]; then
    echo "lab-check: run make lab-render first" >&2
    exit 1
  fi
  render=$(cd "$render" && pwd -P)
  local failed=0 rules=() file image
  while IFS= read -r file; do
    rules+=("/etc/prometheus/${file#"$render"/prometheus/}")
  done < <(find "$render/prometheus/rules" -name '*.yml' | LC_ALL=C sort)

  for image in "$LAB_PROMETHEUS_IMAGE" "$PROMETHEUS_FLOOR_IMAGE"; do
    echo "lab-check: promtool $(version "$image") check config"
    docker run --rm -v "$render/prometheus:/etc/prometheus:ro" --entrypoint promtool "$image" \
      check config /etc/prometheus/prometheus.yml || failed=1
  done
  for image in "$LAB_PROMETHEUS_IMAGE" "$PROMETHEUS_FLOOR_IMAGE"; do
    echo "lab-check: promtool $(version "$image") check config, for the lab tests"
    docker run --rm -v "$render/prometheus-tests:/etc/prometheus:ro" --entrypoint promtool "$image" \
      check config /etc/prometheus/prometheus.yml || failed=1
  done
  for image in "$LAB_PROMETHEUS_IMAGE" "$PROMETHEUS_FLOOR_IMAGE"; do
    echo "lab-check: promtool $(version "$image") check rules"
    docker run --rm -v "$render/prometheus:/etc/prometheus:ro" --entrypoint promtool "$image" \
      check rules "${rules[@]}" || failed=1
  done
  for image in "$LAB_PROMETHEUS_IMAGE" "$PROMETHEUS_FLOOR_IMAGE"; do
    echo "lab-check: promtool $(version "$image") test rules, the questions of a trial"
    docker run --rm -v "$LAB_WORKTREE/lab/tests/trial.promtool.yml:/trial.promtool.yml:ro" \
      --entrypoint promtool "$image" test rules /trial.promtool.yml || failed=1
  done
  for image in "$LAB_ALERTMANAGER_IMAGE" "$ALERTMANAGER_FLOOR_IMAGE"; do
    echo "lab-check: amtool $(version "$image") check-config"
    docker run --rm -v "$render/alertmanager:/etc/alertmanager:ro" --entrypoint amtool "$image" \
      check-config /etc/alertmanager/alertmanager.yml || failed=1
  done
  echo "lab-check: alloy $(version "$LAB_ALLOY_IMAGE") validate"
  docker run --rm -v "$render/alloy:/etc/alloy:ro" "$LAB_ALLOY_IMAGE" \
    validate /etc/alloy/config.alloy || failed=1
  echo "lab-check: loki $(version "$LAB_LOKI_IMAGE") verify-config"
  docker run --rm -v "$LAB_WORKTREE/lab/config/loki.yml:/etc/loki/config.yml:ro" "$LAB_LOKI_IMAGE" \
    -config.file=/etc/loki/config.yml -verify-config || failed=1
  exit "$failed"
}

case "${1:-}" in
  image)
    docker build -t "$LAB_SITE_IMAGE" -f lab/site/Dockerfile .
    docker build -t "$LAB_BBUI_IMAGE" .
    ;;
  test) lab_test quick ;;
  test-slow) lab_test slow ;;
  up) lab_up ;;
  check) lab_check ;;
  scenario)
    if [ -z "${2:-}" ]; then
      echo "lab-scenario: name the scenario: make lab-scenario S=gpu (or rack, plan), AUTO=1 for autoplay" >&2
      exit 2
    fi
    lab_runs scenario
    exec "${demo_down[@]}" exec -T site node /app/dist-lab/main.js scenario "${@:2}"
    ;;
  reset)
    lab_runs reset
    exec "${demo_down[@]}" exec -T site node /app/dist-lab/main.js reset
    ;;
  logs)
    lab_runs logs
    exec "${demo_down[@]}" logs --follow --tail 100 site
    ;;
  # The data of Prometheus, Alertmanager, Loki, Grafana and BBUI lives in the named volumes of
  # compose.demo.yml: down keeps them, clean drops them.
  down) "${demo_down[@]}" down ;;
  clean) "${demo_down[@]}" down --volumes --remove-orphans ;;
  # docker removes the one that exists and exits 1 when the other does not.
  clean-image) docker image rm "$LAB_SITE_IMAGE" "$LAB_BBUI_IMAGE" ;;
  *)
    echo "usage: lab/lab.sh image | test | test-slow | up | check | scenario <id> [auto] | reset | logs | down | clean | clean-image" >&2
    exit 2
    ;;
esac
