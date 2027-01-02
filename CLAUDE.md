# bluebanquise-ui: working notes

One pane over a BlueBanquise cluster: the packs (Supervision, Operation, Slurm) next to Alertmanager, Prometheus and Loki, with the actions that go with them. Proof of concept on a simulated 488-host cluster, in the browser. With `BBUI_MODE=live` the same image serves a real site: the packs' login and a read-only relay to the tools work, the pages show the packs', the federator's, Alertmanager's, Prometheus', Loki's and slurmrestd's data, a host's page and Operations among them, with BBUI's own store, which they read and write. BBUI's worker ends the claims and runs the planned maintenances; nothing else acts on the packs yet (#264). Built on the Cosmos design system (`@sckyzo/cosmos-*` 0.26.0). The README is the short front page and `wiki/` the documentation, one page a subject: read the README first, then `wiki/develop/index.md`.

## Commands

Everything runs in containers. The host needs `docker` with its compose plugin, `make`, `git` and `flock` (util-linux), nothing else. `make help` lists the targets. The pages named here are in `wiki/develop/`, with the detail and the options.

The heavy runs of one machine take turns under one lock (`E2E_LOCK`, `/tmp/bbui-e2e.lock` by default), which the targets take themselves. Run them bare, never inside another `flock` on that file. Other heavy work on the machine (another repository's checks, an image built outside make) takes the same file: `flock "$E2E_LOCK" <command>`, by default `flock /tmp/bbui-e2e.lock <command>` (`tests.md`, "The machine lock").

| When                                                                 | Run                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The first time                                                       | `make build-image install`                                                                                                                                                                                                                                                                                                      |
| Before every commit                                                  | `make check`. `make format` fixes what its Prettier check finds                                                                                                                                                                                                                                                                 |
| To run one test file                                                 | `./devctl run pnpm vitest run src/sim/scenarios.test.ts`                                                                                                                                                                                                                                                                        |
| Before a pull request                                                | `make check`, and what the table of `tests.md` asks for your change, "Before a pull request"                                                                                                                                                                                                                                    |
| To change a dependency                                               | `./devctl run pnpm up <package>@<version>` (or `pnpm add`), then commit `package.json` and `pnpm-lock.yaml` together. `make install` never rewrites the lockfile. pnpm takes no version published less than a day ago, Cosmos excepted: `index.md`, "Change a dependency", says how to lift the wait for an urgent security fix |
| To see the demo                                                      | `make run`, then http://localhost:8080/?director=1                                                                                                                                                                                                                                                                              |
| To work on what a live site reads                                    | `make lab-up`, then `make lab-scenario S=gpu` (or `rack`, or `plan`; `AUTO=1` for autoplay), `make lab-reset`, `make lab-logs`, `make lab-down` (data kept) or `make lab-clean` (data dropped) (`lab.md`). `LAB_PROPOSED=0 make lab-up` plays today's packs, without what BBUI proposes upstream                                |
| When what the lab's packs answer or a pinned upstream commit changes | `make lab-packs`. The packs come from `bluebanquise/bluebanquise` and `bluebanquise/user_interface`, which count the same: BBUI has to work with both (`real-packs.md`)                                                                                                                                                         |
| To call the real packs by hand                                       | `make lab-packs-up`, then `make lab-packs-down` (`real-packs.md`)                                                                                                                                                                                                                                                               |
| To write the wiki                                                    | `make docs-pictures` once, then `make docs`, or `make docs-serve` for a preview. `make docs-demo`, after `make docs`, adds the demo and tries it in a browser. A block inside a list item takes 4 spaces: with less, the list starts again at 1 and nothing says so (`tests.md`, "This wiki")                                   |
| To compare two versions' speed                                       | `make measure-speed`, never in `make check` nor in the CI (`tests.md`, "How fast it is")                                                                                                                                                                                                                                        |

## Layout

`wiki/develop/layout.md` says what each folder holds and names the files to know: read its part on a folder before you work there. A pull request that adds, moves or removes a file changes that page too, when the page names the file or should.

- `src/sim/`: the simulator, which plays the site of the demo and of the lab.
- `src/store/`: the rules of BBUI's own store, which the simulator and the server both call.
- `src/data/`: the real API formats, the normalizers, the model, and the rules that the pages and the worker share.
- `src/live/`: the `DataSource` of a live site.
- `src/app/`, `src/pages/`, `src/components/`: the frame of the application, its pages, and what the pages share.
- `server/`: the Node server of the image and the `bbui` command: the login, the relay, the database, the store, the API and the worker.
- `lab/`: the lab, a simulated BlueBanquise site with BBUI in live mode on it. `lab/packs/` compares it with the real packs.
- `wiki/`: the user documentation. `zensical.toml` configures its site and holds the menu, where every page has its line. `overrides/` changes the theme.
- `tests/`: the tests in a browser, and those of the build, the `Makefile` and the wiki. The unit tests are beside the code.
- `Dockerfile`, `docker/`, `.github/workflows/`: the runtime image, the dev image and the CI.

## Rules that must keep holding

- The simulator is deterministic. In `src/sim/` and `src/store/`, outside their tests and `src/sim/index.ts`, which holds the real clock, nothing reads the real clock, starts a real timer, draws real randomness or loads a Node built-in module, in whatever way it is written: both also run in the browser. `make lint` refuses the usual forms, which `eslint.config.js` lists. Times come from `w.now`, and in `src/store/` from the `now` its caller passes; `src/store/` draws no randomness. Randomness comes from `mulberry32`, seeded `20261211` by `createWorld`. `src/store/` imports from `src/data/` and itself only (`contract.ts`, the contract suite, also from vitest), never from `src/sim/`, the UI or React, since the server imports it as it is; `make lint` refuses the rest.
- A live site never loads the simulator. In `src/`, outside `src/sim/`, the tests and the fixtures, only `src/app/startDemo.ts` imports from `src/sim/`; the rest takes its types alone, with `import type`. `make lint` refuses the other imports, `import()` included, and `tests/build/live-chunk.sh` (`make test-build`) checks that the simulator is in the demo's chunk and in no other file of `dist/assets/`, and that none of them says "Not connected yet".
- The store's rules are written once, in `src/store/`: the simulator calls them, and every store implementation passes `contract.ts`.
- A migration of the database is a pair of files in `server/db/migrations/`, `NNNN_name.sqlite.sql` and `NNNN_name.pg.sql`, numbered without a gap, in plain SQL with no `BEGIN`, `COMMIT` or `PRAGMA`. Once merged it is never edited: a site may have run it, so a change is a new pair.
- Data goes wire format, then `normalize/`, then the model, even from the simulator, so phase 2 changes the transport and not the screens. The UI never reads simulator internals. The Director is the one simulator-only API, through its own context, not through `DataSource`.
- The BlueBanquise rules listed in `wiki/develop/rules.md` are covered by unit tests. Change them only against the pack READMEs.
- A change is documented in the wiki page of its subject, with the pull request that makes it, and never in the README, which stays a front page of 120 lines at most.
- No dead code. A new path of the relay opens with the pull request that uses it, and `src/live/` reads a source with the pages that show it.

## Tests

- A bug fix comes with a test that fails before it and passes after.
- Vitest's default timeout is 5 s. A test that runs the whole cluster for minutes of simulated time gets an explicit timeout as its third argument (`RACK_PLAY_TIMEOUT` in `src/sim/scenarios.test.ts`, `SOURCE_CHURN_TIMEOUT` in `src/sim/caps.test.ts`).
- GitHub runners are about 2.2 times slower per core on the simulator tests. To reproduce a CI timeout locally, cap the CPU with the command in `wiki/develop/tests.md`, "The CI": it also turns off Vitest's cache on disk, which hides the slowness from the second run on. Two whole processors do not reproduce it.
- End-to-end tests wait on conditions in the page, never on fixed sleeps.
- `tests/e2e/axe.spec.ts` scans pages with axe-core, dark and light, desktop and phone, and fails on any violation of axe's default rules. `tests/e2e/axe.ts` is the scan, with no exception.

## Git and GitHub

- Repository: `SckyzO/bluebanquise-ui` (public). Branch from `main`, open a pull request to `main`, merge once CI is green. Squash merges keep the conventional subject followed by ` (#N)`, and the commit body.
- Conventional commits. Commits, pull requests and docs are in English, written in the maintainer's voice, with no tool attribution and no trailer.
- Push your branch and open its pull request freely. Squash-merge a code or docs pull request yourself once CI is green, the review is clean and, for a UI change, the screenshots match the approved mockup. Tags, releases, dependency bumps, a deliberate gap from the approved mockup and anything destructive wait for the maintainer's go-ahead.
- `release.yml` publishes `ghcr.io/sckyzo/bluebanquise-ui` on `v*` tags, with `latest` on every tag, pre-releases included. That is the maintainer's choice while the UI runs on the simulator. Once real sources replace it and the BlueBanquise developers have approved the plan, `latest` goes to final releases only. The version in `package.json` matches the tag, and `CHANGELOG.md` starts with its part, written for the people who run BBUI (`wiki/develop/tests.md`, "Releases").

## Working from the issues

The backlog is the repository's GitHub issues. The milestones set the order: `UI complete`, then `Phase 2`. Some issues have a "Waits on #N" line that names the issues that must close first; an issue without one waits on nothing. Labels: `design` (a design before any code), `lab`, `phase 2`, `flaky test`, `in progress`.

Several sessions can work at once, one issue each:

1. **Take an issue**: the one the maintainer names, or else the first open issue of the earliest milestone that still has open issues, with no `in progress` label and whose "Waits on" issues are closed. Label it with `gh issue edit <N> --add-label "in progress"`. If you stop before the end, remove the label and say in a comment where you stopped.
2. **Check for overlaps** before branching: the open pull requests and their files (`gh pr list`, `gh pr view <N> --json files`), and the issues labelled `in progress`. Two sessions never edit the same files at once. If yours would, wait for the other pull request to merge, or agree on a split with that session.
3. **Work in your own worktree**, from the latest `origin/main`: from any checkout of the repository, `git worktree add ../bluebanquise-ui-<slug> -b <type>/<slug> origin/main`. Never work in another session's worktree.
4. **Follow the kind of issue.** A `design` issue goes through brainstorming with the maintainer (asked in French, as multiple choice, in the chat; everything written stays in English), a mockup that fills a 2560x1440 px screen when screens change, a spec and a plan as docs pull requests, then the build. A bug or a `flaky test` starts with a test that fails. Anything else gets a plan when it spans several files, then the build.
5. **Choose how to build.** Work inline, or hand the plan's tasks to subagents, one per task with a review after each: your call. Subagents pay off on a plan of several independent tasks, inline work on a small change. Either way every review the plan lists runs, and a final review covers the whole branch.
6. **Check before the pull request**, after merging the latest `origin/main`: `make check`, and every row of the table in `wiki/develop/tests.md`, "Before a pull request", that fits your change. The heavy runs take turns through the `E2E_LOCK` file, so they may wait for another session; run them without an outer `flock`. For a UI change, compare screenshots with the mockup linked in the issue or its spec, or before and after, at the same width, with the animations stopped (`STILL` and `freeze`, in `tests/still.ts`): the charts animate their draw, and without it the last pixels of each curve differ from run to run.
7. **Open the pull request** with `Closes #<N>` in its body, the checks you ran and the review's outcome. Merge it as "Git and GitHub" says. The merge closes the issue; remove `in progress` if the label is still set.
8. **Clean up once it is merged**, your own things only, in this order:
   - Copy what later work needs out of the worktree and the temporary folders: removing a worktree also deletes its git-ignored files, `.superpowers/` among them.
   - Stop the programs you started by hand (servers, browsers), then the containers: `docker compose down` in the worktree, since `make dev` leaves its network behind, `make lab-packs-down` if you started the real packs there, and `make lab-clean` if the lab is yours. The lab is one per machine, and `make lab-clean` stops it and drops its data whichever worktree started it: check first with `docker ps --filter label=com.docker.compose.project=bbui-lab --format '{{.Label "org.bluebanquise-ui.lab.worktree"}}'`, which shows a running lab only, not the kept data of a stopped one.
   - Remove the images, tagged after the worktree's path, so before the worktree goes: `make clean-e2e-image clean-lab-image clean-lab-packs`.
   - From another checkout, `git worktree remove <path>`, then `git branch -D <branch>`, once nothing on it is unpushed: after a squash merge, `-d` may refuse.
   - Delete your temporary files.

On the maintainer's machine the sessions also share a git-ignored folder: `.superpowers/handoffs/` in the `../bluebanquise-ui-batch` worktree. Before starting, read `common-rules.md` there (the machine's rules, among them the lock that makes heavy runs take turns and the demo on port 8080) and `tech-lead.md` (who works on what). A coordinating session, named in `tech-lead.md`, orders the work and checks overlaps: send it the issue, the branch and the files before branching. If none is running, `tech-lead-role.md` in the same folder says how to take that role. Without that folder, skip this paragraph: steps 1 to 8 are enough.

## Documents

- What comes next: the GitHub issues ("Working from the issues").
- Specs and plans: `docs/superpowers/`, for the open issues only, with `mockup/real-sources.html` for the sources spec. The pull request that closes an issue removes its spec and its plan, once the choices that last are in `wiki/develop/`. A kept one may cite a removed file: read it with `git show 40dbb3e8:<path>`.
- Sources spec, live mode and the real sources: `docs/superpowers/specs/2026-12-22-real-sources-design.md`. Plan: `docs/superpowers/plans/2026-12-22-real-sources.md`.
- Local only (git-ignored): `.superpowers/sdd/2026-12-11-bluebanquise-ui-poc-rulings.md` (the decisions taken during the build, each with its cost if wrong) and `.superpowers/sdd/2026-12-11-bluebanquise-ui-poc-final-review.md` (the phase-2 backlog).
- Documentation: `wiki/`, published on https://sckyzo.github.io/bluebanquise-ui/, with the demo under `/demo/`, with each release (`docs.yml`), not after a merge.
- Cosmos 0.26.0 gaps: `wiki/develop/cosmos.md`.
