#!/usr/bin/env bash
# Takes the pictures of the wiki: builds the runtime image of the working tree and pictures the views
# of tests/pictures/pictures.spec.ts on its demo. The new set takes the place of wiki/images/shots/
# and wiki/images/readme/ only once every view is taken, so neither holds half a set, nor a view that
# is no longer in the list. `make docs-pictures` runs it under the machine lock, held once: nothing
# in here takes the lock again. Everything it starts is removed on exit, success or not.
# Usage: tests/pictures/pictures.sh <tag prefix>
set -euo pipefail

prefix="${1:?usage: pictures.sh <tag prefix>}"
cd "$(dirname "$0")/../.."
. tests/teardown.sh
. tests/runtime.sh
# What a failed run took stays there, with Playwright's report of the failure.
results_folder PICTURES_RESULTS test-results/pictures
folders=(shots readme)

image="$prefix-pictures"
run_id="bbui-pictures-$$"
network="$run_id"

remove() {
  docker rm -f "$run_id-playwright" "$run_id-demo" > /dev/null 2>&1 || true
}
cleanup() {
  end_child remove
  remove
  docker network rm "$network" > /dev/null 2>&1 || true
  docker image rm "$image" > /dev/null 2>&1 || true
}
trap cleanup EXIT

spawn docker build -t "$image" .
docker network create --label "$E2E_LABEL" "$network" > /dev/null
start "$run_id-demo" "$image"

rm -rf "$results"
if ! browse "$run_id-demo" -e PICTURES_RESULTS="$results" -- --config tests/pictures/playwright.config.ts; then
  echo "pictures: a view could not be taken (see above, and $results/run): the last ones are left as they were" >&2
  exit 1
fi
for folder in "${folders[@]}"; do
  if [ ! -d "$results/images/$folder" ]; then
    echo "pictures: no picture for wiki/images/$folder/: the last ones are left as they were" >&2
    exit 1
  fi
done
mkdir -p wiki/images
# Both go before the first new one comes: a run killed here leaves pictures missing, which make docs
# tells, not an old set beside a new one.
rm -rf "${folders[@]/#/wiki/images/}"
mv "${folders[@]/#/$results/images/}" wiki/images/
echo "pictures: wiki/images/shots/ and wiki/images/readme/ are up to date"
