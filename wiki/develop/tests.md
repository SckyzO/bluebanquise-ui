---
icon: lucide/test-tubes
---

# Tests

Before each commit:

```bash
make check
```

It runs the linter, the search for dead code, the format check, the type check, the unit tests, the checks of the Makefile and of this wiki, then the build and its checks. Its database tests use SQLite alone. If the packages are behind `pnpm-lock.yaml`, it installs them first. `make format` fixes what the format check finds.

## Before a pull request

Merge the latest `main` into your branch, then run `make check` and what your change calls for. A change to Markdown files alone needs `make check`, and `make docs` when one of them is in `wiki/`.

| You changed                                                                           | Run                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any code                                                                              | `make test-e2e` and `make test-e2e-image`: the pages in a browser, on the development server, then on the image                                                                                                                                                                                                                                                                                       |
| `server/db/`, `server/store/` or `src/store/`                                         | `make test-pg`: the database tests, the store's contract suite among them, on PostgreSQL 15 and 18, on a private Docker network                                                                                                                                                                                                                                                                       |
| `Dockerfile` or `docker/`                                                             | `make test-image`: the checks of the image that need no browser, alone, then with a database. `make test-e2e-image` includes them                                                                                                                                                                                                                                                                     |
| `lab/`, `server/`, `src/sim/`, `src/data/`, `src/live/`, `src/app/` or `src/main.tsx` | `make lab-test`: BBUI in live mode on [the lab](lab.md), behind Apache, with Prometheus, Alertmanager, Loki and Alloy, first by its API, then in a browser, then while Prometheus stops and starts again. It runs beside a lab that is up, and publishes no port                                                                                                                                      |
| The alert rules or the tools' configuration of the lab                                | `make lab-check`: each tool (promtool, amtool, `alloy validate` and `loki -verify-config`) checks its own configuration, at the version of the lab and, for Prometheus and Alertmanager, at the oldest one that must work. Then `make lab-test-slow`: the alerts that take minutes to fire, then the Logs page in a browser while Loki is stopped and started again, then a claim while Prometheus is |
| `src/data/promql.ts`                                                                  | `make lab-check` too: Prometheus answers the questions of a probe's trial, written in `lab/tests/trial.promtool.yml`                                                                                                                                                                                                                                                                                  |
| What the lab's packs answer, or `lab/packs/`                                          | `make lab-packs`: the comparison with [the real packs](real-packs.md)                                                                                                                                                                                                                                                                                                                                 |
| A page of the UI                                                                      | `make docs-pictures`: each view must still show what its picture is for. Then correct the page of this wiki that describes it. Compare your own pictures with the design, or before and after, at the same width and [with no animation](#write-a-test)                                                                                                                                               |
| Code of the UI, in a refactor that must change nothing on screen                      | `make test-screens`: every pixel, against `main`                                                                                                                                                                                                                                                                                                                                                      |
| `wiki/`                                                                               | `make docs`, [below](#this-wiki)                                                                                                                                                                                                                                                                                                                                                                      |

They all need `make build-image` and `make install` once, and none of them needs a free port of yours.

`make test-screens` compares with `origin/main`, so run `git fetch` first. In a clone of your fork, add this repository as the remote `upstream`, run `git fetch upstream`, then `make test-screens SCREENS_BASE=upstream/main`. When it fails, the expected picture, the one it got and the difference are in `test-results/screens/run/`.

## Write a test

**A unit test has 5 seconds,** Vitest's default. One that plays the whole cluster for minutes of its time needs more: give the number of milliseconds as the third argument of `it`, as `src/sim/scenarios.test.ts` does. A test that takes 2 seconds on your machine is already too close, [since GitHub's are slower](#the-ci).

**A test in a browser waits for something on the page,** never for a fixed time.

**A new page or a new view goes in `tests/e2e/axe.spec.ts`,** which looks for accessibility faults with [axe](https://github.com/dequelabs/axe-core), dark and light, on a desktop and on a phone. Any fault fails it, those of the design system too. A test elsewhere that calls the scan (`axeViolations`) asks for reduced motion, as this file does: the text of a notification that fades in or out is too pale for a moment.

**Two pictures of the same page differ** while its charts draw their lines, even with the clock stopped. To compare your own, take `STILL` and `freeze` from `tests/still.ts`: they stop the animations, the clock, and the partial redraws of Chromium, which change a few pixels from one run to the next.

## Clean up

The images of the tests carry a tag made from the path of your folder, such as `bluebanquise-ui:e2e-<hash>` and never `latest`, so two worktrees never replace each other's. Before you delete a worktree, stop the lab and the real packs if you started them there (`make lab-down`, `make lab-packs-down`), then remove the images:

```bash
make clean-e2e-image clean-lab-image clean-lab-packs
```

For an image that does not exist, or that a container still uses, Docker prints an error and `make` goes on.

## The machine lock

The heavy runs of one machine take turns: `make check`, every build of an image by `make`, the tests in a browser, on the databases, of the pictures and of the lab, `make lab-packs`, `make docs-pictures`, `make docs-demo` and `make measure-speed`. The second one says that it waits, and starts when the first ends. Servers, such as `make dev`, `make run` or `make lab-up`, do not hold the lock while they run.

Run these targets as they are. Inside your own `flock` on the same file, a run would wait for itself, so it stops and says why. To make another heavy command take its turn:

```bash
flock /tmp/bbui-e2e.lock <command>
```

`E2E_LOCK=<path>` moves the file: `make check E2E_LOCK=$HOME/.bbui-e2e.lock`.

On a machine short of memory, `E2E_WORKERS=4 make test-e2e` starts 4 browsers at once, in place of one for two cores, up to 8. It takes 1 to 8, and also works for `make test-e2e-image`, `make test-screens` and `make docs-pictures`.

A run stopped with Ctrl-C removes its containers and its network. After a `kill -9`, the next run removes those of the browser and database tests.

## How fast it is

```bash
make measure-speed                        # everything, at 488 and at 10,000 hosts
make measure-speed PART=load SIZE=10000   # one part, one size
```

It measures the production image in live mode, on an SQLite database. No check runs it, because its figures depend on the machine: read them side by side, never against a limit.

| Part      | What it measures                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `load`    | The time until a page shows its data, with an empty cache, the longest task of the browser, and what the Overview downloads    |
| `refresh` | The work of a page that stays open, and what it asks for, per minute                                                           |
| `memory`  | What the Overview holds in memory during an hour open                                                                          |
| `server`  | The time, the processor and the memory that the requests cost BBUI, for one reader, then for 20 who ask at the same moment     |
| `worker`  | The processor and the reads of the worker, with 300 nodes claimed at most, and how long the other requests take while it works |

Everything takes about 20 minutes on a 32-core machine, and a part that lasts more than 15 is stopped. The command takes the machine lock for each part and gives it back between two. With its figures it gives the load of the machine, and the time of a computation that is always the same, before and after: when it says that the machine was busy, run that part again.

The figures go to `test-results/speed/`, which git ignores and which the end-to-end tests empty. To compare two versions, keep the first run somewhere else in the worktree, then name its folder:

```bash
mkdir -p .cache && cp -r test-results/speed .cache/speed-before   # a name that is not there yet
make measure-speed PART=load AGAINST=.cache/speed-before
```

It refuses, before it measures, to compare two runs that differ in size, in settings or in number of cores. Two runs of the same code are never quite the same: the table says which changes are too small to count. For a time or a size in memory, that is under 10 %, or under half a millisecond or half a megabyte; for a download, under 3 %. A quick request can move more than that by itself, so believe a change only once a second run shows it. A change to the simulator changes the figures too.

BBUI faces a stand-in: one process that plays the packs and the tools from the simulator, with the answers of today's packs, without what BBUI proposes to them. So the figures are BBUI's own, and leave this out:

- the time that the real packs, Prometheus, Alertmanager, Loki and slurmrestd take to answer, and the network;
- the demo, whose browser also runs the simulator;
- PostgreSQL, and the disk: the SQLite database is in memory;
- the drawing on a real graphics card;
- a store of several months: the pages have the notes and the claims of one busy day, the server's part those of a busy week.

`refresh` and `worker` watch in real time. `memory` does not wait for its hour: it moves the clock of the page and of the stand-in on, 5 seconds at a time, while BBUI's server keeps the real time. The page asks for as much as in a real hour, but shows what has come less often, so a leak at each refresh would look smaller than it is, and what builds up over days does not show.

## This wiki

```bash
make docs-pictures   # the pictures, taken from the demo
make docs            # the site, in dist-wiki/
make docs-demo       # the demo beside it, in dist-wiki/demo/
make docs-serve      # the site on http://127.0.0.1:8000, updated as you write
```

The pictures are not in git: run `make docs-pictures` before the first `make docs`, which asks for it when one is missing. It takes the machine lock, and each picture twice, light and dark. The CI takes them all again for each build of the site. The pictures are taken on a window of 2560x1440 px. A view of `tests/pictures/pictures.spec.ts` with a `part` keeps only that part of the page, at double density. One view has a `window` of its own, `shots/home-host`, 1440 px wide: at 2560 px, the cards of a host's page are too wide for their place on the first page.

A new page needs two things: its line in the menu, `nav` in `zensical.toml`, and an icon at its top, with the name of one of [Lucide's](https://lucide.dev/icons/):

```yaml
---
icon: lucide/server
---
```

`wiki/stylesheets/look.css` gives the wiki the colors, the fonts and the frame of the application, and `home.css` lays out the first page. Everything that a page loads is in the repository or in the theme: a reader's browser asks no other site.

`make docs` fails on a broken link, a missing picture, a page with no icon or a request to another site, and when a change of the theme undoes what `overrides/` does. `make test-docs`, which `make check` runs, checks what `make docs` cannot see: the links to the wiki and to its pictures from the rest of the repository, the `BBUI_*` variables of `wiki/configure/variables.md` against those that the server reads, the menu, the JSON examples, the files and the `make` targets that the Markdown has as code, the tests that `wiki/develop/rules.md` names, the 120 lines of the README, and that the Markdown extensions of `zensical.toml` were compared with the version of Zensical in the `Makefile`.

`make docs-demo` adds the [demo online](../use/demo.md#start-it) to the site. It takes the page and the `config.json` from the server of the image, started with `BBUI_DEMO_LOGIN=yes`, then logs in to the demo in a browser, in front of a server that answers as GitHub Pages does. If a test fails, no demo stays. Two things differ from the image:

- GitHub Pages has one page for every address it does not know, `overrides/404.html`. For an address of the demo, such as `demo/hosts/c017`, that page opens the demo, and `tests/pages/address.js` puts the address back. The browser still gets a 404 first, so a preview of such a link shows nothing of its page.
- GitHub Pages sends none of the server's security headers. The page holds the content policy and the referrer policy itself. What only a header can do is lost: another site can show the demo in a frame.

In a list, indent a block by 4 spaces. With less, the numbers start again at 1, and no check says so. `make format` keeps the 4.

## The CI

GitHub runs these on each pull request to `main` that changes more than Markdown, and again after every merge:

- `make check`, in four jobs: the unit tests in three parts, the rest in one
- `make image`, then `make test-image`: the image alone, then with a database
- `make test-e2e-image`, in four jobs, each with a quarter of the browser tests
- `make test-pg`

When a browser test fails there, the page of the run on GitHub keeps an archive for 7 days, such as `browser-tests-2-of-4`. For each test that failed, it holds a trace: every step, with the page as it was, and the error. The pictures of the tests on a phone are there too, in `phone/`. Open a `trace.zip` on [trace.playwright.dev](https://trace.playwright.dev), which reads the file in your browser and sends it nowhere.

A Markdown file that a test reads, such as those of `lab/config/rules/prod/`, counts as code. When you write such a test, add its folder to the job `changes` of `.github/workflows/ci.yml`. `make check` asks for it when the test names the file whole, in quotes; it does not see a list of files or a name put together.

On every pull request, Markdown alone included, and after every merge, it also runs the format check, `make test-docs`, `make docs-pictures`, `make docs`, then `make docs-demo`.

GitHub also runs CodeQL, which looks for vulnerable patterns in the code, on the pull requests, after every merge and once a week. It is set in the settings of the repository, so `.github/workflows/` has no file for it. When it finds something in a pull request, read it before the merge.

A merge does not publish this wiki or the demo online: a [release](#releases) does. The site describes the last version, and `main` may be ahead of it.

GitHub refuses a merge into `main` until two results are green: `make docs`, and `CI`, a last job that waits for all those of the first list. On a pull request of Markdown alone, these are skipped and `CI` is green. When one fails, "Re-run failed jobs" runs it again, and `CI` after it.

The CI does not run `make test-e2e`, `make test-screens` or anything of the lab: run them yourself.

GitHub's machines are slower than most. If a unit test times out there and not on yours, run its file with less than half a processor (two whole ones do not show it):

```bash
docker run --rm --cpus=0.45 -e VITEST_FS_MODULE_CACHE=false \
  -v "$PWD:/workspace" -w /workspace -u "$(id -u):$(id -g)" \
  -e HOME=/home/node bluebanquise-ui-dev:latest pnpm vitest run <file>
```

`VITEST_FS_MODULE_CACHE=false` turns off [Vitest's cache on disk](https://vitest.dev/config/fsmodulecache). It is on by default, and keeps the modules that Vitest has transformed in `node_modules/.vitest-cache`, from one run to the next. The CI starts without it. With it, a test that is slow because it loads code is slow at the first run only, until that code changes.

## Releases

I make the releases. A version takes one pull request, `chore(release): 0.3.0` for example, then a tag.

1. In the pull request, change the version in `package.json`, and start `CHANGELOG.md` with a part for it: what is new, what changes, what is fixed, and what to do to upgrade. It is for someone who runs BBUI, so it is short, and it is not a list of commits. `make test-docs` fails when the first part is not that of `package.json`.
2. If a site has something to do or to know, add a part to [Upgrade and go back](../run/upgrade.md), such as "From v0.2.0".
3. If the database changes, upgrade one that the last version wrote, then go back, with the commands of that page. Do it with SQLite and with PostgreSQL.
4. Once the pull request is merged, tag `main`:

    ```bash
    git fetch origin
    git tag -a v0.3.0 -m v0.3.0 origin/main
    git push origin v0.3.0
    ```

    Check the version and the commit before you push: nobody can move or remove a `v*` tag on GitHub afterwards. A tag put by mistake costs its number, and the release takes the next one.

    The tag builds the image and pushes it to `ghcr.io/sckyzo/bluebanquise-ui` under that tag and under `latest`. Every tag moves `latest`, pre-releases included.

    It also publishes this wiki and the demo online, about five minutes later. If that fails, run it again on the tag, not on `main`:

    ```bash
    gh workflow run docs.yml --ref v0.3.0
    ```

5. Create the release of the tag on GitHub, with the same part of `CHANGELOG.md` as its text.

A fix that cannot wait for the next version starts from the last tag, not from `main`: `git switch -c release/0.3.1 v0.3.0`. That branch gets the fix, the version and its part of `CHANGELOG.md`, and the tag goes on it. The CI does not run there: run `make check`, `make test-e2e`, `make test-e2e-image`, `make test-pg` and `make lab-test` yourself. `main` gets the fix, the version and the same part of `CHANGELOG.md` through pull requests.
