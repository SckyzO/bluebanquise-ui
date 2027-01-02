---
icon: lucide/folder-tree
---

# Where the code is

This page says what each folder holds, and names the files to know before a change. [How it is built](architecture.md) gives the reasons. A pull request that adds, moves or removes a file named here, or a file worth naming, changes this page too. `make test-docs` fails on a path that is gone, not on one that is missing.

## The data: `src/data/`

What the pages get, whatever the source. The demo, a live site and the server's worker share it.

| File                         | What it holds                                                                                                                           |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `src/data/wire.ts`           | The formats of the real APIs                                                                                                            |
| `src/data/normalize/`        | From those formats to the model, for the simulator and for a live site                                                                  |
| `src/data/normalize/keep.ts` | What was made of an answer, kept while that answer is the same. [Two rules follow](architecture.md#the-real-formats-from-the-first-day) |
| `src/data/model.ts`          | What the pages read                                                                                                                     |
| `src/data/source.ts`         | `DataSource`, `useSnapshot` and `useHostDetail`                                                                                         |
| `src/data/useConsole.ts`     | The console of a host                                                                                                                   |
| `src/data/storeHttp.ts`      | The store's operations over BBUI's API, for the pages of a live site and the lab's scenarios                                            |

The states, and what is wrong:

| File                      | What it holds                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------------- |
| `src/data/rules.ts`       | [The BlueBanquise rules](rules.md)                                                                   |
| `src/data/signals.ts`     | What is wrong with a node, by cause and since when, for the pages and the worker                     |
| `src/data/production.ts`  | The steps back to production, and which probe not checked holds a host. The demo's planner shares it |
| `src/data/hostOf.ts`      | Which host an alert or a series is about                                                             |
| `src/data/hostEvents.ts`  | The events of a host, from the snapshot and from its own routes                                      |
| `src/data/packs.ts`       | Which packs a site has, and which have answered                                                      |
| `src/data/outages.ts`     | Which sources are down, and what the pages miss without them                                         |
| `src/data/services.ts`    | The state of each service of the site, for the word at the top of the Overview                       |
| `src/data/troubles.ts`    | The words of the banner                                                                              |
| `src/data/silences.ts`    | The silences, and `unsignedSilence`, which cuts them for who reads no text                           |
| `src/data/clusterSize.ts` | Small, medium or large, which decides the views                                                      |

The queries, and the charts:

| File                     | What it holds                                                          |
| ------------------------ | ---------------------------------------------------------------------- |
| `src/data/promql.ts`     | The one place that writes PromQL                                       |
| `src/data/logql.ts`      | The one place that writes LogQL                                        |
| `src/data/nameRegex.ts`  | Many host names as one short regex                                     |
| `src/data/logQuery.ts`   | What the filters of Logs say, and the test of a line against them      |
| `src/data/logLevels.ts`  | The levels, and the names that a site writes them with                 |
| `src/data/thresholds.ts` | From an alert rule to a line on a host's chart, and the text beside it |

The probes, most of them for "Add a probe":

| File                       | What it holds                                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `src/data/probeOutput.ts`  | The line of a failed probe                                                                                             |
| `src/data/probeLines.ts`   | The inventory lines to copy                                                                                            |
| `src/data/probeScript.ts`  | The script to start from, for a probe of the site's own, the command that installs it, and the names it refuses        |
| `src/data/probeTargets.ts` | The hosts that the lines reach, what drains them, and the groups that set the probe already                            |
| `src/data/trial.ts`        | What a probe on a Prometheus query would say: a value for each host, the verdict in words, the passes of the last days |
| `src/data/packTrial.ts`    | What a script of the pack would do, from a run of it on a few hosts                                                    |

## The live source: `src/live/`

The `DataSource` of a live site. It reads the packs, the federator, Alertmanager, Prometheus, Loki, slurmrestd and BBUI's own store, the only one it writes to. It reads a source with the pages that show it, and not before.

| File                                     | What it does                                                                                                      |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `src/live/index.ts`                      | Puts the answers together in the snapshot                                                                         |
| `src/live/reads.ts`                      | Says where each thing is read, and how often                                                                      |
| `src/live/http.ts`, `src/live/poller.ts` | One request, with its time limit and the kinds of failure, and one read that repeats                              |
| `src/live/gate.ts`                       | Says how many questions are out at once, and which goes next                                                      |
| `src/live/packs.ts`                      | Says how many reads of the packs and the federator are out, and how long one is left alone                        |
| `src/live/asOperator.ts`                 | Refuses a viewer without a request                                                                                |
| `src/live/bbui.ts`                       | Says whether BBUI itself answers, which tells its own silence from that of a service                              |
| `src/live/share.ts`                      | Gives again the parts of a snapshot that did not change                                                           |
| `src/live/hosts.ts`                      | Reads one host while a page asks for it                                                                           |
| `src/live/console.ts`                    | Follows a console                                                                                                 |
| `src/live/queries.ts`                    | Asks for the charts, the probe groups, the scripts of the packs and what a new query gives                        |
| `src/live/loki.ts`                       | Asks for the lines and the units, follows the new lines and reads the actions of the packs, for an operator alone |
| `src/live/lokiDown.ts`                   | Says when Loki was last down                                                                                      |
| `src/live/overlap.ts`                    | Says how far back each question of a follow goes, so that a line that reaches Loki late still shows, once         |
| `src/live/arrivals.ts`                   | Holds the alerts of Prometheus until Alertmanager has them                                                        |
| `src/live/store.ts`                      | Reads the store's board, its journal and its threads, and sends the writes                                        |
| `src/live/records.ts`                    | Keeps what the store has of the hosts that a page watches                                                         |
| `src/live/writes.ts`                     | Lets a write end when the reader logs out                                                                         |

## The pages: `src/app/`, `src/pages/` and `src/components/`

`src/main.tsx` reads the mode in a `meta` of `index.html`. It loads `src/app/startDemo.ts`, the simulator and its Director, or `src/app/startLive.ts`, the session and `src/live/`.

| Folder or file                         | What it holds                                                                                                                                                                       |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/`                             | The frame of the application, the routes, the roles, the palette, the notifications and the Director's panel                                                                        |
| `src/app/Needs.tsx`                    | The "Not configured" of a card whose optional tool the site has not set up                                                                                                          |
| `src/app/portraits.ts`                 | The portraits of the demo's accounts, for every avatar: a live site has none, and keeps the initials                                                                                |
| `src/config.ts`                        | Reads `config.json`, with its defaults                                                                                                                                              |
| `src/app/keptChoice.ts`                | The views that a person chose on the pages, kept by the browser                                                                                                                     |
| `src/pages/`                           | The pages, each with a folder for its parts                                                                                                                                         |
| `src/pages/logs/LogView.tsx`           | The lines of a query, for the Logs page and the Logs tab of a host                                                                                                                  |
| `src/pages/logs/useLogCounts.ts`       | How many lines each level has, for the same two and the Logs card of a host                                                                                                         |
| `src/pages/operations/issues.ts`       | Makes the issues of the Now tab                                                                                                                                                     |
| `src/pages/settings/help.ts`           | What the "?" of each section of Settings says, and its place in the wiki                                                                                                            |
| `src/pages/overview/WidgetsDrawer.tsx` | The drawer that "Add widget" opens, and "Choose…" in Settings, each with its own choices                                                                                            |
| `src/pages/overview/widgets/`          | The registry of the widgets of the Overview, and most of their cards. Their ids are in `src/components/widgetLines.ts`. [Add a widget](architecture.md#the-widgets-of-the-overview) |
| `src/components/`                      | What several pages share                                                                                                                                                            |
| `src/components/actionIcons.ts`        | The icon of every action. [The buttons](architecture.md#the-buttons)                                                                                                                |
| `src/components/IconTip.tsx`           | The tooltip of an icon alone. [The buttons](architecture.md#the-buttons)                                                                                                            |
| `src/components/PageHead.tsx`          | The head of every page, with its buttons in one order. [The pages](architecture.md#the-pages)                                                                                       |
| `src/components/PageFrame.tsx`         | The column of every page, and its spaces                                                                                                                                            |
| `src/components/AppDrawer.tsx`         | The one frame of every drawer, `AppDrawer`, and `DrawerSlot`, where it comes and goes. [The drawers](architecture.md#the-drawers)                                                   |
| `src/components/drawerWidths.ts`       | The widths of the drawers, and the room that a page leaves for one                                                                                                                  |
| `src/components/LogLines.tsx`          | The log lines on the screen, for `LogView.tsx` and the console of a host                                                                                                            |
| `src/components/actions/`              | The dialogs and the batches of the actions on nodes                                                                                                                                 |
| `src/components/maps/`                 | The views of the map of the cluster                                                                                                                                                 |
| `src/components/news/`                 | What is new since the last visit: the counter, the banner and the top of the bell's panel, all on `useNews`                                                                         |
| `src/components/probes/`               | "Add a probe" and "Test a probe"                                                                                                                                                    |
| `src/components/table/`                | The design that the tables share: `AppTable`, the common cells, and the widths where columns leave                                                                                  |

## The store's rules: `src/store/`

Plain TypeScript, which the simulator and the server both call. The rules are in `checks.ts`, `claims.ts`, `plans.ts`, `board.ts`, `reads.ts`, `firstSeen.ts`, `roles.ts`, `entries.ts`, `removal.ts` and `errors.ts`.

`src/store/operations.ts` types the operations. `src/store/contract.ts` tests them, and runs three ways: on the simulated store (`src/sim/store.test.ts`), then over HTTP on SQLite (`server/http/store.test.ts`) and on PostgreSQL (`server/db/pg/contract.pg.ts`).

## The simulator: `src/sim/`

| File                                                                 | What it holds                                                                                                            |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `src/sim/world.ts`                                                   | The world, its scheduler, and `createWorld`                                                                              |
| `src/sim/index.ts`                                                   | `createSimulatorSource`, the `DataSource` of the demo, and the only real clock                                           |
| `src/sim/drive.ts`                                                   | How the clock catches up, for the browser and for the lab's site                                                         |
| `src/sim/steps.ts`                                                   | The steps of a tick. Their order is part of the seed                                                                     |
| `src/sim/supervision.ts`, `src/sim/operation.ts`, `src/sim/slurm.ts` | One file for each pack                                                                                                   |
| `src/sim/alerts.ts`                                                  | The alerts and the silences                                                                                              |
| `src/sim/rules.ts`                                                   | The alert rules of the demo, and which hosts they cover                                                                  |
| `src/sim/metrics.ts`                                                 | The series                                                                                                               |
| `src/sim/promEval.ts`                                                | What the demo's Prometheus answers to the query of a probe, or to one tried in "Add a probe", now and over the last days |
| `src/sim/probeTest.ts`                                               | One probe run once, which leaves no trace                                                                                |
| `src/sim/logs.ts`, `src/sim/jobs.ts`                                 | The log lines, and the jobs of the packs with their `AUDIT` lines                                                        |
| `src/sim/bbui.ts`                                                    | The records of the store in the world                                                                                    |
| `src/sim/store.ts`                                                   | The operations of the store on the world, for one user (`simStore`)                                                      |
| `src/sim/planner.ts`                                                 | The planned maintenances                                                                                                 |
| `src/sim/scenarios.ts`, `src/sim/director.ts`                        | The scenarios, and the Director that plays them                                                                          |
| `src/sim/portraits/`                                                 | The portraits of the demo's accounts                                                                                     |
| `src/sim/serialize/`                                                 | Writes the world in the real formats, with or without what BBUI proposes to the packs (`src/sim/serialize/proposed.ts`)  |

## The server: `server/`

The Node server of the image: its settings, `config.json`, the pages and the metrics. `server/bbui.ts` is the `bbui` command, bundled to `dist-server/bbui.js`.

| Folder or file                                    | What it holds                                                                                                                                                                        |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `server/auth/`                                    | The login of the packs: the files of users, the Werkzeug hashes, the levels, the 401, 403 and 415 answers, and the format of the `AUDIT` line. The lab's site and live mode share it |
| `server/auth/audit.ts`                            | The `AUDIT` line. The simulator imports it too, in the browser, so it loads no Node module                                                                                           |
| `server/auth/login.ts`, `server/auth/failures.ts` | The cache of the logins, and the limit of the failed ones, for live mode alone. The lab's site has neither: it plays the packs of `bluebanquise`, which have none                    |
| `server/main.ts`, `server/settings.ts`            | The start of the server, and its settings                                                                                                                                            |
| `server/http/live.ts`                             | The handler of live mode                                                                                                                                                             |
| `server/http/api.ts`                              | The routes of the API                                                                                                                                                                |
| `server/http/client.ts`                           | Which client a failed login counts for, behind the proxy                                                                                                                             |
| `server/relay/paths.ts`                           | Every path that the relay opens, with its level                                                                                                                                      |
| `server/relay/relay.ts`                           | Asks the tools                                                                                                                                                                       |
| `server/relay/slurmrestd.ts`                      | Holds the token, cuts the jobs down to the fields that the pages read (`JOB_FIELDS`, in `src/data/normalize/slurmrestd.ts`), and keeps the answer that the readers share             |
| `server/relay/silences.ts`                        | Cuts the silences for who reads no text                                                                                                                                              |
| `server/db/database.ts`                           | What both engines give. Only live mode has a database                                                                                                                                |
| `server/db/sqlite.ts`, `server/db/postgres.ts`    | What differs between them                                                                                                                                                            |
| `server/db/migrations.ts`                         | Runs the files of `server/db/migrations/`                                                                                                                                            |
| `server/db/repository.ts`                         | The queries, whose SQL runs as it is on both engines                                                                                                                                 |
| `server/store/store.ts`                           | The rules of `src/store/` on the rows of the database                                                                                                                                |
| `server/store/inventory.ts`                       | The hosts that a write may name, from the federator's list                                                                                                                           |
| `server/testing/store.ts`                         | Starts the whole on a new database, for the contract suite                                                                                                                           |
| `server/testing/packs.ts`                         | Plays the packs on a simulated world, for that suite and for the tests of the worker                                                                                                 |

### The worker: `server/worker/`

It ends the claims whose nodes are back, and runs the planned maintenances. [A worker for what nobody asks for](architecture.md#a-worker-for-what-nobody-asks-for) says how.

| File                         | What it holds                                    |
| ---------------------------- | ------------------------------------------------ |
| `server/worker/site.ts`      | The whole worker, from the settings              |
| `server/worker/worker.ts`    | Its tick                                         |
| `server/worker/lease.ts`     | One server for each database                     |
| `server/worker/packs.ts`     | The packs, asked with the account `bbui`         |
| `server/worker/reads.ts`     | A round of reads, through `src/data/normalize/`  |
| `server/worker/claims.ts`    | The step of the claims                           |
| `server/worker/slurmSeen.ts` | Keeps when Slurm's pack last answered            |
| `server/worker/firstSeen.ts` | Keeps when a failure with no date was first seen |

The rules of the plans are in `src/store/plans.ts`. What runs them:

| File                           | What it holds                                                                     |
| ------------------------------ | --------------------------------------------------------------------------------- |
| `server/worker/plans.ts`       | The step of the plans, with their drain and their start                           |
| `server/worker/missed.ts`      | A plan that did not start in time                                                 |
| `server/worker/return.ts`      | The order of a return                                                             |
| `server/worker/back.ts`        | What becomes of each node of a return, its row and its entries                    |
| `server/worker/probes.ts`      | The probes of a return                                                            |
| `server/worker/under.ts`       | A step under way, and what the store keeps of it                                  |
| `server/worker/steps.ts`       | What all the steps share: the writes of the leader, the silences, the audit lines |
| `server/worker/words.ts`       | What a pack says, cleaned and cut for an entry                                    |
| `server/worker/calls.ts`       | What is asked of the packs                                                        |
| `server/worker/nodes.ts`       | What the packs say of the nodes, and which packs the plan needs                   |
| `server/worker/supervision.ts` | One host in Supervision, and whether its checks pass                              |
| `server/worker/silent.ts`      | No answer, and why                                                                |

## The lab: `lab/`

[The lab](lab.md) says how to use it.

| Folder or file                                                    | What it holds                                                                                                                                            |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lab/lab.sh`                                                      | What the `lab-*` targets run                                                                                                                             |
| `lab/compose.yml`, `lab/compose.demo.yml`, `lab/compose.test.yml` | The stack. Its service `bbui` is the image in live mode, and `browser` runs Playwright                                                                   |
| `lab/site/`                                                       | The Node process that plays the packs, the federator, slurmrestd and the exporters on the simulator. It also serves the control API and the health check |
| `lab/site/control/`                                               | The control page: plain JavaScript modules, with no build step                                                                                           |
| `lab/config/apache/`, `lab/config/loki.yml`                       | The configuration of Apache and of Loki                                                                                                                  |
| `lab/config/bbui/`                                                | The template of BBUI's `config.json`                                                                                                                     |
| `lab/config/grafana/`                                             | The data sources of Grafana                                                                                                                              |
| `lab/config/rules/prod/`                                          | The production rules, copied. Its `SOURCE.md` says where from                                                                                            |
| `lab/config/demo.yml`                                             | The lab's own alerts, with short delays                                                                                                                  |
| `lab/reference/`                                                  | The reference configuration of the site                                                                                                                  |
| `lab/render/`                                                     | The code behind `make lab-render`                                                                                                                        |
| `lab/users/`                                                      | The accounts, the password of the account `bbui`, and the token of slurmrestd                                                                            |
| `lab/tests/`                                                      | The tests of the lab: those in a browser in `lab/tests/browser/`, those of `make lab-test-slow` in `lab/tests/slow/`                                     |

### The comparison with the real packs: `lab/packs/`

It compares the lab with the federator, Supervision, Operation and Slurm. [The real packs](real-packs.md) says how to run it and read it.

| Folder or file                              | What it holds                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| `lab/packs/packs.sh`                        | Runs it, and names the commits of the packs                                     |
| `lab/packs/image/`, `lab/packs/node/`       | The images of the packs and of the nodes                                        |
| `lab/packs/node/bmc.py`                     | The BMC of a node                                                               |
| `lab/packs/image/slurm/lab-slurm`           | The stand-in for the commands of Slurm                                          |
| `lab/packs/registry.ts`, `lab/packs/cases/` | The packs compared, and the cases of each                                       |
| `lab/packs/rule.ts`                         | The check of the rule that `src/data/rules.ts` copies from the federator's page |
| `lab/packs/exceptions.ts`                   | The reason of each difference that stays                                        |
| `lab/packs/recorded/`                       | The run that `make check` compares                                              |

Node runs the TypeScript of `lab/packs/` as it is. So its relative imports end in `.ts`, and it imports nothing from `src/` or `server/`. Only `lab/packs/rule.test.ts` does.

## The tests: `tests/`

The unit tests are beside the code they test. [Tests](tests.md) says which to run.

| Folder or file                     | What it holds                                                                                                                                                                                                                                               |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/e2e/`                       | The tests in a browser, with Playwright. `tests/e2e/axe.ts` is the accessibility scan, with no exception                                                                                                                                                    |
| `tests/e2e/drawer-frame.spec.ts`   | What every drawer shares: its slide, its foot, and what it leaves in sight. A new drawer has its line in `DRAWERS`                                                                                                                                          |
| `tests/make/`                      | `make test-make`: shell checks of the `Makefile`, its scripts, the lock and the steps of the CI, most of them with a stand-in for `docker`                                                                                                                  |
| `tests/docs/`                      | `make test-docs` (`tests/docs/docs.mjs`), and what `make docs` checks of the site it built (`tests/docs/site.sh`)                                                                                                                                           |
| `tests/build/`                     | `make test-build`, on `dist/`: the size of the chunks, the icon set loaded on demand, no simulator, no login page nor portraits of the demo and no "Not connected yet" on a live site, and the licenses of what is bundled, which `vite.licenses.ts` writes |
| `tests/screens/`                   | `make test-screens`: the pages it pictures (`tests/screens/screens.spec.ts`), its configuration and its script                                                                                                                                              |
| `tests/pictures/`                  | `make docs-pictures`. `tests/pictures/pictures.spec.ts` lists the pictures of this wiki, each with what it must show                                                                                                                                        |
| `tests/pages/`                     | `make docs-demo`: the script that puts the demo beside the wiki, what it adds to its page, and its tests in a browser                                                                                                                                       |
| `tests/speed/`                     | `make measure-speed`: the stand-in for a site, what each part measures, and the table it prints                                                                                                                                                             |
| `tests/pg.sh`, `tests/postgres.sh` | `make test-pg`                                                                                                                                                                                                                                              |
| `tests/e2e-lock.sh`                | The machine lock                                                                                                                                                                                                                                            |
| `tests/still.ts`                   | Stops what makes two pictures of one page differ, for the screens and the pictures                                                                                                                                                                          |
| `tests/runtime.sh`                 | Starts the image and Playwright in front of it, for the screens, the pictures, the demo beside the wiki and the speed                                                                                                                                       |
| `tests/workers.ts`                 | How many browsers Playwright starts                                                                                                                                                                                                                         |
| `tests/teardown.sh`                | Removes the containers of a run that is stopped. The scripts that start them source it                                                                                                                                                                      |

## The image and the CI

| Folder or file                  | What it holds                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------- |
| `Dockerfile`                    | The image that users get                                                          |
| `docker/`                       | The development image, the template of `config.json`, and the checks of the image |
| `.github/workflows/ci.yml`      | The tests, and `CI`, their one result. Markdown alone skips the tests             |
| `.github/workflows/wiki.yml`    | The checks of the Markdown, on every pull request                                 |
| `.github/workflows/release.yml` | Publishes the image of a tag                                                      |
| `.github/workflows/docs.yml`    | Publishes this wiki and the demo online                                           |

## This wiki

`wiki/` has one folder for each part. [This wiki](tests.md#this-wiki) says how to build it and add a page.

| Folder or file                              | What it holds                                                                                 |
| ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `zensical.toml`                             | The configuration of the site and its menu, where every page has its line                     |
| `wiki/stylesheets/look.css`                 | The look of the application: its colors, its frame, and its fonts, which are in `wiki/fonts/` |
| `wiki/stylesheets/home.css`                 | The first page                                                                                |
| `wiki/javascripts/`                         | The button for the whole window, and what a keyboard needs                                    |
| `wiki/images/shots/`, `wiki/images/readme/` | The pictures, which git ignores: the CI takes them again for each build of the site           |
| `includes/acronyms.md`                      | Explains the acronyms, on every page                                                          |
| `overrides/`                                | What replaces parts of the theme                                                              |

`overrides/` does this:

- It replaces the part of the theme that asks GitHub for the figures of the repository, from the reader's browser.
- It names the path at the top of a page apart from the menu.
- It loads each picture only when the reader gets near it.
- It applies the reader's width before the first paint.
- It sends an address of the demo online to the demo (`overrides/404.html`), because GitHub Pages has one 404 page for the whole site.

`make docs` fails without the first three.
