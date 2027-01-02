# bluebanquise-ui — Makefile (docker-driven, host-clean).
#
# Every target runs in a container as the host UID/GID, so bind-mounted files
# keep the right owner. The host needs docker, make and git, and flock (util-linux) for make check,
# the image builds and the e2e and lab targets.

.DEFAULT_GOAL := help

DEV_IMAGE := bluebanquise-ui-dev:latest
# The tag of make image and make run, and of a release. make run IMAGE=bluebanquise-ui:demo builds and runs another.
IMAGE ?= bluebanquise-ui:latest
# make test-e2e-image builds and tests a tag of its own per worktree (the 8 hex of its path, as
# lab/lab.sh tags the lab's site), so that it never tests, or replaces, another worktree's build or latest.
E2E_IMAGE ?= bluebanquise-ui:e2e-$(shell printf '%s' '$(CURDIR)' | git hash-object --stdin | cut -c1-8)
# make docs and make docs-serve build the site of wiki/ with this image, not with the dev image.
# Look at overrides/ again when it changes: it replaces files of this image's theme.
DOCS_IMAGE := zensical/zensical:0.1.8@sha256:9145cea561ea585f78ef82f6f183e52bab51a5f87517f37d1cea19fc116b1858
WORKSPACE := /workspace
HOST_UID := $(shell id -u)
HOST_GID := $(shell id -g)
# .git is mounted read-only on top of the workspace: code running in the
# container (install scripts, dev dependencies) could otherwise write
# .git/hooks or .git/config, which git runs on the host.
DOCKER_RUN := docker run --rm -v $(PWD):$(WORKSPACE) -v $(PWD)/.git:$(WORKSPACE)/.git:ro -w $(WORKSPACE) -u $(HOST_UID):$(HOST_GID) -e HOME=/home/node

# Passed to docker compose so the service user matches the host.
export UID := $(HOST_UID)
export GID := $(HOST_GID)

# The machine lock (tests/e2e-lock.sh). make check, every image build and the e2e and lab test runs
# take it themselves, so that two of them never run at once; a server they start (make run, lab-up)
# runs without it. Never wrap one of these targets in flock on this file: the run would wait on
# itself, and tests/e2e-lock.sh stops it. Other heavy work on the machine takes the same file, as
# flock /tmp/bbui-e2e.lock <command>. A session that cannot write /tmp passes its own: make check E2E_LOCK=...
export E2E_LOCK ?= /tmp/bbui-e2e.lock

# Stops the target when the variable $1 is set to anything but one word of $2.
one-of = $(if $(filter-out $2,$($1))$(word 2,$($1)),$(error $1 must be one of: $2))
# E2E_WORKERS=4: how many browsers the Playwright runs of the pages start at once, for a machine short
# of memory. tests/workers.ts reads it in their container; it is checked before the wait for the lock.
check-workers = $(call one-of,E2E_WORKERS,1 2 3 4 5 6 7 8)

.PHONY: help build-image install dev lint dead-code format format-check typecheck test test-make test-docs test-e2e test-pg build test-build check image run test-e2e-image test-image clean-e2e-image test-screens measure-speed lab-image lab-render lab-check lab-test lab-test-slow lab-up lab-scenario lab-reset lab-logs lab-down lab-clean clean-lab-image lab-packs lab-packs-up lab-packs-down clean-lab-packs docs-pictures docs docs-demo docs-serve deps check-steps

help: ## Show this help
	@awk 'BEGIN {FS = ":.*##"} /^[a-zA-Z0-9_-]+:.*##/ { printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

build-image: ## Build the bluebanquise-ui-dev image (UID/GID matched to host)
	tests/e2e-lock.sh docker build --build-arg USER_UID=$(HOST_UID) --build-arg USER_GID=$(HOST_GID) -t $(DEV_IMAGE) -f docker/Dockerfile.dev .

# Exactly what pnpm-lock.yaml records: a frozen install never rewrites the lockfile. make check runs
# the same command when node_modules is behind (deps).
PNPM_INSTALL := $(DOCKER_RUN) $(DEV_IMAGE) pnpm install --frozen-lockfile

install: ## pnpm install --frozen-lockfile (in container)
	$(PNPM_INSTALL)

dev: ## Vite dev server on http://localhost:5173
	docker compose up dev

lint: ## ESLint
	$(DOCKER_RUN) $(DEV_IMAGE) pnpm lint

# knip, twice (knip.jsonc says why). A program that a script starts has its line there.
dead-code: ## knip: the files, exports and dependencies that nothing uses
	$(DOCKER_RUN) $(DEV_IMAGE) pnpm dead-code

format: ## Prettier --write
	$(DOCKER_RUN) $(DEV_IMAGE) pnpm format

format-check: ## Prettier --check: fails on a file make format would change
	$(DOCKER_RUN) $(DEV_IMAGE) pnpm exec prettier --check .

typecheck: ## tsc --noEmit
	$(DOCKER_RUN) $(DEV_IMAGE) pnpm typecheck

# SHARD=2/3 runs the second third of the files, as the jobs of the CI do (.github/workflows/ci.yml).
test: ## Vitest (SHARD=<n>/<count> runs one part of the test files)
	$(DOCKER_RUN) $(DEV_IMAGE) pnpm test$(if $(SHARD), --shard=$(SHARD))

test-make: ## Check that make run passes only the BBUI_* variables that are set, that the e2e lock makes runs take turns, that make lab-test and make lab-packs tear their containers down, that a stopped e2e run leaves no container and no network behind, that make docs-pictures replaces the wiki's pictures by a whole set or not at all, that make docs-demo leaves only a demo it has tried, that make measure-speed takes the lock part by part and leaves nothing behind, that each worktree's e2e image has its own tag, that the compose services never run as root, that the CI runs every step of make check, that each part of make test-e2e-image runs what it says, that E2E_WORKERS reaches the Playwright runs, and that make help lists every documented target (no docker)
	tests/make/run-env.sh
	tests/make/e2e-lock.sh
	tests/make/lab.sh
	tests/make/lab-packs.sh
	tests/make/e2e-teardown.sh
	tests/make/docs-pictures.sh
	tests/make/docs-demo.sh
	tests/make/speed.sh
	tests/make/image-tags.sh
	tests/make/compose-user.sh
	tests/make/ci-steps.sh
	tests/make/e2e-image-parts.sh
	tests/make/e2e-workers.sh
	tests/make/help-targets.sh

# The host has no Node: the check runs in the dev image, which cannot run git in a worktree, so the
# host lists the files, those not yet added included. sh takes a pipe's status from its right side:
# git ls-files runs once alone first, so that its failure fails the target. The cases run first.
test-docs: ## Check the links to the wiki's pages, the table of variables, the nav, the JSON examples, and the files and make targets named (dev image)
	$(DOCKER_RUN) --network none $(DEV_IMAGE) node --test tests/docs/docs.test.mjs
	git ls-files -z --cached --others --exclude-standard > /dev/null
	git ls-files -z --cached --others --exclude-standard | $(DOCKER_RUN) -i --network none $(DEV_IMAGE) node tests/docs/docs.mjs

test-e2e: ## Playwright e2e against the dev server (compose network, no host port needed; E2E_WORKERS=<1 to 8> sets how many browsers run at once, here and in test-e2e-image, test-screens and docs-pictures)
	$(check-workers)tests/e2e-lock.sh tests/e2e-dev.sh

test-pg: ## The database tests against PostgreSQL 15 and 18 (private docker network, no host port, under the machine lock)
	tests/e2e-lock.sh tests/pg.sh

build: ## Production build into dist/
	$(DOCKER_RUN) $(DEV_IMAGE) pnpm build

test-build: ## Check dist/: no JavaScript chunk passes 500 kB, the full icon set loads on demand, a live site never loads the simulator, no page says "Not connected yet", the licenses of what is bundled are there (run after make build)
	tests/build/chunk-size.sh
	tests/build/icon-chunk.sh
	tests/build/live-chunk.sh
	tests/build/licenses.sh

# A merge that changes pnpm-lock.yaml leaves node_modules behind it, and make check would fail on
# "Cannot find module". pnpm keeps the lockfile it installed in node_modules/.pnpm/lock.yaml: when the
# two differ, or there is no node_modules, deps runs make install's command first.
deps:
	@cmp -s pnpm-lock.yaml node_modules/.pnpm/lock.yaml || { echo "deps: node_modules does not match pnpm-lock.yaml, running make install"; $(PNPM_INSTALL); }

# check's steps, in this order, under the lock make check holds: none of them takes it again.
check-steps: deps lint dead-code format-check typecheck test test-make test-docs build test-build

# -j1: the steps run one after the other even under make -j, deps before anything reads node_modules
# and test-build after build. The line starts make again, so make -n check runs it too: a dry run
# also waits for the lock. SHARD is emptied: a check runs every test, whatever the caller has set. So
# is E2E_WORKERS, which a check does not use: a wrong one would fail test-make.
check: ## Under the machine lock: make install if node_modules is behind pnpm-lock.yaml, then lint + dead-code + format-check + typecheck + test + test-make + test-docs + build + test-build
	tests/e2e-lock.sh $(MAKE) -j1 --no-print-directory check-steps SHARD= E2E_WORKERS=

image: ## Build the runtime image (bluebanquise-ui:latest)
	tests/e2e-lock.sh docker build -t $(IMAGE) .

# A bare `-e VAR` for a VAR the caller has not set removes VAR from the container, image default
# included: only the BBUI_* variables set in the environment or on the make command line are passed.
BBUI_VARS := BBUI_CLUSTER_NAME BBUI_GRAFANA_URL BBUI_EXPLORE_URL BBUI_ALERTMANAGER_URL BBUI_PROMETHEUS_URL BBUI_THANOS_URL BBUI_SLURM_PARTITIONS_LAYOUT BBUI_SLURM_PARTITIONS_CARDS_MAX BBUI_HOST_VERDICT_COLOR BBUI_NODE_MAP_PRESET BBUI_WIKI_URL BBUI_BASE_PATH BBUI_DEMO_LOGIN
BBUI_ENV = $(foreach v,$(BBUI_VARS),$(if $(filter-out undefined,$(origin $(v))),-e $(v)))

run: image ## Run the image read-only on http://localhost:8080 (BBUI_* variables passed through)
	docker run --rm --read-only --tmpfs /tmp -p 127.0.0.1:8080:8080 $(BBUI_ENV) $(IMAGE)

# The build, the image alone and the tests, then the image with a database: the lock taken three times
# in a row, never one inside the other. A part runs its tests alone: the CI checks the image once,
# with make test-image.
test-e2e-image: ## Playwright e2e against this worktree's own image tag, and the checks of make test-image (private docker network, no host port; SHARD=<n>/<count> runs one part of the Playwright tests, without the checks)
	$(check-workers)tests/e2e-lock.sh docker build -t $(E2E_IMAGE) .
	tests/e2e-lock.sh docker/e2e-image.sh $(E2E_IMAGE)$(if $(SHARD), $(SHARD))
	$(if $(SHARD),,tests/e2e-lock.sh docker/db-image.sh $(E2E_IMAGE))

test-image: ## The checks of this worktree's own image tag that need no browser: what it carries, serves and logs, how it stops, then with a database (private docker network, no host port)
	tests/e2e-lock.sh docker build -t $(E2E_IMAGE) .
	tests/e2e-lock.sh docker/e2e-image.sh $(E2E_IMAGE) check
	tests/e2e-lock.sh docker/db-image.sh $(E2E_IMAGE)

clean-e2e-image: ## Remove this worktree's e2e image (no error when it does not exist)
	-docker image rm $(E2E_IMAGE)

# The ref make test-screens compares the working tree with: make test-screens SCREENS_BASE=v0.3.0.
SCREENS_BASE ?= origin/main
# One take of the lock for both builds and both Playwright runs: the script runs with it held and
# takes it nowhere. Its images are tagged after E2E_IMAGE, one pair per worktree, and removed when
# it ends.
test-screens: ## Picture the pages on SCREENS_BASE (origin/main) and on the working tree, fail on any pixel that differs (under the machine lock)
	$(check-workers)tests/e2e-lock.sh tests/screens/screens.sh $(SCREENS_BASE) $(E2E_IMAGE)

# How fast BBUI is, on a site that a process plays: figures to compare two states of the code on one
# machine, never a test. The image first, then the lock taken again for each part, so that the other
# runs of the machine get their turn in between. A part that lasts longer than SPEED_LIMIT is stopped.
# AGAINST=<folder> puts the figures of a kept run beside these: a copy of test-results/speed/, kept
# out of test-results/, which the e2e runs empty.
SPEED_PARTS := load refresh memory server worker
SPEED_SIZES := 488 10000
SPEED_LIMIT := 900
export AGAINST
measure-speed: ## Measure how fast BBUI is, at 488 and at 10,000 hosts (PART=load|refresh|memory|server|worker and SIZE=488|10000 for one of them, AGAINST=<folder of a kept run> to compare; never in make check, under the machine lock part by part)
	$(call one-of,PART,$(SPEED_PARTS))$(call one-of,SIZE,$(SPEED_SIZES))tests/e2e-lock.sh docker build -t $(E2E_IMAGE) .
	set -e; for part in $(or $(PART),$(SPEED_PARTS)); do \
	  tests/e2e-lock.sh timeout --foreground -k 90 $(SPEED_LIMIT) tests/speed/speed.sh $(E2E_IMAGE) $$part $(SIZE) || { \
	    code=$$?; \
	    [ $$code -ne 124 ] || echo "measure-speed: the part $$part was stopped after $(SPEED_LIMIT) s" >&2; \
	    exit $$code; \
	  }; \
	done

# The tags are per worktree, from lab/lab.sh (LAB_SITE_IMAGE=name and LAB_BBUI_IMAGE=name override them).
lab-image: ## Build the lab's two images, the simulated site and BBUI (never published)
	tests/e2e-lock.sh lab/lab.sh image

lab-render: ## Render lab/reference/ and the simulator's inventory into lab/.render/ (dev image)
	$(DOCKER_RUN) $(DEV_IMAGE) sh -c 'pnpm exec vite build --config vite.lab.config.ts --ssr lab/render/main.ts --outDir dist-lab/render && node dist-lab/render/main.js'

lab-check: lab-render lab-image ## Check the rendered configuration: promtool and amtool at the pinned versions and the floors, alloy validate, loki -verify-config
	lab/lab.sh check

# lab/lab.sh holds the logic, so tests/make/lab.sh can check the teardown with a stand-in docker. The
# builds (lab-image), then the tests: the lock taken twice in a row, never one inside the other.
lab-test: lab-image lab-render ## The lab tests: the packs and BBUI through Apache, then BBUI in a browser (no host port, under the machine lock)
	tests/e2e-lock.sh lab/lab.sh test

lab-test-slow: lab-image lab-render ## The slow lab tests: the scenarios that wait for the rules' delays, then an outage of Loki in a browser and one of Prometheus under a claim (no host port, under the machine lock)
	tests/e2e-lock.sh lab/lab.sh test-slow

lab-up: lab-image lab-render ## The lab on 127.0.0.1: BBUI and the packs behind Apache 18080, Grafana 18300, Prometheus 19090, Alertmanager 19093 (LAB_*_PORT move them), one per machine
	lab/lab.sh up

lab-scenario: ## The next step of scenario S (gpu, rack or plan) on the running lab, or AUTO=1 for autoplay
	lab/lab.sh scenario "$(S)" $(if $(filter 1,$(AUTO)),auto)

lab-reset: ## A new world on the running lab; the tools keep their data
	lab/lab.sh reset

lab-logs: ## Follow the site's log: audit lines and errors
	lab/lab.sh logs

lab-down: ## Stop the lab, its data kept
	lab/lab.sh down

lab-clean: ## Stop the lab and drop its data and its render
	lab/lab.sh clean
	rm -rf lab/.render

clean-lab-image: ## Remove this worktree's two lab images (no error when they do not exist)
	-lab/lab.sh clean-image

# Where the real packs come from: PACKS_FROM=bluebanquise or PACKS_FROM=user_interface for one of the two
# repositories, PACKS_DIR for a clone of either, instead of the commits that lab/packs/packs.sh pins.
export PACKS_FROM PACKS_DIR

# The builds, then the comparison: the lock taken twice in a row, never one inside the other.
lab-packs: ## Compare the lab with the real packs of bluebanquise and of user_interface: the same requests to all, each difference fixed or written down (PACKS_FROM=<one of them>; no host port, under the machine lock)
	tests/e2e-lock.sh lab/packs/packs.sh image site
	tests/e2e-lock.sh lab/packs/packs.sh test

lab-packs-up: ## The real packs and three nodes on 127.0.0.1:18180, to call their API by hand (bluebanquise's, or PACKS_FROM=user_interface; PACKS_DIR=<clone> builds from it)
	tests/e2e-lock.sh lab/packs/packs.sh image
	lab/packs/packs.sh up

lab-packs-down: ## Stop the real packs of lab-packs-up
	lab/packs/packs.sh down

clean-lab-packs: ## Remove the images of the real packs and of their nodes (no error when they do not exist)
	-lab/packs/packs.sh clean-image

# The Zensical image has no /home/node: its HOME is /tmp. The build needs no network. Its cache is
# .cache/, where the dev image keeps pnpm: a tmpfs hides that folder, so each build starts from an
# empty cache and needs no --clean, which would empty it. mkdir, or docker makes .cache/ as root.
DOCS_RUN := $(DOCKER_RUN) -e HOME=/tmp --tmpfs $(WORKSPACE)/.cache:uid=$(HOST_UID),gid=$(HOST_GID)

# One take of the lock for the build and the browser, as for test-screens. Its image is tagged after
# E2E_IMAGE and removed when it ends.
docs-pictures: ## Take the pictures of the wiki from the demo, light and dark, into wiki/images/ (under the machine lock)
	$(check-workers)tests/e2e-lock.sh tests/pictures/pictures.sh $(E2E_IMAGE)

docs: ## Build the site of wiki/ into dist-wiki/, fails on a broken link or a missing picture (make docs-pictures takes them)
	@tests/pictures/missing.sh
	@mkdir -p .cache
	$(DOCS_RUN) --network none $(DOCS_IMAGE) build --strict
	@tests/docs/site.sh

# One take of the lock for the build and the browser, as for docs-pictures, which built the same image
# just before in the CI. make docs empties dist-wiki/, the demo included: this runs after it.
docs-demo: ## Add the demo to the site of make docs, in dist-wiki/demo/, and try it in a browser, served as on GitHub Pages (under the machine lock)
	tests/e2e-lock.sh tests/pages/demo.sh $(E2E_IMAGE)

docs-serve: ## Preview the site of wiki/ on http://127.0.0.1:8000, rebuilt on each change
	@mkdir -p .cache
	$(DOCS_RUN) -p 127.0.0.1:8000:8000 $(DOCS_IMAGE) serve --dev-addr 0.0.0.0:8000
