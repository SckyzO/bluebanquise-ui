# bluebanquise-ui: working notes

One pane over a BlueBanquise cluster: the packs (Supervision, Operation, Slurm) next to Alertmanager, Prometheus and Loki, with the actions that go with them. Proof of concept on a simulated 488-host cluster, in the browser, no backend. Built on the Cosmos design system (`@sckyzo/cosmos-*` 0.17.0). The README is the user-facing summary; read it first.

## Commands

Everything runs in containers. The host needs `docker`, `make`, `git` and `flock` (util-linux), nothing else. `flock` makes the heavy runs of one machine take turns under one lock (`E2E_LOCK`, `/tmp/bbui-e2e.lock` by default): `make check`, every image build (`make build-image`, `make image`, `make lab-image`, and the builds that `make run`, `make test-e2e-image` and the lab targets start with) and the e2e, screens and lab test runs take it themselves; the servers of `make run`, `make lab-up` and `make dev` run without it. Run these targets bare, never inside another `flock` on that same file: the run would wait on itself, so `tests/e2e-lock.sh` stops it with a message. Other heavy work on the machine (another repository's checks, an image built outside make) takes the same file: `flock "$E2E_LOCK" <command>`, by default `flock /tmp/bbui-e2e.lock <command>`.

- First time: `make build-image install`.
- Before every commit: `make check` (`make install` first when `node_modules` is behind `pnpm-lock.yaml`, then lint, Prettier check, typecheck, Vitest, `test-make`, build, `test-build`). `make install` is a frozen install: it never rewrites `pnpm-lock.yaml`. A dependency changes through `./devctl run pnpm up <package>@<version>` (or `pnpm add`), which updates `package.json` and the lockfile together; commit both. `make format` fixes what the Prettier check finds.
- One test file: `./devctl run pnpm vitest run src/sim/scenarios.test.ts`.
- End to end: `make test-e2e` (dev server) and `make test-e2e-image` (runtime image, built under a per-worktree tag `bluebanquise-ui:e2e-<hash>`, not `latest`; `make clean-e2e-image` removes it). Nothing changes on screen: `make test-screens` (`SCREENS_BASE=<ref>`, `origin/main` by default) pictures the pages of `tests/screens/screens.spec.ts` on the base and on the working tree, and fails on any pixel that differs.
- Lab: `make lab-render` (writes `lab/.render/` from `lab/reference/`), `make lab-check` (promtool and amtool on the render, the pinned versions and the floors, then alloy validate and loki -verify-config), `make lab-test` (the simulated site behind Apache with Prometheus, Alertmanager, Loki and Alloy, its own compose project, nothing published), `make lab-test-slow` (the scenarios that wait for the rules' delays), `make lab-up` (the control page on http://127.0.0.1:18080/lab/, the packs, Grafana on 18300, Prometheus on 19090 and Alertmanager on 19093, all on 127.0.0.1), `make lab-scenario S=gpu|rack|plan` (the next step, `AUTO=1` for autoplay), `make lab-reset`, `make lab-logs`, `make lab-down` (data kept), `make lab-clean`.
- Demo: `make run`, then http://localhost:8080/?director=1.

## Layout

- `src/sim/`: the simulator. `world.ts` (world, scheduler, `createWorld`), one file per pack (`supervision.ts`, `operation.ts`, `slurm.ts`), `alerts.ts`, `metrics.ts`, `logs.ts`, `jobs.ts`, `scenarios.ts` and `director.ts`. `drive.ts` is the clock's catch-up, shared by the browser and the lab's site. `store.ts` is the store's operations on the world, for one user (`simStore`). `serialize/` writes the world in the real wire formats. `index.ts` is `createSimulatorSource`, the `DataSource` of the POC.
- `server/`: the Node server of the runtime image. Settings, `config.json`, the site and handler, metrics, and the `bbui` command (`bbui.ts`, bundled to `dist-server/bbui.js`). `server/auth/` is the packs' Basic-login code (users files, Werkzeug hashes, levels, the 401, 403 and 415 answers, the `AUDIT` line format), shared by the lab's site and, from S3, BBUI's server.
- `lab/`: the lab, a simulated BlueBanquise site for phase 2 (spec `docs/superpowers/specs/2026-12-16-lab-design.md`). `site/` is the Node process that plays the packs, slurmrestd and the exporters on the simulator and serves the control API and the health check, `site/control/` the control page (plain JavaScript modules, no build step), `compose*.yml`, `config/apache/`, `config/loki.yml` and `config/grafana/` (Grafana's data sources) the stack, `render/` the code behind `make lab-render`, `reference/` the site's reference configuration, `config/rules/prod/` the copied production rules (`SOURCE.md` says where from), `users/` its accounts, `tests/` the lab tests, `lab.sh` what the `lab-*` targets run.
- `src/store/`: the store's rules, plain TypeScript that the simulator calls now and the server from S3: `checks.ts`, `claims.ts`, `plans.ts`, `board.ts`, `roles.ts` and `entries.ts`. `operations.ts` types the store's operations and `contract.ts` drives them, run on the simulated store by `src/sim/store.test.ts`.
- `src/data/`: `wire.ts` (real API formats), `normalize/` (wire to model, the future phase-2 adapters), `model.ts`, `rules.ts` (BlueBanquise rules), `source.ts` (`DataSource`, `useSnapshot`, `useHostDetail`).
- `src/app/` (shell, routes, roles, palette, notifications, Director UI), `src/pages/`, `src/components/`.
- `tests/e2e/` (Playwright), `tests/make/` (shell check of `make run`), `tests/build/` (chunk size check of `dist/`), `tests/screens/` (`make test-screens`: the pages it pictures, its Playwright config and its script), `tests/workers.ts` (how many browsers Playwright starts), `tests/teardown.sh` (sourced by the scripts that start the e2e containers, so that a stopped run removes them), `docker/` (runtime image), `.github/workflows/` (`ci.yml`, `release.yml`).

## Rules that must keep holding

- The simulator is deterministic. In `src/sim/`, outside `index.ts`, which holds the real clock, and in `src/store/`, outside the tests of both, nothing reads the real clock (`Date.now`, `performance.now`, `process.hrtime`, `process.uptime`, `Date()`, `new Date()` with no argument), starts a real timer (`setTimeout`, `setInterval`, `setImmediate`, `queueMicrotask`, `process.nextTick`, `requestAnimationFrame`, `requestIdleCallback`) or draws real randomness (`Math.random`, `crypto.getRandomValues`, `crypto.randomUUID`), named bare or through `globalThis`, `window`, `self` or `global`, and nothing imports a Node built-in module, with or without the `node:` prefix, or loads one with `process.getBuiltinModule`, since both also run in the browser; `make lint` refuses them there (`eslint.config.js`). Times come from `w.now`, and in `src/store/` from the `now` its caller passes; `src/store/` draws no randomness. Randomness comes from `mulberry32`, seeded `20261211` by `createWorld`. `src/store/` imports from `src/data/` and itself only (`contract.ts`, the contract suite, also from vitest), never from `src/sim/`, the UI or React, since the server imports it as it is; `make lint` refuses the rest.
- The store's rules are written once, in `src/store/`: the simulator calls them, and every store implementation passes `contract.ts`.
- Data goes wire format, then `normalize/`, then the model, even from the simulator, so phase 2 changes the transport and not the screens. The UI never reads simulator internals. The Director is the one simulator-only API, through its own context, not through `DataSource`.
- The BlueBanquise rules listed in the README ("The BlueBanquise rules the UI keeps") are covered by unit tests. Change them only against the pack READMEs.
- No dead code: no `HttpSource` and no proxy until phase 2 uses them.

## Tests

- A bug fix comes with a test that fails before it and passes after.
- Vitest's default timeout is 5 s. A test that runs the whole cluster for minutes of simulated time gets an explicit timeout as its third argument (`RACK_PLAY_TIMEOUT` in `src/sim/scenarios.test.ts`, `SOURCE_CHURN_TIMEOUT` in `src/sim/caps.test.ts`).
- GitHub runners are about 2.2 times slower per core on the simulator tests. To reproduce a CI timeout locally, cap the CPU: `docker run --cpus=0.45 …` on the dev image with `pnpm vitest run <file>`. `--cpus=2` does not reproduce it.
- End-to-end tests wait on conditions in the page, never on fixed sleeps.
- `tests/e2e/axe.spec.ts` scans pages with axe-core, dark and light, desktop and phone, and fails on any violation of axe's default rules; `tests/e2e/axe.ts` names the Cosmos faults it leaves out.

## Git and GitHub

- Repository: `SckyzO/bluebanquise-ui` (public). Branch from `main`, open a pull request to `main`, merge once CI is green. Squash merges keep the conventional subject followed by ` (#N)`, and the commit body.
- Conventional commits. Commits, pull requests and docs are in English, written in the maintainer's voice, with no tool attribution and no trailer.
- Push your branch and open its pull request freely. Squash-merge a code or docs pull request yourself once CI is green, the review is clean and, for a UI change, the screenshots match the approved mockup. Tags, releases, dependency bumps, a deliberate gap from the approved mockup and anything destructive wait for the maintainer's go-ahead.
- `release.yml` publishes `ghcr.io/sckyzo/bluebanquise-ui` on `v*` tags, with `latest` on every tag, pre-releases included. That is the maintainer's choice while the UI runs on the simulator. Once real sources replace it and the BlueBanquise developers have approved the plan, `latest` goes to final releases only. The version in `package.json` matches the tag.

## Working from the issues

The backlog is the repository's GitHub issues. The milestones set the order: `UI complete`, then `Phase 2`. Some issues have a "Waits on #N" line that names the issues that must close first; an issue without one waits on nothing. Labels: `design` (a design before any code), `lab`, `phase 2`, `flaky test`, `in progress`.

Several sessions can work at once, one issue each:

1. **Take an issue**: the one the maintainer names, or else the first open issue of the earliest milestone that still has open issues, with no `in progress` label and whose "Waits on" issues are closed. Label it with `gh issue edit <N> --add-label "in progress"`. If you stop before the end, remove the label and say in a comment where you stopped.
2. **Check for overlaps** before branching: the open pull requests and their files (`gh pr list`, `gh pr view <N> --json files`), and the issues labelled `in progress`. Two sessions never edit the same files at once. If yours would, wait for the other pull request to merge, or agree on a split with that session.
3. **Work in your own worktree**, from the latest `origin/main`: from any checkout of the repository, `git worktree add ../bluebanquise-ui-<slug> -b <type>/<slug> origin/main`. Never work in another session's worktree.
4. **Follow the kind of issue.** A `design` issue goes through brainstorming with the maintainer (asked in French, as multiple choice, in the chat; everything written stays in English), a mockup that fills a 2560x1440 px screen when screens change, a spec and a plan as docs pull requests, then the build. A bug or a `flaky test` starts with a test that fails. Anything else gets a plan when it spans several files, then the build.
5. **Choose how to build.** Work inline, or hand the plan's tasks to subagents, one per task with a review after each: your call. Subagents pay off on a plan of several independent tasks, inline work on a small change. Either way every review the plan lists runs, and a final review covers the whole branch.
6. **Check before the pull request**, after merging the latest `origin/main`: `make check`, `make test-e2e` and `make test-e2e-image`, plus `make lab-test` when `lab/`, `server/` or `src/sim/` change. A change to Markdown files only needs `make check`. `make check`, the image builds and the e2e and lab runs take turns through the `E2E_LOCK` file, so they may wait for another session; run them without an outer `flock`. For a UI change, compare screenshots with the mockup linked in the issue or its spec, or before and after, at the same width. Take them with Playwright's `reducedMotion: 'reduce'`: the charts animate their draw, and without it the last pixels of each curve differ from run to run. A refactor that must change nothing on screen proves it with `make test-screens`.
7. **Open the pull request** with `Closes #<N>` in its body, the checks you ran and the review's outcome. Merge it as "Git and GitHub" says. The merge closes the issue; remove `in progress` if the label is still set.

On the maintainer's machine the sessions also share a git-ignored folder: `.superpowers/handoffs/` in the `../bluebanquise-ui-batch` worktree. Before starting, read `common-rules.md` there (the machine's rules, among them the lock that makes heavy runs take turns and the demo on port 8080) and `tech-lead.md` (who works on what). A coordinating session, named in `tech-lead.md`, orders the work and checks overlaps: send it the issue, the branch and the files before branching. If none is running, `tech-lead-role.md` in the same folder says how to take that role. Without that folder, skip this paragraph: steps 1 to 7 are enough.

## Documents

- What comes next: the GitHub issues ("Working from the issues").
- Design spec: `docs/superpowers/specs/2026-12-11-bluebanquise-ui-poc-design.md`. Plan: `docs/superpowers/plans/2026-12-11-bluebanquise-ui-poc.md`.
- Local only (git-ignored): `.superpowers/sdd/2026-12-11-bluebanquise-ui-poc-rulings.md` (the decisions taken during the build, each with its cost if wrong) and `.superpowers/sdd/2026-12-11-bluebanquise-ui-poc-final-review.md` (the phase-2 backlog).
- Cosmos 0.17.0 gaps: README, "Known limitations", and `docs/cosmos-ports.md`.
- User guide, at the end, once the UI is finished and not before: a Zensical site, simple and written as a person would write it. It lists everything the UI covers and has a screenshot of everything you can do. The screenshots come from a Playwright script driving the seeded simulator and the Director, so one command refreshes them.
