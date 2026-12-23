# The real sources, plan 2: read Prometheus and Alertmanager

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a live site, the Alerts page, the Overview's charts and tiles and a host's charts show the site's own Alertmanager and Prometheus, and say so when one of them goes quiet.

**Architecture:** PR 2a changes the shared data layer and nothing on screen: every source becomes a part that may be missing, what a source can do is a property of the source, and the alert names written in the code become a setting. PR 2b adds `src/live/`, a poller per read that feeds the same normalizers, and connects the pages that need only these two tools and the federator's host list.

**Tech Stack:** React 19, TypeScript, Vitest, Playwright, Prometheus 3.17, Alertmanager 0.35, the lab.

**Spec:** `docs/superpowers/specs/2026-12-22-real-sources-design.md`, called "the spec" below. Mockup: `mockup/real-sources.html`. The order of the pull requests, the files they share and the issues are in `2026-12-22-real-sources.md`. Read all three before any task.

## Global Constraints

- Everything under "Global Constraints" in plan 1, except the line on PR 1's folders.
- Data goes wire, then `normalize/`, then the model. The live source and the simulator feed the same normalizers.
- A page never asks which mode it is in. It asks what the source can do, or which parts it has.
- A source that does not answer never reads as zero.
- PR 2a changes no pixel: `make test-screens` finds no difference.
- `src/data/promql.ts` is the one place that writes PromQL.
- The new site settings are read from a mounted `config.json` template only (my call): matchers hold double quotes, and a `BBUI_*` variable is written into the JSON as it is. `docker/config.json.template` does not change.
- `src/live/` reads the clock and the timers through its `Clock`, so its tests use a fake one.
- PR 2b keeps `HOST_SERIES` exported from `src/data/promql.ts` and leaves the relay's `api/v1/rules` closed: #122 reads the first and opens the second.
- PR 2b does not touch `server/`.

## Review Focus

1. **Alertmanager has not answered since the page opened.** The tiles say "No data", the lists "No data yet". Nowhere "0 firing" or "No alert is firing". Test: Task 2b.5.
2. **The federator does not answer and Alertmanager does.** Alerts keep the host their labels name, instead of all becoming cluster-wide. Test: Task 2b.2.
3. **A host whose name starts like another, or holds a dot** (`c1` and `c17`, `login.a`). A chart never shows the other host's series. Test: Task 2b.3.
4. **A laptop that slept for two hours.** On waking, each read runs once, the ages are right, and one grouped notification covers what fired meanwhile. Test: Task 2b.4.
5. **A chart query that Prometheus refuses** (422, a mistake in a site's `kpis` expression). The tile says it, with Prometheus' own words, and no banner says that Prometheus is down. Test: Task 2b.5.
6. **The page opens while forty alerts fire.** No toast, no sound, no system notification, no "Firing" event for any of them: they were there before. Test: Task 2b.0.
7. **`users.yml` breaks while a page is open.** The packs answer 401 to a good login. The page keeps its data, asks again by itself once the file is repaired, and does not open the browser's login window every 30 seconds meanwhile. Test: Task 2b.1.

---

## PR 2a: the shared data layer (`refactor/source-parts`, worktree `../bluebanquise-ui-source-parts`)

Tasks 1 and 2 can start at once. Tasks 3 and 4 share `src/config.ts`, `src/app/role.ts` and `RoleProvider.tsx` with PR 1: merge `main` with PR 1 in it first.

### Task 2a.1: Each read is a part

**Files:**
- Create: `src/data/normalize/parts.ts`
- Modify: `src/data/normalize/index.ts`, `src/data/normalize/summaries.ts`, `src/data/wire.ts`, `src/sim/index.ts`
- Test: `src/data/normalize/index.test.ts`, `src/data/normalize/parts.test.ts`

**Interfaces — produces:**

```ts
// wire.ts: summaries stays SummaryV1[] in WireBundle, which the simulator's serialize() still gives

// parts.ts
export type FailureKind =
  | 'down'        // no connection, a 5xx, a timeout
  | 'rejected'    // 400 or 422: the question is wrong, not the tool
  | 'refused'     // 403
  | 'signed-out'  // 401
  | 'absent'      // 404
  | 'unreadable'; // not JSON, or not the shape expected
export type ReadFailure = {
  kind: FailureKind;
  message: string;
  /** The first of the failures in a row, in ms, and how many. */
  since: number;
  count: number;
};
export type Part<T> = { data: T | null; at: number | null; failure: ReadFailure | null };
export type PackId = 'supervision' | 'operation' | 'slurm';
export type WireParts = Omit<
  { [K in keyof WireBundle]: Part<WireBundle[K]> }, 'summaries' | 'metrics'
> & {
  summaries: Record<PackId, Part<SummaryV1>>;
  metrics: { [K in keyof ClusterMetricsWire]: Part<ClusterMetricsWire[K]> };
  inventory: Part<readonly InventoryHost[]>;
};
export const NO_PART: Part<never>; // { data: null, at: null, failure: null }
/** A bundle that has everything, read at `now`: what the simulator gives. */
export function partsOf(wire: WireBundle, inventory: readonly InventoryHost[], now: number): WireParts;

// index.ts
export type Refresh = Record<'alertmanager' | 'prometheus' | 'loki', number>; // seconds
export function fromWire(parts: WireParts, now: number, refresh: Refresh): Omit<Snapshot, 'board'>;
```

The rules for a missing part, written once:
- no summary: no key for that pack in `Host.packs`, and a tile with `state: 'unknown'`, `asOf: 0`, `text: ''`;
- no list: an empty one, and the tile of its tool has `asOf: 0`;
- a part with data and a failure: the data, `asOf` at `part.at`, `state: 'unknown'`;
- Alertmanager's tile is as old as the older of its alerts and its silences.

- [ ] **Step 1: Write the failing tests.** `index.test.ts`, on the existing fixtures:

```ts
const NOW = 1_794_746_700_000;
const whole = () => partsOf(serialize(w, w.now), INVENTORY, w.now); // the file's own world
const keys = ['alerts', 'silences', 'pending', 'logs', 'audit', 'jobs', 'supervisionHosts',
  'slurmHosts', 'supervisionEvents', 'packJobs', 'inventory'] as const;

it.each(keys)('gives a snapshot without %s', (key) => {
  expect(() => fromWire({ ...whole(), [key]: NO_PART }, w.now, REFRESH)).not.toThrow();
});
it('a tool that never answered has no age and no count', () => {
  const s = fromWire({ ...whole(), alerts: NO_PART }, w.now, REFRESH);
  expect(s.sources.alertmanager).toMatchObject({ state: 'unknown', asOf: 0, text: '' });
});
it('keeps the last data of a tool that stopped answering, with its own time', () => {
  const parts = whole();
  const failure = { kind: 'down', message: 'x', since: w.now - 30_000, count: 3 } as const;
  const s = fromWire(
    { ...parts, alerts: { ...parts.alerts, at: w.now - 40_000, failure } }, w.now, REFRESH);
  expect(s.alerts).toHaveLength(fromWire(parts, w.now, REFRESH).alerts.length);
  expect(s.sources.alertmanager).toMatchObject({ state: 'unknown', asOf: w.now - 40_000 });
});
it('a pack without a summary leaves no opinion on any host', () => {
  const parts = whole();
  const s = fromWire(
    { ...parts, summaries: { ...parts.summaries, slurm: NO_PART } }, w.now, REFRESH);
  expect(s.hosts.every((h) => !('slurm' in h.packs) && h.slurm === null)).toBe(true);
});
```

The demo is pinned by the assertions the file already has and by the suites of `src/sim`: only their call to `fromWire` changes, not what they expect.

- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run src/data/normalize`. Expected: FAIL.
- [ ] **Step 3: Implement.** `src/sim/index.ts` calls `fromWire(partsOf(serialize(w, w.now), INVENTORY, w.now), w.now, …)` with its tick for the three refresh periods, as today.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/data src/sim`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(data): read each source as its own part`.

### Task 2a.2: A host may lack its rack, hardware or addresses

**Files:**
- Create: `src/data/inventoryFacts.ts`
- Modify: `src/data/model.ts` (`Host.rack`, `.hw`, `.os` and `InventoryHost.rack`, `.hw`, `.os`, `.ip`, `.bmcIp` become `string | null`), then what the compiler names: `src/app/notify/burst.ts`, `src/app/Palette.tsx`, `src/components/ClusterMap.tsx`, `src/data/feed.ts`, `src/pages/alerts/{AlertDetail.tsx,groups.ts,related.ts}`, `src/pages/host/{HostPageHeader,IdentityCard,Inventory}.tsx`, `src/pages/hosts/HostsTab.tsx`, `src/pages/operations/{facts,issues,stages}.ts`, `lab/render/prometheus.ts`, `src/sim/checks.ts`
- Test: `src/data/inventoryFacts.test.ts`, `src/pages/Hosts.test.tsx`, `src/components/ClusterMap.test.tsx`, `src/pages/operations/issues.test.ts`

**Interfaces — produces:** `knownFacts(hosts: readonly Host[]): ReadonlySet<'rack' | 'hw' | 'os'>`: the facts at least one host has.

A fact nobody has takes its column, its filter, its row and its "Group by" with it. When some hosts have it, the others show "Unknown" in lists and form no rack group. The storm rule of Operations ignores a host with no rack. The simulator's hosts have them all. `src/sim/checks.ts` and `lab/render/prometheus.ts`, which need a rack, read it through `required(value: string | null, what: string): string` in the same new file: it throws with the host's name in `what`.

- [ ] **Step 1: Write the failing tests:** `knownFacts` on none, some and all; on a source whose hosts have no rack, hardware or OS, the Hosts table has no such column or filter, the map has no "Group by rack", the storm grouping finds no storm; with one host without a rack among others, it reads "Unknown".
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src lab/render` and `make typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(data): let a host lack its rack, hardware and addresses`.

### Task 2a.3: Which alert says that a host is down

**Files:**
- Create: `src/data/matchers.ts`
- Modify: `src/data/model.ts` (`Alert.labels: Record<string, string>`), `src/data/normalize/alerts.ts`, `src/config.ts` (`alerts.hostDown`), `src/pages/operations/{issues,types,useOperations}.ts`, `src/components/actions/impact.ts` and its callers, `README.md`
- Test: `src/data/matchers.test.ts`, `src/config.test.ts`, `src/pages/operations/issues.test.ts`, `src/components/actions/impact.test.ts`

**Interfaces — produces:**

```ts
export type AlertMatcher = { name: string; op: '=' | '!=' | '=~' | '!~'; value: string };
/** `alertname="NodeDown", job=~".+_node"`: null when it does not parse, or is empty. */
export function parseMatchers(text: string): AlertMatcher[] | null;
/** Every matcher holds, anchored as in Prometheus. A missing label reads as empty. */
export function matches(matchers: readonly AlertMatcher[], labels: Record<string, string>): boolean;
/** The one name these matchers hold, or null when they hold several or none by name. */
export function alertNameOf(matchers: readonly AlertMatcher[]): string | null;

// Config gains
alerts: { hostDown: AlertMatcher[] }; // default: alertname="NodeDown"
```

`Signal` gains `hostDown: boolean`, which replaces the three comparisons with `'alert:NodeDown'` and `'NodeDown'` in `issues.ts`. In `impact.ts`, the sentence keeps `NodeDown`, from `alertNameOf`, and says "The host-down alert" when the matchers hold several names.

A regex here comes from the site's own configuration file, not from a user, so it runs in `RegExp`. One that `RegExp` refuses does not parse.

`alerts.bmcDown` is not in this pull request: nothing on `main` reads a BMC alert by name. It comes with the plan of PR 3, which says what reads it, or drops it from the spec.

- [ ] **Step 1: Write the failing tests:** `parseMatchers` on the spec's example (two matchers), on an escaped quote (`a="x\"y"`), a comma inside a value, spaces, a trailing comma, then null for `alertname`, `alertname="x`, `1a="x"`, `a=~"("` and the empty string; `matches` on each operator, on `=~"Node"` not matching `NodeDown`, on `x=""` with no label `x`; `validateConfig({ alerts: { hostDown: 'nope' } })` warns "alerts.hostDown must be Prometheus matchers, such as alertname=\"NodeDown\"" and keeps the default; with `alertname=~"HostInstanceDown|DemoHostDown"`, a firing `HostInstanceDown` leads an issue as `NodeDown` does today.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement**, and document the key in the README beside `kpis`, with the escaped quotes.
- [ ] **Step 4: Run** the four files and `src/sim`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(config): say which alert means that a host is down`.

### Task 2a.4: What a source can do, and who is logged in

**Files:**
- Modify: `src/data/source.ts` (`can`), `src/sim/index.ts`, `src/live/index.ts`, `src/app/role.ts`, `src/app/RoleProvider.tsx`, every file that reads `canAct` or `USER` (`git grep -lE '\bcanAct\b|\bUSER\b' -- src`)
- Test: `src/app/RoleProvider.test.tsx`, and one test per control group below

**Interfaces — produces:**

```ts
// source.ts
export interface Can { actions: boolean; silences: boolean; store: boolean }
export interface DataSource { readonly can: Can; /* … */ }

// role.ts
export type RoleValue = {
  user: string;
  role: Role;
  setRole: ((role: Role) => void) | null;
  canRead: boolean; canAct: boolean; canSilence: boolean; canWrite: boolean;
};
export function roleValue(who: Me, can: Can, setRole: RoleValue['setRole']): RoleValue;
```

`USER` and its export go. Functions outside React (`actionAsks.ts`, `claim.ts`) take the user as an argument. Tests that build a `RoleContext` by hand use `roleValue`.

How the uses split, by what the control does:

| Becomes | Where |
|---|---|
| `canRead` | `Shell` (operator pages, Loki, custom links), `Notifications`, `Overview` (Activity, Recent actions), `SourceTiles`, `Operations` (its tabs), `useOperations`, `useThread`, `JournalTab` (reading), `OperationsTiles`, `Palette` (pages, Loki) |
| `canAct` | `ClusterMap`, `WatchList`, `Hosts`, `HostsTab`, `HostActionDialogs`, `OperatorButton`, `useRunAction`, `Palette` (actions), `ShortcutsHelp` and `shortcuts` (their action keys) |
| `canSilence` | `Alerts`, `AlertDetail`, `useAlertActions`, the silence entries of `menuItems` and `BatchRunner` |
| `canWrite` | `useStoreWrite`, `NowTab`, `ItemsTable` and `IssuePanel` (claims, notes), `PlannedTab`, `PlanPanel`, `useReportFirstSeen` |
| The role alone | `SavedFilters`, `SavedFiltersSection`: they are kept in the browser |

A file with several uses is read use by use. The table gives its main one.

- [ ] **Step 1: Write the failing tests.** `roleValue`: the six combinations of a role with `can` all true or all false (a viewer has nothing; an operator with all false has `canRead` only). Then, on a source with `can` all false and an operator: Hosts has no checkbox and no bulk bar; the map's menu has no action; Alerts has no silence button; Now has no "I'm on it" and no "Plan a maintenance"; the palette lists no action; `reportFirstSeen` is never called. With a user `alice`, an action in the demo names `alice` in the audit line.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement**, one folder at a time, `make typecheck` after each.
- [ ] **Step 4: Run** `make check`, `make test-e2e`, `make test-screens`. Expected: PASS, no picture differs.
- [ ] **Step 5: Commit** in two: `refactor(app): take the user from the session`, `refactor(app): split reading from acting`.

**Before the pull request:** merge the latest `origin/main`; `make check`, `make test-e2e`, `make test-e2e-image`, `make test-screens`, `make lab-test` (`src/sim` and `lab/render` change); a final review of the whole branch.

---

## PR 2b: Prometheus and Alertmanager (`feat/live-metrics`, worktree `../bluebanquise-ui-live-metrics`)

| New file | Responsibility |
|---|---|
| `src/live/http.ts` | One request: its time limit, its failure kind, its body checked |
| `src/live/clock.ts` | The clock, corrected by the server's `Date` |
| `src/live/poller.ts` | One read, repeated |
| `src/live/reads.ts` | The table of the reads: URL, period, check of the body |
| `src/live/queries.ts` | `queryRange`, `queryGpuRange`, `queryGpus` |
| `src/data/hostOf.ts` | The host a series or an alert is about |
| `src/data/promql.ts` | Every PromQL expression |
| `src/data/normalize/federator.ts` | The host list, to the inventory |
| `src/app/SourceBanner.tsx`, `src/data/outages.ts` | The banner, and what it says |
| `src/pages/host/ChartsOnly.tsx` | A host's charts until PR 3 brings the rest, which removes it |

**Settled before the build (2026-12-23),** from the comments on #261 and a reading of the code. The tasks below hold the result.

| Point | Settled as | Task |
|---|---|---|
| The first answer of Alertmanager would notify every alert already firing | The feed and the browser's notifier (`useAlertNotifier`, which has the same fault) start with the first answer of the alerts, not with the first snapshot. The jobs start with theirs | 2b.0 |
| An alert changes host when the inventory answers: `prometheus` is a host until BBUI knows it is none | The same fingerprint is the same alert, whatever its host. Otherwise the change reads as one alert resolved and another fired | 2b.0 |
| Two reads, one tile; reads with no tile | `Snapshot.reads` says of each read when it answered and how it failed. "No data" is decided there, never on a tile's `asOf` | 2b.0 |
| One failed read makes a tile `unknown` at once | A read that is `down` or `unreadable` once changes nothing on screen. At the second failure in a row the tile turns `unknown` and the banner shows, together | 2b.0 |
| `fromSummaries` trusts the pack a body names | It files a summary under the pack it was asked from. The check of the body comes with the read, in PR 3 | 2b.0 |
| "Refreshes every 0 s." | A pack that never answered has `refresh: null`, and no info mark | 2b.0 |
| `Part` twice, `Part<T>` with data and no time, `PackId` in `normalize/` | `SitePart`; a union of the two valid shapes; `PackId` in `model.ts` | 2b.0 |
| A failed read of a 10-minute period would wait 10 minutes, so one bad answer at the opening leaves the page without hosts | After a failure, the next read comes after 30 s, or after the period when it is shorter | 2b.1 |
| A 401 of the packs while `users.yml` is broken | BBUI's own 401 is the last word. A pack is asked only once `/api/v1/me` has accepted the login: after a pack's 401 it is too late, the browser has forgotten the login for BBUI too | 2b.1 |
| `/me` in a hidden tab | It stops with the other reads, and is asked at once when the tab shows again | 2b.1 |
| The login banner beside the source banner | One component draws both, and the login's sentence replaces the other. `Session.refused()` is its one source, so no read has the failure `signed-out` and the kind goes | 2b.0, 2b.5 |
| `prometheusUrl` and `alertmanagerUrl` select on `host` or `instance` alone | They follow the host rules | 2b.3 |
| `config.json` is loaded after the source is made | `startLive` gets the configuration | 2b.4 |
| The CPU and GPU ratios of `Snapshot.metrics` | Not read here. Only the Slurm page shows them, and it comes with PR 3. The Overview's tiles ask `queryRange` | 2b.4 |
| The relay's 30 s include the reader's download | The site's Apache compresses the relay's answers: in the README's example and in the lab, with a test. No change to the server, whose threads the password checks need | 2b.6 |

Left to later issues: `NO_SERIES`, which hides Slurm's GPU tile, with the Slurm page (#262); two host-down alerts on one node, with Operations (#262); the uid of Loki's data source in the Explore links, with the logs (#263).

### Task 2b.0: What a snapshot says of its reads

**Files:**
- Modify: `src/data/model.ts`, `src/data/{feed,transitions,production}.ts`, `src/data/normalize/{parts,index,summaries}.ts`, `src/data/fixtures/snapshot.ts`, `src/sim/index.ts`, `src/live/index.ts`, `src/app/{site,startLive,started,notConnected}.ts*`, `src/app/notify/useAlertNotifier.ts`, `src/components/freshness.ts`, `src/pages/overview/SourceTiles.tsx`, `src/pages/host/attention.ts`, `src/pages/operations/fixtures/ops.ts`
- Test: `src/data/{feed,transitions}.test.ts`, `src/data/normalize/*.test.ts`, `src/app/notify/useAlertNotifier.test.tsx`, `src/pages/overview/SourceTiles.test.tsx`

**Interfaces — produces:**

```ts
// model.ts
export type PackId = 'supervision' | 'operation' | 'slurm';       // moved from normalize/parts.ts
export type FailureKind = 'down' | 'rejected' | 'refused' | 'absent' | 'unreadable'; // moved; no 'signed-out'
export type ReadFailure = { kind: FailureKind; message: string; since: number; count: number }; // moved
/** The reads whose silence a screen or the feed has to tell from an empty answer. */
export type ReadId = 'inventory' | 'alerts' | 'silences' | 'pending' | 'jobs' | 'packJobs';
/** `asOf` is the time of the last answer, null until the first. */
export type ReadState = { asOf: number | null; failure: ReadFailure | null };
Snapshot.reads: Record<ReadId, ReadState>;
SourceTile.refresh: number | null;        // null for a pack that never answered
SourceTile.failure: ReadFailure | null;

// normalize/parts.ts
export type Part<T> =
  | { data: T; at: number; failure: ReadFailure | null }
  | { data: null; at: null; failure: ReadFailure | null };
/** `down` and `unreadable` count from the second in a row; the other kinds at once. */
export function holds(failure: ReadFailure | null): failure is ReadFailure;

// normalize/summaries.ts
export function fromSummaries(parts: Record<PackId, Part<SummaryV1>>, now: number): Map<string, Record<string, PackState>>;
```

- A tile is `unknown` when one of its reads never answered or has a failure that `holds`. A single `down` keeps the state, the text and the age it had.
- A tool's `asOf` is the oldest of the reads that answered, 0 when none did. Its `failure` is the one that holds, the oldest `since` when two do.
- `createFeed` starts comparing the alerts at the first snapshot whose `reads.alerts.asOf` is not null: that one gives no event and no notification. The jobs do the same with `reads.packJobs`. The two do not wait for each other.
- `alertTransitions`: an alert whose fingerprint was firing before has not fired, and one whose fingerprint is still present has not resolved, whatever their hosts. A group of the feed keeps the fingerprints beside the keys, so a host that changes during the group wait loses nothing.
- `useAlertNotifier` fills `seen` from the first snapshot whose alerts answered. A window opened before it does not exist.
- The simulator gives every read, so the demo changes nowhere. The empty snapshot written by hand in `src/live/index.ts` becomes `fromWire` on `NO_PART` everywhere.

- [ ] **Step 1: Write the failing tests:**
  - feed: a first snapshot where the alerts never answered, then five firing alerts: no event, no notification; a sixth alert then gives one of each. The same for a failed job that is there in the first answer of the jobs. Jobs that answer 30 s after the alerts are not announced either;
  - feed: an alert on `prometheus` whose host becomes null with the same fingerprint: nothing. The same during the group wait: one notification, not none;
  - notifier: with the sound on, the same first snapshot, then five firing alerts: no sound and no system notification; a sixth gives one;
  - tiles: alerts answered and silences never: `asOf` is the alerts', the state `unknown`; one `down` on a tool that answered: state, text and age unchanged; two: `unknown`, with the failure; one `refused`: `unknown` at once;
  - a summary asked from Slurm that says `pack: "operation"` changes no Operation state;
  - a pack that never answered has no info mark on its tile.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `make check`, then `make test-screens`. Expected: PASS, no pixel differs.
- [ ] **Step 5: Commit** in two: `refactor(data): say of each read when it answered`, `fix(data): start the notifications with the first answer`.

### Task 2b.1: One request, one poller

**Files:** create `src/live/{http,clock,poller}.ts` and their tests; modify `src/app/session.ts` and its test.

**Interfaces — produces:**

```ts
// clock.ts
export type Clock = { now(): number; every(ms: number, run: () => void): () => void; after(ms: number, run: () => void): () => void };
export const browserClock: Clock;
/** `now()` corrected once an answer of BBUI is more than 2 s off. */
export function createServerClock(clock: Clock): { now(): number; heard(date: string | null): void };

// http.ts
/** `waitMs`: the least time before the read may be tried again, when trying costs the reader something. */
export class ReadError extends Error { constructor(readonly kind: FailureKind, message: string, readonly waitMs?: number) }
export const REFUSED_WAIT_MS = 600_000;
export type LoginState = 'accepted' | 'refused' | 'unknown';
export const READ_TIMEOUT_MS = 35_000; // the relay gives its own answer at 30 s
export type Http = { json<T>(url: string, check: (body: unknown) => body is T, signal: AbortSignal): Promise<T> };
export function createHttp(deps: {
  fetch: typeof fetch; clock: Clock; basePath: string; heard(date: string | null): void;
  login: { refuse(): void; check(): Promise<LoginState> };
}): Http;

// poller.ts
export type Poller<T> = { part(): Part<T>; start(): void; stop(): void; refresh(): void };
export function createPoller<T>(deps: {
  read(signal: AbortSignal): Promise<T>; periodMs: number; clock: Clock; changed(): void;
}): Poller<T>;
export const RETRY_MS = 30_000;

// app/session.ts: Session gains
/** A read of BBUI's own got a 401: that is the last word. */
refuse(): void;
/** Asks `/me` now, once for all who ask together. 'unknown' when it gives neither a login nor a 401. */
check(): Promise<LoginState>;
// openSession gains `hidden: { now(): boolean; subscribe(listener: () => void): () => void }`
```

- `kind` by answer: 403 `refused`, 404 `absent`, 400 and 422 `rejected`, every other status, a time limit and a network error `down`, a body that fails its check `unreadable` with "answered something BBUI cannot read". The message is the body's `error` when it has one: the relay's sentence, or Prometheus' own.
- **A 401 from BBUI** (a URL under `basePath`) is the last word: `login.refuse()`, and the request rejects with `LoginRefused` of `src/app/session.ts`. While `users.yml` is broken, BBUI answers 503 to a login it cannot check, not 401. (An account of a broken `users.d` file does get a 401, as from the packs.)
- **Every request to a pack or the federator asks `login.check()` first**, and goes out only when it says `accepted`. `refused` rejects with `LoginRefused`. `unknown` is `down`, with "was not asked: BBUI cannot check logins at the moment", and the pack gets no request. The order matters: when a pack refuses a good login and the reader closes the browser's window, the browser forgets the login for the whole realm. The next request to BBUI then has none and gets a 401, so `/me` could no longer tell (measured in Chromium and Firefox by closing the window). An accepted login stays in BBUI's cache for 5 minutes, so `/me` costs little.
- **A pack may still answer 401** to a login that `/me` has just accepted: the file broke in between, or was repaired by a `chmod`, which the packs do not see. The read is `down`, with "refused a login that BBUI accepts", and the next one waits for the whole period, 10 minutes at least: each try opens the browser's login window. `ReadError` carries that wait, and `refresh()` does not shorten it.
- Only an answer of BBUI, under `basePath`, sets the clock: `heard` is not called for the packs'.
- The next read starts one period after the last one **ended**, or `RETRY_MS` after a failure when the period is longer, or the failure's `waitMs` when it has one longer than the period. `refresh()` during a read does nothing more.
- `stop()` aborts the read in flight, which is not a failure, and keeps the part.
- After a `LoginRefused`, the poller stops, keeps its part and counts no failure. Nothing reads again until the page loads anew.
- **A hidden tab does not ask `/me`** by itself: the session waits, and asks at once when the tab shows again if its minute has passed. `check()` asks whether the tab is hidden or not.

- [ ] **Step 1: Write the failing tests**, on a fake clock and a fake `fetch`: each kind above; an answer after 34 s passes and one after 35 s is `down`; a slow read is never doubled over three periods; two failures count 2 and keep the first `since`; a success clears the failure; `stop()` during a read leaves no failure; a clock 5 min late gives the server's time, one 1.5 s late its own; a `Date` header that does not parse changes nothing; a period of 10 min asks again 30 s after a failure and 10 min after an answer.
  The logins: a 401 of the relay stops everything with no request to `/me`; `/me` is asked before the federator, and the federator gets nothing while `/me` is at 503, then its read once `/me` gives 200; with `/me` at 401 everything stops and the federator gets nothing; two packs asked together ask `/me` once; a 401 of the federator after an accepted `/me` is `down`, and neither the period nor `refresh()` asks again before 10 minutes; the session asks nothing during ten hidden minutes, and once when the tab shows.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): read a source again and again`.

### Task 2b.2: Hosts, and the host of an alert

**Files:**
- Create: `src/data/hostOf.ts`, `src/data/normalize/federator.ts`
- Modify: `src/data/wire.ts` (`FederatorHosts`, moved from `lab/site/http/federator.ts`, which imports it), `lab/site/http/federator.ts`, `lab/site/http/federator.test.ts` and `lab/tests/federator.test.ts` (their import), `src/data/normalize/{index,alerts}.ts`, `src/config.ts`, `src/sim/index.ts`, `README.md`
- Test: `src/data/hostOf.test.ts`, `src/data/normalize/{federator,alerts}.test.ts`, `src/config.test.ts`

**Interfaces — produces:**

```ts
// config.ts: Config gains
hosts: { verdictColor: VerdictColor; labels: string[]; bmcName: string };      // ['host','node'], '{host}-bmc'
alerts: { hostDown: AlertMatcher[]; ignore: AlertMatcher[] | null; clusterWide: string[] }; // null, []

// hostOf.ts
export type HostRules = Pick<Config['hosts'], 'labels' | 'bmcName'>;
export type AlertRules = HostRules & Pick<Config['alerts'], 'ignore' | 'clusterWide'>;
export const DEFAULT_ALERT_RULES: AlertRules;
/** `known` is the inventory's names, or null while it has not answered. */
export function hostOf(labels: Record<string, string>, rules: HostRules, known: ReadonlySet<string> | null): string | null;
/** The label that says which host it is about, as `hostOf` picks it: 'node', 'instance'. null for none. */
export function hostLabelOf(labels: Record<string, string>, rules: HostRules): string | null;
/** Every value of `instance` a host can have, as a PromQL regex: `c017(-bmc)?(:[0-9]+)?`. */
export function instancePattern(host: string, rules: HostRules): string;

// normalize
export function fromFederator(answer: FederatorHosts): InventoryHost[];
export function fromAmAlerts(a: AmAlertV2[], rules: AlertRules, known: ReadonlySet<string> | null): Alert[];
export function fromPromAlerts(r: PromAlertsResponse, rules: AlertRules, known: ReadonlySet<string> | null): Alert[];
// fromWire(parts, now, refresh, rules = DEFAULT_ALERT_RULES)
```

In `src/sim/index.ts`, `runTo` calls `fromAmAlerts` and `fromPromAlerts` itself: it passes the same rules and the names of the inventory, or a replay would read the hosts otherwise than the live run.

`hosts.labels` and `alerts.clusterWide` take a list of strings; `hosts.bmcName` must hold `{host}` once.

- [ ] **Step 1: Write the failing tests:**

```ts
const known = new Set(['c017', 'c1', 'mg1', 'login.a']);
it.each([
  [{ host: 'c017', instance: 'mg1:9341' }, 'c017'],
  [{ node: 'c017', instance: 'mg1:9341' }, 'c017'],
  [{ host: '', node: 'c017' }, 'c017'],            // an empty label is an absent one
  [{ instance: 'c017:9100' }, 'c017'],
  [{ instance: 'c017-bmc' }, 'c017'],
  [{ instance: 'c017-bmc:9290' }, 'c017'],
  [{ instance: 'login.a:9100' }, 'login.a'],
  [{ instance: '[fd00::1]:9100' }, null],
  [{ instance: 'prometheus:9090' }, null],
  [{ host: 'gone', instance: 'c017:9100' }, null], // the first label present decides
  [{}, null],
])('%o is about %s', (labels, host) => {
  expect(hostOf(labels, DEFAULT_ALERT_RULES, known)).toBe(host);
});
it('trusts the labels while the inventory has not answered', () => {
  expect(hostOf({ instance: 'c017-bmc' }, DEFAULT_ALERT_RULES, null)).toBe('c017');
});
```

And: a host named `x-bmc` that the inventory has is itself; an alert of `clusterWide` has no host whatever its labels; an ignored one is in no list, firing or pending; the rack of an alert comes from its label alone (the screens already look up the host's); `fromFederator` gives `rack_r01` as `r01`, the first `hw_` and `os_`, null for the three without `groups`, `gpus` absent, the group `none` as it is; the demo's snapshot is unchanged with the default rules.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement**, and document the four settings in the README.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/data src/sim src/config.test.ts lab/site`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(data): find the host of an alert in its labels`.

### Task 2b.3: The PromQL

**Files:**
- Create: `src/data/promql.ts`
- Modify: `src/sim/serialize/{metrics,gpus}.ts` (their names come from here), `src/app/links.ts` and its callers in `src/pages/host/HostPageHeader.tsx` and `src/pages/alerts/AlertDetail.tsx`, `docs/monitoring-requirements.md`
- Test: `src/data/promql.test.ts`, `src/app/links.test.ts`

**Interfaces — produces:**

```ts
export const HOST_SERIES: Record<HostMetric, string>;   // moved from src/sim/serialize/metrics.ts
export const GPU_SERIES: Record<GpuMetric, { name: string; scale: '' | ' * 100' | ' / 1e6' }>;
export function hostQuery(metric: HostMetric, host: string, rules: HostRules): string;
export function gpuQuery(metric: GpuMetric, host: string, rules: HostRules): string;
export function gpuNowQuery(q: GpuNowQuery, host: string, rules: HostRules, rangeMs: number): string;
/** The GPUs seen in 7 days, for every host: one series per GPU, with its labels. */
export const GPU_INVENTORY = 'last_over_time(DCGM_FI_DEV_GPU_TEMP_CELSIUS[7d])';
/** Every series of a host, for a link to Prometheus. */
export function hostSeriesQuery(host: string, rules: HostRules): string;

// app/links.ts
export function prometheusUrl(links: Config['links'], host: string, rules: HostRules): string | null;
/** `alerts` are the host's. */
export function alertmanagerHostUrl(links: Config['links'], host: string, alerts: readonly Alert[], rules: HostRules): string | null;
export function alertmanagerAlertUrl(links: Config['links'], alert: Pick<Alert, 'name' | 'labels' | 'host'>, rules: HostRules): string | null;
```

- `hostSeriesQuery` is the union of section 5 without a metric's name: `{host="c017"} or {host="",node="c017"} or {host="",node="",instance=~"c017(-bmc)?(:[0-9]+)?"}`.
- **Alertmanager's filter has no "or".** The link of one alert filters on its name and on the very label that names its host, with its value as it is. The link of a host filters on the label its alerts are named by, with `=` for a label of `hosts.labels` and `=~` with `instancePattern` for `instance`. With no alert, it is the first of `hosts.labels`. When its alerts do not all use the same one, the link opens the whole list: a filter would hide some of them without a word.
- An alert with no host links on its name alone.

- [ ] **Step 1: Write the failing tests**, with whole strings:

```ts
expect(hostQuery('cpu', 'c017', DEFAULT_ALERT_RULES)).toBe(
  'max(node_load1{host="c017"} or node_load1{host="",node="c017"} or node_load1{host="",node="",instance=~"c017(-bmc)?(:[0-9]+)?"})'
);
expect(hostQuery('cpu', 'login.a', DEFAULT_ALERT_RULES)).toContain('{host="login.a"}');
expect(hostQuery('cpu', 'login.a', DEFAULT_ALERT_RULES)).toContain('instance=~"login\\\\.a(-bmc)?(:[0-9]+)?"');
expect(gpuQuery('gpuUtilization', 'g042', { labels: ['host'], bmcName: 'bmc-{host}' })).toBe(
  'max by (gpu) (DCGM_FI_DEV_GPU_UTIL_RATIO{host="g042"} or DCGM_FI_DEV_GPU_UTIL_RATIO{host="",instance=~"(g042|bmc-g042)(:[0-9]+)?"}) * 100'
);
expect(gpuNowQuery('energy', 'g042', { labels: ['host'], bmcName: '{host}-bmc' }, 1_800_000)).toBe(
  'max by (gpu, modelName, pci_bus_id) (increase(DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL{host="g042"}[1800s]) or increase(DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL{host="",instance=~"g042(-bmc)?(:[0-9]+)?"}[1800s])) / 3.6e6'
);
```

And for the links: an alert that has `node="c017"` and `instance="mg1:9341"` links on `alertname` and `node`; a host whose alerts all come from `instance` links on `instance=~`; a host with one alert by `host` and one by `instance` links on the whole list; the demo's links keep the text they have today, but Prometheus'.

When `bmcName` starts with `{host}`, the instance pattern is the short form; otherwise both names are listed. The ten `GpuNowQuery` names and their scales are the ones the comment of `GpuNowWire` lists. The table's queries keep `modelName` and `pci_bus_id`, which `fromGpuNow` reads; the spec's `max by (gpu)` is for the charts.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement**, and correct the document: the labels, the hottest sensor, `hosts.*` and `alerts.*`, and that a site measuring Slurm from one machine fills `alerts.clusterWide`.
- [ ] **Step 4: Run** the file, `src/sim` and `src/data`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(data): write every PromQL in one place`.

### Task 2b.4: The live source

**Files:**
- Create: `src/live/{reads,queries}.ts`
- Modify: `src/live/index.ts`, `src/app/{start.tsx,startLive.ts}`, `src/data/model.ts`, `src/data/source.ts`, `src/data/normalize/index.ts`, `src/data/{useRangeQuery,range}.ts`, `src/sim/index.ts`
- Test: `src/live/{index,queries}.test.ts`

**Interfaces — produces:**

```ts
export function createLiveSource(deps: {
  basePath: string; config: Config; session: Session; http: Http; clock: Clock;
  hidden: { now(): boolean; subscribe(listener: () => void): () => void };
}): DataSource;

// app/start.tsx: the live starter gets the configuration once it is loaded
startLive(basePath: string, config: Promise<Config>, onFailure: () => void): Promise<Started>;

// model.ts
/** Firing in Prometheus for more than 2 minutes, and unknown to Alertmanager. */
Snapshot.unreached: { name: string; host: string | null }[];
```

What it reads in this pull request:

| Read | URL | Period |
|---|---|---|
| Hosts | `/webui/cluster/api/hosts` | 10 min |
| Alerts, silences | `relay/alertmanager/api/v2/alerts`, `…/silences` | 10 s |
| Prometheus alerts | `relay/prometheus/api/v1/alerts` | 15 s |
| The GPUs of the site | `relay/prometheus/api/v1/query` with `GPU_INVENTORY` | 10 min |

- The cluster charts ask the site's `kpis` expressions. A read uses `config` once, when the page loads.
- `queryRange`, `queryGpuRange` and `queryGpus` ask when a page asks. They reject with the tool's own message. `queryGpus` runs its ten queries together, and one that fails leaves its column empty; all failing rejects.
- A host's GPUs come from `GPU_INVENTORY` as `InventoryHost.gpus`, the model names in the order of `gpu`. Until that read answers, `gpus` is absent, which the page already reads as "the inventory does not say".
- `queryLogs`, `tailLogs`, `queryJournal`, `queryThread` and `queryProbeGroups` still reject: no page that asks them is connected.
- The feed (`createFeed`) and the time of the first sight of an unreached alert are kept in the source, as the simulator keeps its feed. The demo's `unreached` is empty.
- **An alert is looked for among the unreached only while Prometheus' alerts are fresh**, less than three periods old. When they are not (a hidden tab, a laptop that slept, Prometheus down), the list is empty and the two minutes start over. Otherwise an alert that has resolved since, gone from Alertmanager but still in Prometheus' old answer, would show as lost. Alertmanager may be as old as it likes: that is the case this line is for.
- What kept the login from answering may have broken `config.json` too: `start.tsx` still asks for it again, and the source is made with the second answer.

- [ ] **Step 1: Write the failing tests** on a fake clock, with answers taken from the lab once and kept as fixtures in `src/live/fixtures/`:
  - the URLs and periods of the table, over 11 minutes;
  - ten answers in the same second give one new snapshot, and 5 s without any give one with a new `now`;
  - the first answer of Alertmanager holds five firing alerts: no notification; then the inventory answers and one of them loses its host: still none;
  - a hidden tab for ten minutes, during which an alert resolves in Alertmanager: `unreached` is empty when it shows again, before and after Prometheus answers;
  - hidden: only Alertmanager reads; shown again: each read runs once, at once;
  - a sleep of two hours (the clock jumps): each read runs once, the tiles are stale until they answer, and five alerts of one name that fired meanwhile make one notification, not five;
  - Prometheus down for 40 s: `sources.prometheus.failure` has `count: 2` or more, the charts' data stays, Alertmanager's tile is `ok`;
  - an alert firing in Prometheus with no equal in Alertmanager is in `unreached` at 2 min 1 s, not at 1 min 59 s, and leaves it when it arrives; two alerts of the same name and host count as reached with one;
  - `queryRange` for a host the inventory does not have rejects; for one with no series, it resolves with no point;
  - a 422 gives the message of Prometheus' body;
  - `act` and `store` throw, `can` is all false.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/live src/data src/sim`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): read Prometheus and Alertmanager`.

### Task 2b.5: The pages

**Files:**
- Create: `src/data/outages.ts`, `src/app/SourceBanner.tsx`, `src/pages/host/ChartsOnly.tsx`
- Delete: `src/app/LoginBanner.tsx`, whose sentence moves to `SourceBanner`
- Modify: `src/app/{Shell,startLive,routes,hostRoute}.tsx`, `src/pages/{Overview,Alerts,Host}.tsx`, `src/pages/overview/{Kpis,PowerChart,FiringAlerts,SourceTiles}.tsx`, `src/pages/alerts/{AlertDetail,Silences}.tsx`, `src/pages/host/{Metrics,MetricTiles,GpuChartCard}.tsx`, `src/data/usePolledQuery.ts`
- Test: beside each, and `src/data/outages.test.ts`

**Interfaces — produces:** `outagesOf(s: Pick<Snapshot, 'now' | 'sources' | 'reads'>): { names: string[]; since: number } | null`: the sources whose failure is `down` or `unreadable` and `holds`, and the oldest `since`. `usePolledQuery` keeps the last value beside an error, for the same question only: another host or another range starts empty.

| Page | What changes |
|---|---|
| Every page | The banner under the configuration's: "Prometheus has not answered for 40 seconds. Showing its last data." and, for several, "Supervision and Loki have not answered for 2 minutes. Showing their last data." The federator is "The cluster's host list". When the login is no longer accepted, only this: "Your login is no longer accepted. Reload the page to sign in again." |
| Overview | "Hosts OK", the Operations tiles, the map: `Needs` supervision. Activity: `Needs` loki. Recent actions: `Needs` operation. The other tiles, the power chart, the firing alerts and the source tiles are live. "CPU allocated" has no "0 running, 0 pending jobs" while slurmrestd is missing |
| Alerts | No Routing card (`can.silences` false leaves no button). Above the list: "3 alerts fire in Prometheus and have not reached Alertmanager", then their names. An alert with no host shows all its labels in its drawer |
| A host | `ChartsOnly`: the name, the range controls, `Metrics`, `Gpus` when it has any, and one `Needs` for the packs. It reads the inventory, not `hostDetail`. A host that is not in it: today's "No host named …", but only once the inventory has answered |
| Tiles | Never answered: "No data yet". A source BBUI has no code for: "Not connected yet". `failure.kind` `refused`: "Your account cannot read Prometheus." |
| The alerts | Whether they answered is `reads.alerts.asOf`, never the tile: Alertmanager's tile also waits for the silences. The Silences card reads `reads.silences` the same way, and "N pending" is left out while `reads.pending` has no answer |
| Charts | A failed refresh keeps the curve and says "Could not refresh", with the tool's message |

The Routing card is absent where the source cannot tell the routing: `DataSource.can` gains `routing: boolean`, true in the demo.

- [ ] **Step 1: Write the failing tests:**
  - `outagesOf`: one failure is no outage; two are; `rejected`, `refused` and `absent` never are; two sources give the older `since`; the wording for 1 second, 40 seconds, 1 minute, 2 minutes, 1 hour, and for one, two and three names. One `down` changes nothing on the page, tile included; the second brings the banner and the tile's `unknown` in the same snapshot. After a login refused: the sentence about the login, no other banner, and no request in the next minute.
  - **The alerts answered, the silences never:** the "Firing alerts" tile has its number, the list its alerts, and the Silences card says "No data yet", not "No silence".
  - **With Alertmanager never answered:** the "Firing alerts" tile says "No data", the card and the Alerts page say "No data yet", and no element of Overview or Alerts reads "0 firing", "No alert is firing" or "No alert matches".
  - A 422 on `clusterPower`: the tile shows Prometheus' sentence, and there is no banner.
  - A chart with a value, then an error: the curve stays, with "Could not refresh".
  - `ChartsOnly` for `c017` (no GPU section), `g042` (four), `zz9` before and after the inventory answers.
  - The demo: every existing test of these pages passes unchanged.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `missing` in `startLive` loses `alertmanager` and `prometheus`.
- [ ] **Step 4: Run** `make check`, `make test-e2e`, `make test-screens`. Expected: PASS, no picture of the demo differs.
- [ ] **Step 5: Commit** in three: `feat(app): say which source has gone quiet`, `feat(overview): draw a live site`, `feat(alerts): show a live site's alerts`.

### Task 2b.6: Against the lab's real tools

**Files:**
- Create: `lab/tests/browser/{alerts,outage}.spec.ts`, `lab/tests/labels.test.ts`
- Modify: `lab/render/{render,prometheus}.ts` and their tests, `lab/compose.test.yml`, `lab/lab.sh`, `tests/make/lab.sh`, `lab/config/bbui/config.json.template`, `lab/config/apache/{httpd,lab}.conf`, `lab/tests/playwright.config.ts`, `lab/tests/browser/live-mode.spec.ts` (Alerts and Overview no longer say "Not connected yet"), `README.md`
- #272 also edits the README, and #132 `lab/compose.test.yml` and the README: small edits in place, nothing reordered.

- **The template** gains `alerts.hostDown` (`alertname=~"HostInstanceDown|DemoHostDown", job=~".+_node_exporter"`) and `alerts.clusterWide` (`SlurmJobsPendingHigh`, `SlurmSchedulerCycleSlow`, `SlurmSchedulerDBDQueueHigh`, `SlurmNoGPUsAvailable`, `SlurmJobFailureRateHigh`, `SlurmPartitionNodesDown`). Only `SlurmNodeCritical` and `SlurmNodeWarning` name a node.
- **The tests variant:** the render also writes `prometheus-tests/`, equal to `prometheus/` but for the node target of `c020` and the BMC target of `c200`, which have no `host` label. No lab test reads those two: `rack.test.ts` needs the label on every BMC of r05 (c129 to c160), and `bmc.test.ts` reads c330. `make lab-check` runs promtool on this copy too. `compose.test.yml` mounts it on `/etc/prometheus`. The count stays 1044 targets.
- **Compression:** the README's Apache example and the lab's Apache compress `application/json` under `/webui/bbui/relay/` (`AddOutputFilterByType DEFLATE application/json` in a `<Location>`, with `mod_deflate` and `mod_filter`, which the lab's `httpd.conf` has to load), and nothing else: BBUI compresses its own files, and the packs' configuration is theirs. The relay's 30 s then have several times less to carry: measure it on a real answer before writing a number. BBUI's server does not change.
- **The outage:** the runner cannot reach docker, so `lab.sh` and the test speak through files in `test-results/lab-outage/`, emptied first. `lab.sh` starts the browser on `outage.spec.ts` in the background. The test writes `ready` once the page shows data. `lab.sh` waits for it (60 s at most), runs `stop prometheus`, and writes `stopped`. The test sees the banner and the data kept, writes `seen`; `lab.sh` runs `start prometheus`; the test sees the banner go. If the test ends early, `lab.sh` stops waiting and returns its status. While it waits, it keeps the browser's pid in `child`, so that a signal still tears the lab down.
- **`stop` and `start` do not go through `spawn`**, which would write over the browser's pid in `child`: a signal that comes during them is handled when they end. When `ready` has not come after 60 s and the test still runs, `lab.sh` says so, tears down and exits 1.
- **It has its own limits:** 3 minutes for the test, since it takes two failures 15 s apart, then a scrape of slurm_exporter (30 s), where the CPU tile comes from. It has its own `outputDir`, since Playwright empties its own at each start and would drop the traces of the first run, and the markers are in another folder.
- **In `tests/make/lab.sh`**, the fake docker answers `stop` and `start`, tells the outage run from the ordinary one, and writes the markers in a folder of its own: `make check` must not empty the one of a real run.
- **It runs last, and alone:** it is a second Playwright project, chosen by name, since `testIgnore` would also drop a file given on the command line. `/prometheus` is a tmpfs in the tests, so the restart loses every series and every alert: after it, the test expects the banner gone and a new value on the CPU tile, not the old curve.

- [ ] **Step 1: Write the failing checks** in `tests/make/lab.sh`: the order `run browser`, `stop prometheus`, `start prometheus`, the teardown when the test fails before `ready`, the error when `ready` never comes, the teardown on a TERM while `lab.sh` waits for a marker, and the exit status.
- [ ] **Step 2: Write the lab tests.**
  - `labels.test.ts`: `hostQuery` for load, memory, temperature and power on `c017`, on `c020` (load) and `c200` (power), sent through the relay as jdoe: one series each, with a value; `gpuNowQuery` on `g042`: four GPUs with `modelName`; `GPU_INVENTORY`: 256 series; the hosts of `fromFederator` and of Prometheus' `up{host!=""}` are the same 488. The relay's `api/v1/alerts` through Apache comes back compressed and parses; with `Accept-Encoding: identity`, as it is (Node's `fetch` asks for gzip by itself). `/api/v1/me` is never compressed.
  - `alerts.spec.ts`: the test posts, with `amPost`, an alert with `host="c017"`, one with `node="c018"` and `instance="mg1:9341"`, one with only `instance="c019-bmc"`, and `SlurmJobsPendingHigh` with `instance="mg1:9341"`. The Alerts page shows c017, c018, c019 and no host, each within 15 s. As akim, the Overview draws the CPU, GPU and power tiles with a number. `/hosts/c017` has four charts with a curve, `/hosts/g042` its GPUs.
  - `outage.spec.ts`, as above. It also checks that no "Firing" notification comes with the page's first answer, nor when Prometheus comes back.
- [ ] **Step 3: Run** `make lab-check`, then `make lab-test`. Expected: the new tests fail before the template and the render change, and pass after.
- [ ] **Step 4: Implement** the render, the template and `lab.sh`.
- [ ] **Step 5: Run them again.** Expected: PASS.
- [ ] **Step 6: Compare** Overview, Alerts, the silent source and a host with the mockup, at 2560 x 1440, on the running lab (**ask the Tech Lead before `make lab-up`**). What waits for PR 3 or 4 is the only difference allowed. Then play the GPU scenario, `make lab-scenario S=gpu`, and watch the alert arrive in BBUI: this is what the maintainer asked to see first.
- [ ] **Step 7: Write** the README: what a live site shows after this pull request, and the settings.
- [ ] **Step 8: Commit** `test(lab): read the lab's Prometheus and Alertmanager in a browser`.

**Before the pull request:** merge the latest `origin/main`; `make check`, `make test-e2e`, `make test-e2e-image`, `make test-screens`, `make lab-check`, `make lab-test`; Base BBUI reads the `lab/` diff; a final review reads the whole branch.

## After PR 2b

Each gets its own plan when the pull request before it merges. What each plan has to settle first:

| PR | To settle in its plan |
|---|---|
| 3, the packs | The CPU and GPU ratios of `Snapshot.metrics`, and `NO_SERIES`, which must not hide the GPU tile when nothing answered; the check that a summary's `pack` is the one asked; `HostDetail` in parts and `watchHosts`; what reads `alerts.bmcDown`, or its removal; the hourly retry of an absent route; `slurm.timeZone`; Settings read only |
| 4, Loki and slurmrestd | The builder of LogQL and the long name lists split at 6000 bytes (nothing before it writes a long URL); `Snapshot.logs` removed; following by polling; the removal of `notConnected.tsx` |
| 5, the packs' actions | `act` as promises in both modes; the entries of `Snapshot.actions` for acknowledge and maintenance; #154 |
| 6, the silences | The relay's two writes and their audit line; the three silences and their reading as one; #153 |
