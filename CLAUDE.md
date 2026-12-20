# bluebanquise-ui: working notes

One pane over a BlueBanquise cluster: the packs (Supervision, Operation, Slurm) next to Alertmanager, Prometheus and Loki, with the actions that go with them. Proof of concept on a simulated 488-host cluster, in the browser, no backend. Built on the Cosmos design system (`@sckyzo/cosmos-*` 0.17.0). The README is the user-facing summary; read it first.

## Commands

Everything runs in containers. The host needs `docker`, `make`, `git` and `flock` (util-linux), nothing else. `flock` makes the e2e and lab runs of one machine take turns (`E2E_LOCK`, `/tmp/bbui-e2e.lock` by default); never wrap those targets in another `flock` on that same file, or the run waits on itself.

- First time: `make build-image install`.
- Before every commit: `make check` (lint, Prettier check, typecheck, Vitest, `test-make`, build, `test-build`). `make format` fixes what the Prettier check finds.
- One test file: `./devctl run pnpm vitest run src/sim/scenarios.test.ts`.
- End to end: `make test-e2e` (dev server) and `make test-e2e-image` (runtime image, built under a per-worktree tag `bluebanquise-ui:e2e-<hash>`, not `latest`; `make clean-e2e-image` removes it).
- Lab: `make lab-render` (writes `lab/.render/` from `lab/reference/`), `make lab-check` (promtool and amtool on the render, the pinned versions and the floors, then alloy validate and loki -verify-config), `make lab-test` (the simulated site behind Apache with Prometheus, Alertmanager, Loki and Alloy, its own compose project, nothing published), `make lab-test-slow` (the scenarios that wait for the rules' delays), `make lab-up` (the site on http://127.0.0.1:18080), `make lab-down`, `make lab-clean`.
- Demo: `make run`, then http://localhost:8080/?director=1.

## Layout

- `src/sim/`: the simulator. `world.ts` (world, scheduler, `createWorld`), one file per pack (`supervision.ts`, `operation.ts`, `slurm.ts`), `alerts.ts`, `metrics.ts`, `logs.ts`, `jobs.ts`, `scenarios.ts` and `director.ts`. `drive.ts` is the clock's catch-up, shared by the browser and the lab's site. `serialize/` writes the world in the real wire formats. `index.ts` is `createSimulatorSource`, the `DataSource` of the POC.
- `server/`: the Node server of the runtime image. Settings, `config.json`, the site and handler, metrics, and the `bbui` command (`bbui.ts`, bundled to `dist-server/bbui.js`). `server/auth/` is the packs' Basic-login code (users files, Werkzeug hashes, levels, the 401, 403 and 415 answers, the `AUDIT` line format), shared by the lab's site and, from S3, BBUI's server.
- `lab/`: the lab, a simulated BlueBanquise site for phase 2 (spec `docs/superpowers/specs/2026-12-16-lab-design.md`). `site/` is the Node process that plays the packs, slurmrestd and the exporters on the simulator and serves the control API and the health check, `compose*.yml`, `config/apache/` and `config/loki.yml` the stack, `render/` the code behind `make lab-render`, `reference/` the site's reference configuration, `config/rules/prod/` the copied production rules (`SOURCE.md` says where from), `users/` its accounts, `tests/` the lab tests, `lab.sh` what the `lab-*` targets run.
- `src/data/`: `wire.ts` (real API formats), `normalize/` (wire to model, the future phase-2 adapters), `model.ts`, `rules.ts` (BlueBanquise rules), `source.ts` (`DataSource`, `useSnapshot`, `useHostDetail`).
- `src/app/` (shell, routes, roles, palette, notifications, Director UI), `src/pages/`, `src/components/`.
- `tests/e2e/` (Playwright), `tests/make/` (shell check of `make run`), `tests/build/` (chunk size check of `dist/`), `docker/` (runtime image), `.github/workflows/` (`ci.yml`, `release.yml`).

## Rules that must keep holding

- The simulator is deterministic. No `Date.now`, `Math.random`, `setTimeout` or `setInterval` in `src/sim/` outside `index.ts`, which holds the real clock. Randomness comes from `mulberry32`, seeded `20261211` by `createWorld`. No lint rule enforces this: grep for it in review.
- Data goes wire format, then `normalize/`, then the model, even from the simulator, so phase 2 changes the transport and not the screens. The UI never reads simulator internals. The Director is the one simulator-only API, through its own context, not through `DataSource`.
- The BlueBanquise rules listed in the README ("The BlueBanquise rules the UI keeps") are covered by unit tests. Change them only against the pack READMEs.
- No dead code: no `HttpSource` and no proxy until phase 2 uses them.

## Tests

- A bug fix comes with a test that fails before it and passes after.
- Vitest's default timeout is 5 s. A test that runs the whole cluster for minutes of simulated time gets an explicit timeout as its third argument (`RACK_PLAY_TIMEOUT` in `src/sim/scenarios.test.ts`, `SOURCE_CHURN_TIMEOUT` in `src/sim/caps.test.ts`).
- GitHub runners are about 2.2 times slower per core on the simulator tests. To reproduce a CI timeout locally, cap the CPU: `docker run --cpus=0.45 …` on the dev image with `pnpm vitest run <file>`. `--cpus=2` does not reproduce it.
- End-to-end tests wait on conditions in the page, never on fixed sleeps.

## Git and GitHub

- Repository: `SckyzO/bluebanquise-ui` (public). Branch from `main`, open a pull request to `main`, merge once CI is green. Squash merges keep the conventional subject followed by ` (#N)`, and the commit body.
- Conventional commits. Commits, pull requests and docs are in English, written in the maintainer's voice, with no tool attribution and no trailer.
- Push your branch and open its pull request freely. Squash-merge a code or docs pull request yourself once CI is green, the review is clean and, for a UI change, the screenshots match the approved mockup. Tags, releases, dependency bumps, a deliberate gap from the approved mockup and anything destructive wait for the maintainer's go-ahead.
- `release.yml` publishes `ghcr.io/sckyzo/bluebanquise-ui` on `v*` tags, with `latest` on every tag, pre-releases included. That is the maintainer's choice while the UI runs on the simulator. Once real sources replace it and the BlueBanquise developers have approved the plan, `latest` goes to final releases only. The version in `package.json` matches the tag.

## Documents

- Design spec: `docs/superpowers/specs/2026-12-11-bluebanquise-ui-poc-design.md`. Plan: `docs/superpowers/plans/2026-12-11-bluebanquise-ui-poc.md`.
- Local only (git-ignored): `.superpowers/sdd/2026-12-11-bluebanquise-ui-poc-rulings.md` (the decisions taken during the build, each with its cost if wrong) and `.superpowers/sdd/2026-12-11-bluebanquise-ui-poc-final-review.md` (the phase-2 backlog).
- Cosmos 0.17.0 gaps: README, "Known limitations", and `docs/cosmos-ports.md`.
- User guide, at the end, once the UI is finished and not before: a Zensical site, simple and written as a person would write it. It lists everything the UI covers and has a screenshot of everything you can do. The screenshots come from a Playwright script driving the seeded simulator and the Director, so one command refreshes them.
