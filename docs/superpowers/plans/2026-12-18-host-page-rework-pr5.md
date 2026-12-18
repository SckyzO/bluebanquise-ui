# Host page rework, PR 5: sections as sub-pages, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the host page's tabs with sub-pages, `/hosts/<n>/<section>`, under a layout route that keeps the host's run, dialogs and pause across sections, with a row of section links and, last, the compact header with the Next line.

**Architecture:** Four tasks:
- **The routes** (Task 1). `hosts/:name` becomes a layout route. `src/pages/Host.tsx` stays the layout: it holds the run, the dialogs, `paused` and the header, then the links row and an `<Outlet/>`. The section's panel is rendered by `SectionPage`. Old `?tab=` URLs and unknown sections are redirected.
- **The focus** (Task 2). The links row carries `data-keep-focus`, so the app's route focus leaves a section change to the layout.
- **The links into the host** (Task 3). They take the new form, and the e2e moves to the sub-page URLs.
- **The compact header** (Task 4, gated on 3b). The Next line moves into it.

**Tech Stack:** React 19, React Router 7 (data router, `useOutletContext`, `Navigate`, `useMatch`), TypeScript, Cosmos 0.14 (`Link`, `Badge`, `Breadcrumb`), lucide-react, Vitest + RTL, Playwright. Containers only.

**Spec:** `docs/superpowers/specs/2026-12-18-host-page-rework-design.md`, §1, §3 (the compact header, the Next line, the links row), §9, §10 (an unknown host), and Delivery item 5.

## Global Constraints

- **Containers only:** `make …` and `./devctl run …`. Never pnpm or node on the host, and never port 8080.
- **Commits:**
  - Conventional Commits, in English;
  - the message is written to a file, then `git commit -F`;
  - never amend, rebase, reset or stash;
  - no trailer, and no mention of any tool or assistant.
- **Tests and code:** a bug fix comes with a test that fails first, and no dead code. Copy in the UI is English, plain and short.
- **Owned elsewhere:**
  - **`HostPageHeader.tsx` and its test belong to 3b.**
    - Tasks 1 to 3 do not touch them.
    - Task 4 changes only what the compact header needs.
    - The diff goes to the Bluebanquise UI session before any push (Delivery).
  - **`src/app/routes.tsx`:** only the `hosts/:name` entry changes. `hosts_oldpage/:name` stays as it is. Another branch adds `/profile` and `/settings`: whoever merges second integrates.
  - **`src/app/routeFocus.ts`:** one change, `export` on `scrollToTop` (Task 2). The same other branch may touch it.
  - **`src/components/actions/**`** is Operations' 10.4 folder. Only `ResultView.tsx:105` changes: `useMatch('/hosts/:name/*')`. Its test lives in `Host.test.tsx`, since the actions fixture has no URL.
  - **`server/**`:** no change. The server's owner confirmed that every path outside `/config.json`, `/assets/…` and `dist/` gets `index.html`. The plan only adds the `GET /hosts/c017/probes` assertion to `serving.spec.ts`.
- **Shared files.** Keep each change minimal and local; the second to merge integrates.
  - `Host.tsx`, `Host.test.tsx`, `HostPageHeader.test.tsx`: with 3b and 10.4;
  - `OverviewTab.tsx` and `tests/e2e/host-page.spec.ts`: with 3b;
  - `tests/e2e/focus.spec.ts`, `ResultView.tsx` and its test: with 10.4. This plan leaves `focus.spec.ts` alone;
  - `README.md` and `docs/cosmos-ports.md`: with everyone.
- **Operations' 10.4 silences read** (`selectSilences`, then `menuItems(..., snapshot.silences)`): if it is on main when a task runs, it stays in `Host.tsx`'s `HostPage`, which is the layout now, with no `silences: []` default (ruling D3). The Alertmanager group (`Silence…`, `Expire silence…`) stays in the header's Actions menu on every section.
- **Unchanged:** `TAKE_OUT_STEPS`, `productionOf`, `toHandle` and the step rules. The card's accent stays `warning`: 3b wires the verdict.
- **The sections**, in this order, with these labels: `overview` Overview, `probes` Probes, `metrics` Metrics, `jobs` Jobs, `journal` Journal, `logs` Logs, `console` Console, `inventory` Inventory. The Overview is `/hosts/<n>`. Each other section is `/hosts/<n>/<id>`.
- **Old URLs** (only on `/hosts/<n>` with a `tab` parameter):
  - `events` goes to `journal`, `overview` and any unknown value to the index, and a known id to its sub-page;
  - `tab` is dropped, every other parameter (`range`, `director`) and the hash are kept;
  - the URL is **replaced**.
- **Unknown sections.** An unknown segment (`/hosts/c017/nope`, `/hosts/c017/overview`, `/hosts/c017/logs/x`) **replaces** the URL with `/hosts/<n>`, keeping the search and the hash.
- **Section links**, in the row and in the cards:
  - they keep every parameter;
  - a plain click **pushes**, so Back works (N6);
  - a ctrl-click or a middle click is left to the browser.
- **The title** (the route's `RouteHandle`, which the Topbar shows): `c017` on the Overview, `c017 · Logs` on a sub-page. That is a middle dot (U+00B7) with a space on each side. The app sets no `document.title`, and this PR does not start to.
- **The links row's place:** under the header and the Next line, on every section, the Overview included (§3). §6 puts it after the tiles on the Overview; PR 6 settles that.
- **The links row:**
  - a `nav` named `Host sections`, with one link per section; the current one has `aria-current="page"`;
  - each link's name:
    - `Probes: 1 of 9 failed` while a check fails, `Probes` otherwise;
    - `Jobs: 3 running`, even at 0, as today;
    - `Journal: 2 in 24 h` while the last 24 h hold lines, `Journal` otherwise;
    - the label alone for the others.
- **NextLine** stays where PR 4 put it, between the header and the links row, with PR 4's rules, until Task 4:
  - not on the Overview while the card shows;
  - on another section while the host is out or a run has a view;
  - on the Overview only when the card is absent and a run has a view (a take-out started in production).
  - There is one live `RunLine` per screen.
- **Task 4's gate.** It starts only once 3b is on main and main has been merged into this branch with a merge commit. It builds on 3b's header as merged, not on today's file.
- **Out of scope:** PR 6 (the Overview layout, §6, the 390 px card stacking), and 3b's verdict, title row, `why` line, Open in and verdict colour setting.

## Review Focus

1. **A run and a dialog across sections.** A run started on the Overview is followed from the Logs row link through `NextLine`, which has Stop. Back to the Overview, the card holds the run's line, with one live region on the screen. A dialog open when Back changes the section stays open. Pinned in Task 1.
2. **An old bookmark.** `/hosts/c017?tab=probes&range=6h` lands on `/hosts/c017/probes?range=6h`, and one Back leaves the host. The hash survives the redirect: `?tab=overview#back-to-production` still focuses the card's heading. Pinned in Task 1.
3. **Focus, with the app's route focus on.** A section link, a card link, Back and Forward all leave the focus on the row's current link, never on the `h1`, and scroll to the top. Another host still focuses its `h1`. Pinned in Task 2.
4. **Under the base path.** `/webui/bbui/hosts/c017/logs` loads, reloads and keeps the base when a section link is clicked. Pinned in Task 3 (`base-path.spec.ts`).
5. **At 390 px.** The links row scrolls inside itself, and no section makes the page scroll sideways. Pinned in Task 1 (`host-page.spec.ts`, `phone.spec.ts`).

---

### Task 1: The sections are routes

**Files:**
- Rename with `git mv`, then rewrite:
  - `src/pages/host/tabs.ts` → `sections.ts`, and `tabs.test.ts` → `sections.test.ts`;
  - `src/pages/host/TabLink.tsx` → `SectionLink.tsx`, and `TabLink.test.tsx` → `SectionLink.test.tsx`.
  - `hostTabOf`, `withTab` and `HostTab` go: they lose their last importers.
- Create:
  - `src/app/hostRoute.tsx`;
  - `src/pages/host/SectionPage.tsx`;
  - `src/pages/host/SectionLinks.tsx` and `SectionLinks.test.tsx`.
- Modify:
  - `src/app/routes.tsx`, whose `hosts/:name` entry becomes `hostRoute`;
  - `src/pages/Host.tsx`: `Tabs` and the `focusTo`/`onTab`/`toSteps` code go;
  - `src/data/hostJournal.ts` and its test, for `lastDay`.
- Modify the card links: `OverviewTab.tsx`, which loses `onTab`, and `ProbesSummary.tsx`, `MetricTiles.tsx`, `JobsCard.tsx`, `LatestLogs.tsx`, `JournalCard.tsx`, `IdentityCard.tsx` and `NextLine.tsx`. Each drops `onTab`/`onSteps` and uses `SectionLink`.
  - The card links' words drop "tab": `Metrics`, `Jobs`, `Logs` (spec §6's words).
  - `All 9`, `All` (`aria-label="All journal lines"`) and `Differs: N finding(s)` stay.
- Tests: `src/pages/Host.test.tsx`, `NextLine.test.tsx`, `OverviewLeft.test.tsx`, `OverviewRight.test.tsx`, `src/app/App.test.tsx:51`.
  - The card tests' `render` wrapper becomes `<MemoryRouter initialEntries={['/hosts/c017']}>`.
- e2e:
  - `tests/e2e/host-page.spec.ts`:
    - the `tab()` helper becomes a link of the `Host sections` nav, `aria-selected` becomes `aria-current="page"`, and `getByRole('tabpanel')` becomes `[data-host-section="overview"]`;
    - the 390 px test clicks each of the row's links. The row may scroll sideways inside itself, but neither `html` nor `main` nor any of its ancestors ever does;
  - `tests/e2e/layout.spec.ts:328`, the Metrics link;
  - `tests/e2e/phone.spec.ts`: `isScroller` accepts `nav[aria-label="Host sections"]` when its `overflow-x` is `auto`, the doc comment says five kinds, and a page `{ name: 'host-logs', url: '/hosts/c017/logs', ready: heading('c017') }` is added.
- Docs:
  - `README.md:19-22`: "eight sections, each at its own URL"; old `?tab=` links still land on their section;
  - `docs/cosmos-ports.md`: a row for the links row (a `nav` of Cosmos `Link`s with `aria-current` and count pills; `Tabs` are for panels, not routes). Line 71's "above the tabs" becomes "above the section links".

**Interfaces:**
- Produces, in `src/pages/host/sections.ts`:
  - `HOST_SECTIONS` (the 8 ids, in order) and `type HostSection`;
  - `SECTION_LABELS: Record<HostSection, string>`;
  - `sectionOf(rest: string | undefined): HostSection | null`:
    - `undefined` or `''` gives `'overview'`;
    - a sub-page id gives itself;
    - anything else gives `null`, `'overview'` included.
  - `sectionOfTab(tab: string): HostSection`;
  - `sectionPath(name: string, section: HostSection): string`;
  - `sectionHref(name: string, section: HostSection, params: URLSearchParams, hash?: string): string`, the path, then `?search` when not empty, then `#hash`;
  - `redirectOf(name: string, rest: string | undefined, params: URLSearchParams): { pathname: string; search: string } | null`, where `search` is `''` or starts with `?`;
  - `sectionTitle(name: string, rest: string | undefined): string`.
- `SectionLink({ section, hash?, ...LinkProps without href })`:
  - it reads the host from `useMatch('/hosts/:name/*')`, and throws outside a host page;
  - it reads the parameters from `useSearchParams()`;
  - it keeps TabLink's look: 12 px and a trailing arrow, unless a child brings its own icon;
  - it has no `onClick` of its own: the router's `Link` handles plain and modified clicks.
- `SectionLinks({ current, failed, total, running, journal, ref? })`:
  - `failed` and `total` are the probes; `journal` is the count of the Journal's lines in the last 24 h; `ref` goes on the `nav`;
  - each link is a `SectionLink` with a lucide icon: `LayoutGrid`, `Shield`, `ChartLine`, `Briefcase`, `HistoryIcon`, `FileText`, `Terminal`, `IdCard`;
  - a count is a pill, `aria-hidden`, followed by sr-only words, as today's `Count` does;
  - Probes' pill is in danger colours;
  - the look is N6's: a bordered strip, the active link in the brand tint, and `overflow-x-auto`, so the row scrolls inside itself.
- `SectionPage()`:
  - it reads `useOutletContext<HostOutlet>()` and renders the section's panel, as today's `Tabs.Panel`s do;
  - `HostOutlet = { section, input, logs, jobs, actions, paused, onLogbook, todo }`, with `jobs` the running jobs, `actions` the host's `ActionJob[]`, and `todo` the card node or `undefined`.
- `hostRoute: RouteObject`:
  - `path: 'hosts/:name'`, element `<RequireOperator what="Host pages"><Host /></RequireOperator>`;
  - children: `{ index: true }` and `{ path: '*' }`, both with element `<SectionPage />`;
  - each child has a `RouteHandle` whose title is `sectionTitle(params.name ?? '', params['*'])`.
- `lastDay(lines: JournalLine[], now: number): JournalLine[]` in `hostJournal.ts`; `cardLines` becomes `lastDay(...).slice(0, JOURNAL_CARD_MAX)`.
- **The layout, in `Host.tsx`.**
  - `Host()` reads `name` and `'*'` from `useParams()`; the parent sees its child's splat.
  - It returns `<Navigate replace to={{ ...redirectOf(…), hash }} />` when there is a target. Otherwise it returns the `EmptyState` `No host named <n>` for an unknown host (no row, no outlet), else `<HostPage key={name} detail section />`.
  - `HostPage` renders, in order: the header, `NextLine` (PR 4's rules, `tab` read as `section`), `<SectionLinks ref={row}>`, then `<div data-host-section={section}><Outlet context={…} /></div>`, then the dialogs.
- **Focus on a change of section within the host**, in a `HostPage` effect keyed on `section`, not on mount:
  - on the Overview with the hash `#back-to-production` and the host out: `focusHeading(cardHeading.current)`;
  - else: the row's `[aria-current="page"]` link takes the focus.
  - The hash at load counts only when the page loads on the Overview. Today's `hashAtLoad` gains `section === 'overview'` at the first render.
  - Produces for Task 2: `row: RefObject<HTMLElement | null>` and that effect.

- [ ] **Step 1: Write the failing tests**

`sections.test.ts`:
- `HOST_SECTIONS` and `SECTION_LABELS` in the order above;
- `sectionOf(undefined)` and `sectionOf('')` give `'overview'`, `sectionOf('logs')` gives `'logs'`, and `'overview'`, `'events'`, `'nope'` and `'logs/x'` give `null`;
- `sectionOfTab`: `'events'` gives `'journal'`, `'nope'` and `'overview'` give `'overview'`, and each sub-page id gives itself;
- `redirectOf('c017', undefined, P('tab=events&range=6h&director=1'))` is `{ pathname: '/hosts/c017/journal', search: '?range=6h&director=1' }`;
- `P('tab=overview&range=6h')` gives `/hosts/c017` and `?range=6h`;
- `P('tab=nope')` gives `/hosts/c017` and `''`;
- `redirectOf('g042', undefined, P('tab=inventory&director=1'))` gives `/hosts/g042/inventory` and `?director=1`;
- `redirectOf('c017', 'nope', P('range=6h'))` gives `/hosts/c017` and `?range=6h`; `'overview'` and `'logs/x'` do the same;
- `redirectOf('c017', 'logs', P('tab=probes'))` and `redirectOf('c017', undefined, P('range=6h'))` give `null`;
- `sectionHref('c017', 'logs', P('range=6h'))` is `/hosts/c017/logs?range=6h`, and `sectionHref('c017', 'overview', P('range=6h'), 'back-to-production')` is `/hosts/c017?range=6h#back-to-production`;
- `sectionTitle('c017', undefined)` is `c017`, `sectionTitle('c017', 'logs')` is `c017 · Logs`, and `sectionTitle('c017', 'nope')` is `c017`.

`SectionLink.test.tsx`, ported, in a `MemoryRouter` at `/hosts/c017/logs?range=6h`:
- the arrow is not part of the name;
- an icon child gets no arrow;
- `section="probes"` has `href="/hosts/c017/probes?range=6h"`.

`SectionLinks.test.tsx`:
- 8 links, in order, in `nav` `Host sections`, with `aria-current="page"` on `current` only;
- `failed=1 total=9`: `Probes: 1 of 9 failed`, with the pill `1/9`; `failed=0`: `Probes`;
- `running=0`: `Jobs: 0 running`;
- `journal=2`: `Journal: 2 in 24 h`; `journal=0`: `Journal`.

`hostJournal.test.ts`: `lastDay` keeps the line at exactly `now − 24 h` and has no cap of 8.

`Host.test.tsx`. Its `mount` renders `useRoutes([{ path: '/hosts', element: <p>Hosts list</p> }, hostRoute])` in place of its `<Routes>`. Then the tab tests become:
- **The row:** on c017, order and counts, with Journal's name from `lastDay(journalOf(input), now).length`; on g042, Jobs; on c001, Probes alone.
- **Each sub-page renders at its URL:** for each of the 7, its link is `aria-current`, and its panel's landmark shows (Probes' group `Probes`, Journal's region `Actions`, …). `/hosts/c017` shows the region `Systems`.
- **The redirects:**
  - `/hosts/c017?tab=probes&range=6h` gives `at()` `/hosts/c017/probes?range=6h` and `how()` `REPLACE`, and Back gives `/hosts`;
  - `?tab=events&range=6h` gives `/journal?range=6h`;
  - `/hosts/c017/nope?range=6h` gives `/hosts/c017?range=6h`;
  - `/hosts/c017?tab=overview#back-to-production` focuses the heading `Back to production`.
- **An unknown host:** `/hosts/nope/logs` shows `No host named nope`, and no `Host sections`.
- **The links:**
  - a row link pushes: from `/hosts/c017?range=6h`, Logs gives `/hosts/c017/logs?range=6h` with `PUSH`, and Back gives `/hosts/c017?range=6h`;
  - All 9, Metrics, Jobs, Logs, All journal lines and the drift row each give their sub-page's URL, and the row's matching link has the focus (port of today's "…focus its trigger");
  - the hrefs keep `range=6h`; a ctrl-click is not prevented and does not navigate;
  - "Back to production on Overview" has `href` `/hosts/c017?range=6h#back-to-production` from `/hosts/c017/logs?range=6h`. A click gives `at()` `/hosts/c017?range=6h`, the card's heading has the focus, and there is no `[data-next-line]`.
- **The Next line on every sub-page** while c017 is out (port of the band test). The tab-order test reads the row's current link at the end.
- **The ports:** every other `?tab=<s>` mount becomes `/hosts/<n>/<s>`. `/hosts/c017/logs#back-to-production` leaves the focus on the body, as `?tab=logs#…` did.
- **The run:** the "run survives a tab switch" and "run ends on Stop" tests switch with the row. Add: open `Drain…` on Logs, click `Back` (to `/hosts/c017`), and the dialog is still open.
- **The Actions menu** on `/hosts/c017/logs` lists the same `menuitem` names as on `/hosts/c017`.

`App.test.tsx`:
- `/hosts/c017` has the link `Overview` with `aria-current="page"`, and the banner reads `c017`;
- `/hosts/c017/logs` has the banner `c017 · Logs`.

`NextLine.test.tsx`: mounted at `/hosts/c017/logs?range=6h`, the link's `href` is `/hosts/c017?range=6h#back-to-production`. The `onSteps` test goes.

- [ ] **Step 2: Run them, and check that they fail**

Run: `./devctl run pnpm exec vitest run src/pages/host/sections.test.ts src/pages/host/SectionLink.test.tsx src/pages/host/SectionLinks.test.tsx src/data/hostJournal.test.ts src/pages/Host.test.tsx src/app/App.test.tsx src/pages/host/NextLine.test.tsx`
Expected: FAIL. The modules are missing, and the page still has tabs.

- [ ] **Step 3: Implement** the Interfaces above, then the e2e edits and the docs listed in Files.

- [ ] **Step 4: Run** the same files, then `make check`, then `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make test-e2e`.
Expected: PASS. Rerun a load timeout once, and remove a root-owned `test-results/` afterwards if needed. In a real browser the `h1` still takes the focus after a section link: Task 2 fixes that, so no e2e asserts it yet.

- [ ] **Step 5: Commit.** The message is `feat(host): sections as sub-pages, with a row of section links`. Its body says that old `?tab=` URLs redirect.

### Task 2: Focus and scroll on a change of section (§9)

**Files:**
- Modify:
  - `src/pages/host/SectionLinks.tsx`: `data-keep-focus=""` on the `nav`;
  - `src/app/routeFocus.ts`: `export function scrollToTop`, and nothing else;
  - `src/pages/Host.tsx`: the section effect scrolls first.
- Tests: `src/pages/Host.test.tsx` (with `routeFocus: true`) and `tests/e2e/host-page.spec.ts`.

**Interfaces:**
- Consumes: Task 1's `row` and its section effect.
- The effect now:
  - calls `scrollToTop(main)` when `document.querySelector('main')` is not null;
  - then focuses the row's current link with `{ preventScroll: true }`, or the card's heading (`focusHeading`, which brings it into view).
- The route focus then finds the focus inside `[data-keep-focus]` (or in the hash target) and leaves it, the scroll too.

- [ ] **Step 1: Write the failing tests**

In `Host.test.tsx`, with `routeFocus: true` and two `requestAnimationFrame` waits, as in the `#back-to-production` test:
- **From a card link:** on `/hosts/c017` with `main.scrollTop = 300`, a click on `All 9` puts the focus on the row's `Probes` link, not the `h1`, and `main.scrollTop` is 0.
- **From the row:** a click on `Logs` gives the same, on `Logs`.
- **Back and Forward** between `/hosts/c017` and `/hosts/c017/logs` leave the focus on the row's current link.
- **Another host:** `Open c018` focuses the `h1` `c018`.
- **The Next line's link**, from `/hosts/c017/logs`: the card's heading keeps the focus after the frames.

In `host-page.spec.ts`:
- the "All 9" test adds `toBeFocused()` on the row's Probes link, and the `h1` is in the viewport;
- Back puts the Overview link in focus;
- a `Control+click` on `Logs` opens a new page (`context.waitForEvent('page')`), while this one stays on `/hosts/c017`.

- [ ] **Step 2: Run, and check that they fail.** Run: `./devctl run pnpm exec vitest run src/pages/Host.test.tsx`. Expected: FAIL, because the route focus moves the focus to the `h1`.

- [ ] **Step 3: Implement** the Interfaces.

- [ ] **Step 4: Run** `make check`, then the e2e with the lock. Expected: PASS.

- [ ] **Step 5: Commit.** The message is `feat(host): keep the focus on the section links when the section changes`.

### Task 3: The links into a host, and the e2e on sub-page URLs

**Files:**
- Modify:
  - `src/pages/operations/JournalTab.tsx:333`: `nodeHref` gives `/hosts/<h>/journal`;
  - `JournalTab.test.tsx:118-130`: the hrefs, and the test's name says "its Journal".
- Modify:
  - `src/components/actions/ResultView.tsx:105`: `useMatch('/hosts/:name/*')`. The comment says "whatever its section";
  - `src/pages/Host.test.tsx`: the c330 "no Open c330" test runs at `/hosts/c330` and at `/hosts/c330/logs`.
- Modify `src/app/DirectorHost.tsx`, `onView`:
  - a bare host view `/hosts/<n>` counts as shown on any `/hosts/<n>/<section>`, so the Director keeps the section, as it kept the tab;
  - other views are unchanged: `/hosts` is not shown on `/hosts/c017`.
  - Also `DirectorHost.test.tsx:158-170`.
- e2e, still with no new server code:
  - `tests/e2e/cards.spec.ts:45,92`, `roles.spec.ts:47` and `layout.spec.ts:533` go to `/hosts/<n>/probes` or `/journal`;
  - `host-page.spec.ts`'s `?tab=events` test stays the one e2e of an old URL. It asserts `toHaveURL(/\/hosts\/c001\/journal$/)` and Journal's `aria-current`;
  - `serving.spec.ts` and `base-path.spec.ts`, below.

**Interfaces:**
- Consumes: Task 1's routes.
- Produces nothing new.

- [ ] **Step 1: Write the failing tests**
- `JournalTab.test.tsx`: `login3` and `c145` link to `/hosts/login3/journal` and `/hosts/c145/journal`.
- `Host.test.tsx`: at `/hosts/c330/logs`, the failed Power reset shows no `Open c330`. It fails today: the match is exact.
- `DirectorHost.test.tsx`: from `/hosts/g042/inventory?director=1`, steps 1 and 2 leave `where` at `/hosts/g042/inventory?director=1`. Step 3 goes to `/`, and step 4 to `/hosts/g042`.
- `serving.spec.ts`: a second request in "a client-side route falls back to the app page", `GET /hosts/c017/probes`, with status 200, `cache-control: no-cache` and `<div id="root">`.
- `base-path.spec.ts`, in a new test:
  - `${baseUrl}hosts/c017/logs` shows the `h1`, with Logs `aria-current`;
  - a click on `Probes` gives `toHaveURL(/\/webui\/bbui\/hosts\/c017\/probes(\?|$)/)`;
  - a reload keeps it.

- [ ] **Step 2: Run the unit tests, and check that they fail.**
Run: `./devctl run pnpm exec vitest run src/pages/operations/JournalTab.test.tsx src/pages/Host.test.tsx src/app/DirectorHost.test.tsx`
Expected: FAIL. The hrefs, `Open c330` and the Director's navigation are wrong.

- [ ] **Step 3: Implement**, and move the e2e URLs.

- [ ] **Step 4: Run** `make check`, then the e2e with the lock, then `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make test-e2e-image`, which runs `serving` and `base-path`. Expected: PASS. If the image run shows `/hosts/c017/probes` not served, stop and report to the controller: no change under `server/`.

- [ ] **Step 5: Commit.** The message is `feat(host): link to a host's sections by their URL`. Its body names `JournalTab`, `ResultView` and the Director.

### Task 4: The compact header, with the Next line in it (gated)

**Gate.** Start only when 3b (`feat(host): the verdict, its colour setting and the system tiles`) is on main, and main has been merged into this branch with a merge commit, then `make check` is green. Until then, stop here and report.

**Files:**
- Modify `src/pages/host/HostPageHeader.tsx` (3b's), and only for:
  - `section?: HostSection` (default `'overview'`);
  - `next?: ReactNode`.
- Create `src/pages/host/HostPageHeader.compact.test.tsx`. 3b's test file stays untouched unless a prop rename forces it.
- Modify:
  - `src/pages/Host.tsx`: pass `section`, and pass `NextLine` as `next` instead of rendering it between the header and the row;
  - `src/pages/Host.test.tsx`: the tab-order test;
  - `tests/e2e/host-page.spec.ts`: one test at 1920 px;
  - `README.md:19`, for the Next line's place;
  - `docs/cosmos-ports.md`: a row for the compact header (the verdict `Badge` and the claim line beside a smaller title, with the Next line as its last row; `PageHeader` has no slot), and line 71's place.

**Interfaces:**
- Consumes: 3b's `HostPageHeader` props as merged (today on `feat/host-verdict`: `input`, `jobs`, `paused`, `onPaused`, `onOpen`, `onAction`, `running`), its `verdict`, its verdict icons and `ClaimLine`; Task 1's `HostSection`, `SECTION_LABELS` and `sectionHref`.
- **`section === 'overview'`:** 3b's four rows, unchanged. `next`, when given, is a fifth full-width row: the take-out run's line.
- **Another section:** three rows (§3, N6).
  1. The breadcrumb, then the same actions:
     - the breadcrumb is `Hosts › <n> › <Label>`;
     - `<n>` links to `sectionHref(n, 'overview', params)`, so it keeps the range.
  2. The name row:
     - N6's 38 px tile with the `Server` icon, untinted, since the badge carries the colour;
     - the `h1` at 22 px;
     - `Badge` with `intent={verdict.intent}`, `size="lg"`, the verdict's icon and `verdict.text`;
     - then `ClaimLine`, as on the Overview.
  3. `next`, full width, 12 px under row 2.
  - No `why` line, no meta row, no Open in.
- **`Host.tsx` passes `next`** under PR 4's rules (Global Constraints), so `RunLine` stays single on every screen.

- [ ] **Step 1: Read the merged header**, and note any name that differs from the Interfaces in the task's report. Adapt the names only, not the decisions.

- [ ] **Step 2: Write the failing tests**

`HostPageHeader.compact.test.tsx`, c017 at `/hosts/c017/logs?range=6h` with `section="logs"`:
- the breadcrumb's links are `Hosts` (`/hosts`) and `c017` (`/hosts/c017?range=6h`), and `Logs` is the current crumb;
- `h1` `c017`;
- the text `Out of production: 2 to fix` is inside the badge;
- `mlefevre is on it since` is shown;
- the `next` node is rendered after the claim line;
- no `why` text (`Kernel errors (dmesg) failed`), no `Open in Grafana`.

With `section="overview"`, the `why` line and `Open in Grafana` are back: 3b's header, unchanged.

`Host.test.tsx`:
- the tab-order test on `/hosts/c017/logs` reads breadcrumb `Hosts`, then `c017`, then the claim button, the controls, the Next line's link, then the row's `Logs`;
- on `/hosts/c001` with no run, there is no `[data-next-line]`.

`host-page.spec.ts` at 1920 px on `/hosts/c017/logs`:
- the Next line's box starts below the `h1`'s box and ends above the `Host sections` nav;
- the badge's middle is within 4 px of the `h1`'s middle.

- [ ] **Step 3: Run, and check that they fail.** Run: `./devctl run pnpm exec vitest run src/pages/host/HostPageHeader.compact.test.tsx src/pages/Host.test.tsx`. Expected: FAIL, since there is no compact mode.

- [ ] **Step 4: Implement**, then `make check` and the e2e with the lock. Expected: PASS, with 3b's own header tests untouched and green.

- [ ] **Step 5: Commit.** The message is `feat(host): the compact header of a section, with the next step in it`.

### Delivery

- [ ] **The fidelity check**, by the controller. Capture `/hosts/c017/logs`, `/hosts/c004/logs` (in production, so no Next line) and `/hosts/c330/logs` at 2560 and 1920 px, in the mockup's dark theme. Compare the compact header, the Next line and the links row with N6 (`host-page-navigation.html`, capture `nav-N6.png`, in the batch worktree's `.superpowers/sdd/2026-12-16-host-page-rework/`).
- [ ] **Send the `HostPageHeader.tsx` diff** to the Bluebanquise UI session, before pushing.
- [ ] **Merge main** with a merge commit once PR 4 (#90) is on main, then `make check`.
- [ ] **Open the PR:** `feat(host): sections as sub-pages`. Tell the Tech Lead, and tell Operations about three things:
  - `JournalTab` links to `/hosts/<h>/journal`;
  - `ResultView` matches `/hosts/:name/*`;
  - an old `?tab=` URL still redirects.
- [ ] **Merge:** green CI and a clean review, then squash-merge. Send the Tech Lead the new main SHA.
