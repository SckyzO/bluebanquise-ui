#!/usr/bin/env bash
# Puts the demo beside the wiki, in dist-wiki/demo/, as GitHub Pages serves them: the app of the
# runtime image of the working tree, with the page and the config.json that its server gives under
# that path, then opens it in a browser. `make docs-demo` runs it after make docs, under the machine
# lock, held once: nothing in here takes the lock again. Everything it starts is removed on exit,
# success or not, and so is the demo when a test fails: it is never published untried.
# Usage: tests/pages/demo.sh <tag prefix>
set -euo pipefail

prefix="${1:?usage: demo.sh <tag prefix>}"
cd "$(dirname "$0")/../.."
. tests/teardown.sh
. tests/runtime.sh
base=/bluebanquise-ui/demo/
demo=dist-wiki/demo

if [ ! -f dist-wiki/404.html ]; then
  echo "demo: no site in dist-wiki/: run make docs first" >&2
  exit 1
fi

image="$prefix-pages"
run_id="bbui-pages-$$"
network="$run_id"
tried=

remove() {
  docker rm -f "$run_id-playwright" "$run_id-demo" > /dev/null 2>&1 || true
}
cleanup() {
  end_child remove
  remove
  docker network rm "$network" > /dev/null 2>&1 || true
  docker image rm "$image" > /dev/null 2>&1 || true
  [ -n "$tried" ] || rm -rf "$demo"
}
trap cleanup EXIT

spawn docker build -t "$image" .
docker network create --internal --label "$E2E_LABEL" "$network" > /dev/null
start "$run_id-demo" "$image" -e BBUI_BASE_PATH="$base" -e BBUI_DEMO_LOGIN=yes

rm -rf "$demo"
mkdir "$demo"
docker cp -q "$run_id-demo:/app/dist/." "$demo"
docker exec -i "$run_id-demo" node --input-type=module - "$base" < tests/pages/page.mjs > "$demo/index.html"
docker exec "$run_id-demo" node -e "fetch('http://127.0.0.1:8080${base}config.json').then((r) => (r.ok ? r.text() : Promise.reject(new Error('config.json: ' + r.status)))).then(console.log)" > "$demo/config.json"
cp tests/pages/address.js "$demo/"

browse "$run_id-demo" -- --config tests/pages/playwright.config.ts
tried=1
echo "demo: dist-wiki/demo/ is ready"
