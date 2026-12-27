# The real sources, plan 3: read the packs

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a live site, the map, Hosts, the host page, Slurm, Operations > Now and Settings show what the site's own packs say, read only, with or without the routes BBUI proposes upstream.

**Architecture:** The packs' cluster-wide lists become reads like the others: one poller each, the normalizers of the demo, a tile that says when a pack is silent or not installed. What only a host's own routes give is read while a page asks for it, through `watchHosts` and `tailConsole`. A page never asks which mode it is in: a missing store, configuration or pack is a value it reads.

**Tech Stack:** React 19, TypeScript, Vitest, Playwright, the lab, the packs' APIs at `bluebanquise/bluebanquise` `dfaa2f15`.

**Spec:** `docs/superpowers/specs/2026-12-22-real-sources-design.md`, called "the spec" below, sections 1, 3, 4, 7, 9 and 10. Mockup: `mockup/real-sources.html`, its screens Now, host and Overview. Issue #262 and its comments. The order of the pull requests is in `2026-12-22-real-sources.md`. Where this plan and `main` differ, `main` is right: it was written on `5c17cfc` and read again on `747ae5d`, with S4b and #122's PR A in, but before its PR B, #272's 2a and S4c. The plan of #272's Operation, `2026-12-24-real-packs-operation.md`, says what 2a changes.

## #262 is three pull requests

One would touch about 90 files and could not be reviewed as a whole. Each of these leaves a working app:

| PR | Title | Waits on | Tasks |
|---|---|---|---|
| 3a | `feat(live): read the packs` | S4c | 1 to 6 |
| 3b | `feat(live): show a host and what needs a hand` | 3a, and #272's 2a for the console | 7 to 12 |
| 3c | `feat(settings): show a live site its settings` | Nothing | 13 |

- **3a** connects the map, the Overview's host tiles and recent actions, the watch list, Hosts and Slurm. Operations, the host page and the two Operations tiles still say "Not connected yet": they need each host's own routes.
- **3b** connects those three. It closes #262 if 3c is in, else 3c does. The first two to merge say `Refs #262`.
- **3c** shares one line of two files with 3a, and can be built beside anything.

## Decisions

I settled the first four on 2026-12-24, and approved the plan with them: one subagent per task, a review after each. The others are choices of detail made while writing it.

1. **Three pull requests**, as above.
2. **`alerts.bmcDown` leaves the spec.** Nothing in BBUI reads a BMC alert by name: a mute BMC comes from Operation's own state. A setting with no reader would be dead code. The specs are corrected with this plan.
3. **A pack that hangs is asked again after 2 minutes, not 10.** The 10 minutes protect the reader from the browser's login window, and a request that hangs may be that window left open. For a pack read every 30 s, 10 blind minutes cost more than one more window every 2. A pack that answers 401 to a good login still waits 10 minutes.
4. **The build does not wait for #272's comparisons.** Supervision has been compared with the real pack, and Operation tried for the plan of its own comparison. For Slurm and the federator I read the sources at the pinned commit. "Read in the packs" has what differs. The one part to wait for is 2a, a fix of the console that 3b reads.
5. **Connections.** A browser keeps 6 to one origin over HTTP/1.1. Prometheus gets 3 (the charts, #122's coverage questions and every poll together), the packs and the federator 2 in all and 1 each, which leaves 1 for Alertmanager and `/me`. So the hosts of `watchHosts` are read one at a time, not 4 as the spec says.
6. **A pack's reads stop together.** When one of them has to wait (a 401, a hang), the others of that pack fail with the same sentence and send nothing. Each would open a login window of its own. **Refined on 2026-12-26:** I leave the whole pack alone at the first hang of a route, and at every 401. When the same route hangs again though the pack has answered another one since, the pack accepts the login and works, so I leave that route alone for its 2 minutes and the rest goes on.
7. **`/me` is asked before a pack's read only if its last answer is more than 5 s old.** A hundred hosts in maintenance would otherwise mean two hundred `/me`.
8. **A pack is "not installed" when its summary is a 404:** at once if it never answered, after two in a row if it did, since Apache may give one while it reloads. Its old data goes then. Its summary is still read every 30 s, its other routes are not. Apache answers that 404, so it costs no password check, and a pack installed later appears by itself. It stays "not installed" while nothing answers in its place: a hang or a 502 after the 404 changes nothing, or a site without Slurm would show its page, and one without Supervision only unknown hosts, at each hiccup of the proxy. Anything else proves that the pack is there, a 401, a 403 and a 500 included, and its failure then shows as any other.
9. **Until an installed Supervision has answered, no host is OK: it is unknown, unless another pack puts it in error or in maintenance.** The OK of the other packs says nothing of what Supervision checks.
10. **A viewer's failed checks come from the summary's text** (`failed: ssh_check_gpu_nvidia`, `error not acknowledged`), which the pack writes for everyone. Otherwise a viewer's Now would show no Supervision error at all. For an operator too, the summary says what fails now, and the list adds what its text cannot say (decision 16).
11. **A viewer never sees who started a maintenance, nor why:** those routes need the operator level. The hosts in maintenance make one row, "In maintenance", with "—" under Who.
12. **A failed check has no age on Now until the store** (S4d), as the spec accepts. The hosts that fail the same check then make one row, whenever each began.
13. **The host page reads each part on its own.** The charts never wait for Supervision. The configuration and the network interfaces are read once and every 10 minutes, not every 30 s.
14. **The Slurm page's CPU and GPU tiles ask the site's `kpis` expressions,** as the Overview's do, and `Snapshot.metrics` goes with `NO_SERIES`. This also settles the GPU tile that hid when nothing answered.
15. **Settings on a live site is one page to read, not the demo's form with its fields locked.** The form edits a draft kept in the browser, which a live site has not. #135 will bring editing, and decide the form then.
16. **Supervision's `api/hosts` is read every 2 minutes, its summary every 30 s.** Both read every host's events again, in one process. Base BBUI measured one such answer with 488 hosts and made-up data: 0.14 s with 4 events a host, 0.42 s with 40, 1.8 s with 200, and the pack never purges them. The summary gives the state and the failed checks of a host out of maintenance. The list adds whether an error is acknowledged when a check fails too, and what fails under a maintenance. **It is read again at once when a summary changes the state or the text of a host,** or it would contradict the summary for 2 minutes: a check that has just failed would read as acknowledged, and an error would be missing under a maintenance started right after it. That is once per summary at most, so every 30 s at worst, the period the spec had. What the summary's text does not tell may still be 2 minutes old: an acknowledge while the check goes on failing, and a check that changes under a maintenance.
17. **The host page does not ask `api/jobs?host=`.** It would be two more requests every 30 s for jobs older than the cluster's last 50. #264 may want it, to follow an action.
18. **A silent Operation or Slurm is left out of the general state** (2026-12-26, while 3a was in review). The spec turned its hosts gray. The federator's README keeps gray for old data and does not use a pack that does not answer: it names it above the map. BBUI now does the same, for a summary whose failure holds, refusals included, as the federator's page does. A summary that was not sent, because a list of its pack hangs or refuses the login, does not count as one (`unasked`): the pack stays in, and its data turns gray with its age. A silent Supervision still turns its hosts gray (decision 9). `isLeftOut` in `src/data/packs.ts` is the rule. `Host.packs` keeps what each pack said last, for its own layer and columns.

## Read in the packs

In the sources at `dfaa2f15`, not seen on a site. The rows on the console come from #272's trial of the real Operation, which did not see the 256 KiB limit:

| Fact | Consequence |
|---|---|
| Supervision's events have a sixth kind, `Note`, written by its own page. `Feed.tsx` finds no icon for it and throws | Task 1 |
| Supervision's summary gives `failed: a, b`, `error not acknowledged`, `maintenance`, `never probed` or `ok` as text | Task 1 |
| A route that does not exist is a 404 in HTML. A host the pack does not have is a 404 in JSON, on every route of that host, `/config` included | Tasks 2 and 8: the route is missing only when the same host's detail has just answered |
| Until Slurm's worker has read Slurm once, `api/hosts` is a 200 with `hosts: []`, `cpus: {}`, `jobs: {}` and `as_of: null`. The summary has no host, and the current time as `as_of` | Task 1: `as_of: null` is no answer yet, or the page would say "Every node is in production". A summary that names no host is no answer either (`reads.slurmSummary.asOf` is null) |
| When its worker cannot read Slurm, the summary is still a 200: `state: "error"`, text `Slurm not read: <why>`, and an `as_of` that ages | The tile shows the text. Hosts turn gray by the rule that exists |
| The console's first answer holds the last 64 KiB, the next ones 256 KiB at most. A host with no log is a 404: `No console log for c001: /var/log/conman/c001.log does not exist (is the host in conman.conf, is conman running?)` | Tasks 8 and 9. The lab never gives that 404: a fixture does |
| The console's `offset` counts the bytes of the file, not those of `text`, which has lost its carriage returns and its colors | Task 8 sends back the one it received, and never computes it |
| Each console line starts with its date, and the notes of `conmand` with `<ConMan>`. A color cut between two answers leaves a few characters such as `[32m` | 2a settles the tones. The characters stay: BBUI cannot tell them from the text |
| `GET api/jobs` exists in Operation and Slurm: the last 50 jobs of the cluster, or of one host with `?host=`. Supervision has none | Task 2, decision 17 |
| Each API is one process, and each request costs a password hash | Decision 5 |

## Global Constraints

- Everything under "Global Constraints" in plans 1 and 2 that is not about one pull request.
- The demo does not change: `make test-screens` finds no difference. Slurm's "CPUs allocated" and "GPUs allocated" tiles come from another query in 3a, and the simulator gives the same last sample by both.
- Read only: `can` stays all false. A control the source cannot serve is absent, not disabled.
- A source that does not answer never reads as zero, as empty or as "all is well".
- Works on today's packs: no `groups` field, 404 on `/config` and `api/groups`. Every page test runs both ways.
- A viewer sends no request to a route of the operator level.
- `src/live/` reads the clock and the timers through its `Clock`.
- Nothing here touches `server/`, `package.json` or the lockfile.
- New settings are read from a mounted `config.json` template only.

## Review Focus

1. **One pack hangs while the others answer.** Alertmanager's lists stay fresh, the other packs too, and no login window opens in a loop. Test: Task 2.
2. **A site without Slurm.** No Slurm page, no Slurm column, no "0 / 0", no step on Slurm, no banner, and its hosts are in production all the same. Test: Tasks 2, 3, 4, 5 and 9.
3. **Supervision never answered.** No "Every host is OK", "Never probed", "Nothing to handle" or "Every node is in production" anywhere. Test: Tasks 3, 5, 9 and 11.
4. **The reader goes from one host to another quickly.** The page never shows the first host's probes or console under the second one's name. Test: Task 8.
5. **A role that changes while the page is open.** A new viewer loses the operator's data and its reads stop; a new operator gets them without a reload. Test: Task 2.
6. **A drain written by a Slurm server in another zone,** in summer and in winter. Its age is right to the second. Test: Task 1.

## The files, and who else edits them

| PR | Files |
|---|---|
| 3a | **New:** `src/data/{readError,packs}.ts`, `src/live/packs.ts`, `src/live/fixtures/{supervision,operation,slurm}*.json`, `lab/tests/browser/packs.spec.ts`. **Data:** `src/config.ts`, `src/data/{model,wire,outages,feed}.ts`, `src/data/normalize/{index,parts,summaries,supervision,slurmNodes,jobs,metrics}.ts`, `src/data/fixtures/snapshot.ts`, `src/sim/index.ts`, `src/sim/serialize/{index,metrics}.ts`. **Live:** `src/live/{index,reads,queries,http,poller,gate}.ts`, `src/live/fixtures/site.ts`. **App:** `src/app/{startLive,site,pages,routes}.ts*`, `src/app/{notConnected,hostRoute,Palette,WatchList,Notifications}.tsx`. **Components:** `src/components/{eventLooks.ts,mapLayers.ts,ClusterMap.tsx,ActionsTable.tsx}`. **Pages:** `src/pages/{Overview,Hosts,Slurm}.tsx`, `src/pages/overview/{Kpis,MapCard,RecentActions,SourceTiles}.tsx`, `src/pages/hosts/{HostsTab,GroupsTab}.tsx`, `src/pages/hosts/useProbeGroups.ts`, `src/pages/slurm/{Kpis,Jobs,OutOfProduction,Partitions,SlurmActions}.tsx`, `src/pages/alerts/unanswered.ts`, `src/pages/host/ChartsOnly.tsx`, `src/pages/fixtures/livePage.tsx`, `src/pages/operations/fixtures/ops.ts`. **Lab and docs:** `lab/tests/browser/live-mode.spec.ts`, `lab/config/bbui/config.json.template`, `README.md`, `CLAUDE.md`, `docs/monitoring-requirements.md` |
| 3b | **New:** `src/live/{hosts,console}.ts`, `src/data/{hostEvents,probeOutput}.ts`, `src/data/useConsole.ts`, `src/live/fixtures/host*.json`, `lab/tests/browser/{host,now}.spec.ts`. **Deleted:** `src/pages/host/ChartsOnly.tsx`. **Data:** `src/data/{model,source,production,hostJournal,verdict,systemStates,runAction}.ts`, `src/data/normalize/{index,supervision,console}.ts`, `src/data/fixtures/hosts.ts`, `src/sim/{index,operation}.ts`. **Live:** `src/live/index.ts`, `src/live/fixtures/site.ts`. **App:** `src/app/{startLive,site}.ts`, `src/app/{notConnected,hostRoute,routes,Shell}.tsx`. **Pages:** `src/pages/{Host,Operations,Overview}.tsx`, `src/components/Console.tsx`, `src/pages/host/{sections.ts,production.ts,attention.ts,HostActionDialogs,HostPageHeader,SectionLinks,SectionPage,OverviewTab,JobsTab,HostLogs,Probes,ProbesSummary,ProbeSources,Drift,IdentityCard,Inventory,InventoryTab,GpusCard,JobsCard,HostJobs,LatestLogs,JournalCard,JournalPage,JournalLines,TodoCard,NextLine}*`, `src/pages/operations/{useOperations,issues,stages,facts,params}.ts`, `src/pages/operations/{NowTab,StageCounters,StaleNotices,ItemsTable,IssuePanel}.tsx`, `src/pages/overview/OperationsTiles.tsx`, `src/pages/operations/fixtures/{ops,source}.ts`, `src/pages/fixtures/livePage.tsx`. **Lab and docs:** `lab/tests/browser/{alerts,live-mode}.spec.ts`, `README.md`, `CLAUDE.md`, `docs/monitoring-requirements.md` |
| 3c | **New:** `src/pages/settings/{ReadOnlySettings,ConfigFileCard}.tsx`. `src/pages/Settings.tsx`, `src/pages/settings/tabs/DataTab.tsx`, `src/app/configOverridesContext.ts`, `src/app/{startLive,site,pages}.ts`, `src/app/notConnected.tsx`, `src/pages/fixtures/livePage.tsx`, `lab/tests/browser/settings.spec.ts` (new), `README.md` |

The test beside each file is part of its row.

| With | 3a | 3b | 3c |
|---|---|---|---|
| **#122 PR B** | `src/data/model.ts`, `src/live/index.ts`, `src/sim/index.ts`, `README.md` | `src/data/{model,source}.ts`, `src/live/index.ts`, `src/sim/index.ts`, `README.md` | `README.md` |
| **#272 2a** | `src/sim/index.test.ts` | `src/data/normalize/console.ts` and its test, `src/sim/operation.ts`, `src/sim/index.test.ts` | None |
| **#272 2b** | `README.md`, `CLAUDE.md` | `README.md`, `CLAUDE.md`, and the path of `lab/packs/recorded/supervision.real.json` | `README.md` |
| **S4c** (#133) | `src/sim/index.ts`, `src/live/index.ts`, `src/pages/operations/fixtures/ops.ts`, `src/pages/Slurm.test.tsx`, `src/app/Palette.test.tsx` | `src/data/{source,runAction}.ts`, `src/sim/index.ts`, `src/live/index.ts`, `src/pages/operations/{NowTab,IssuePanel}.tsx`, `src/pages/operations/fixtures/`, `src/pages/host/HostActionDialogs.tsx`, `src/pages/Host.test.tsx` | None |
| **S4d** (#133), after 3b | `src/live/{index,reads,http}.ts` | `src/live/index.ts`, `src/data/source.ts`, `src/sim/index.ts`, `src/pages/Operations.tsx`, `src/pages/operations/NowTab.tsx`, `src/pages/overview/OperationsTiles.tsx`, the host page | `README.md` |
| **#263**, after 3b | Nearly all of `src/data` and `src/live`, `src/pages/{Overview,Slurm}.tsx`, `src/pages/slurm/{Kpis,Jobs}.tsx`, `src/app/{startLive,site,notConnected}*` | `src/data/hostJournal.ts`, `src/pages/host/{LatestLogs,JobsCard,JournalCard}.tsx`, `src/pages/host/SectionPage.tsx` | `src/app/{startLive,site,notConnected}*` |
| **#268** | `README.md` | `README.md` | `README.md` |

- **The order:** #122 PR A (#287) is in. Then #272's 2a and #122 PR B side by side, S4c, 3a, 3b, S4d, #263. 3c can start at any time.
- **Why it holds:** 3a and #122 PR B both change `src/live/index.ts`, and so does S4c. 3b needs 2a, which settles the console's text, and S4c, which rewrites the calls of the pages it changes.
- **2b comes after 2a, when its files are free.** It is in: the recorded run is `recorded/supervision.real.json`, the path that 3b reads.

---

## PR 3a: the packs' lists (`feat/live-packs`, worktree `../bluebanquise-ui-live-packs`)

### Task 1: What a pack can say, in the data layer

**Files:**
- Create: `src/data/readError.ts`, `src/data/packs.ts`
- Modify: `src/data/{model,wire,outages,feed}.ts`, `src/data/normalize/{index,parts,summaries,supervision,slurmNodes,jobs}.ts`, `src/components/eventLooks.ts`, `src/config.ts`, `src/live/poller.ts`, `src/live/{http,gate}.ts` (imports), `src/sim/index.ts`, `src/data/fixtures/snapshot.ts`, `src/app/Notifications.tsx` (it reads `packJobs`: "no data yet" is now while neither Operation nor Slurm has answered)
- Test: beside each

**Interfaces — produces:**

```ts
// data/readError.ts: moved from live/http.ts, so that a page can read `kind`
export class ReadError extends Error {
  constructor(kind: FailureKind, message: string, options?: { waitMs?: number; refusedLogin?: boolean });
}
// model.ts
ReadFailure.refusedLogin: boolean;            // replaces the end of a sentence in outages.ts
ReadId: … | 'supervisionHosts' | 'slurmHosts' | 'operationJobs' | 'slurmJobs'; // no more 'packJobs'
ClusterEvent['kind']: … | 'Note';
// packs.ts
/** False for a pack whose summary is a 404 (decision 8). True while it has not answered. */
export const isInstalled = (tile: SourceTile): boolean;
// normalize/parts.ts
WireParts.packJobs: Record<PackId, Part<PackJob[]>>;
// normalize/slurmNodes.ts: `timeZone` null is the browser's own
export function reasonTime(text: string, timeZone: string | null): number | null;
// normalize/summaries.ts
/** What Supervision's text says of a host it finds in error. */
export function failuresOf(text: string): { failed: string[]; latched: boolean };
// config.ts
slurm: { …; timeZone: string | null };        // an IANA name, null by default
// normalize/index.ts
fromWire(parts, now, refresh, rules, slurmTimeZone: string | null = null)
```

- **Not installed:** a summary part whose failure is `absent` counts as no data, from the first when it had none, from the second in a row when it had some. The first of the two changes nothing on screen. Its tile then has `state: 'unknown'`, `asOf: 0` and that failure.
- **404s are counted apart** in the poller: `failure.count` puts a 403 and a 404 in one row today, so a 403 then a single 404 would make two.
- **The lists of a pack that is not installed count for nothing,** its hosts and its jobs, or the last ones it gave would stay: reasons and partitions of nodes, errors to acknowledge, actions. In any case a host with no entry in Supervision's summary has `latched: false` and `failed: []`.
- **Supervision installed and never answered:** every host of the inventory has `packs.supervision: 'unknown'`. Operation and Slurm keep no key for it: not every host has a BMC or runs Slurm.
- **Each pack's jobs have a state of their own.** An Operation that never answered hides neither Slurm's actions nor their notifications. The feed takes the jobs that had already ended pack by pack, at the first answer of each: today it does so once for all, and the second pack's old jobs would be told as new. Supervision has no such list on a real site: its jobs, which only the demo has, are taken with the first snapshot.
- **A pack's tile and the banner** take the failures of all its reads: the summary, the hosts, the jobs. The one that began first shows. A list never asked, as for a viewer, counts for nothing.
- **`Note`:** neutral, the `StickyNote` icon, "Note". A kind BBUI does not know becomes a `Note` whose text starts with the kind: `Reboot: <message>`.
- **HTTP 500** becomes `unreadable`, since something answered, and the banner's wording for that kind is already right. 502, 503 and 504 stay `down`: a proxy says them of a stopped service.
- **"No new data for"** in the sentence of a refused login counts from the source's last answer: `Outage` gains `lastAnswer: number | null`.
- **Slurm not read yet:** `SlurmHosts.as_of` becomes nullable. While it is null, `reads.slurmHosts.asOf` is null too: the list has not answered. `cpus` and `jobs` may be empty objects, and nothing reads them.

- [ ] **Step 1: Write the failing tests:**

```ts
it.each([
  ['2026-07-01T12:00:00', 'Europe/Paris', '2026-07-01T10:00:00Z'],
  ['2026-12-24T12:00:00', 'Europe/Paris', '2026-12-24T11:00:00Z'],
  ['2026-12-24T12:00:00', 'America/New_York', '2026-12-24T17:00:00Z'],
  ['2026-12-24T12:00:00', 'Etc/UTC', '2026-12-24T12:00:00Z'],
])('%s in %s', (text, zone, iso) => {
  expect(reasonTime(text, zone)).toBe(Date.parse(iso));
});
it('gives a time for an hour that the clocks skip', () => {
  expect(reasonTime('2026-03-29T02:30:00', 'Europe/Paris')).not.toBeNull();
});
expect(failuresOf('failed: check_ping, ssh_check_gpu_nvidia'))
  .toEqual({ failed: ['check_ping', 'ssh_check_gpu_nvidia'], latched: false });
expect(failuresOf('error not acknowledged')).toEqual({ failed: [], latched: true });
expect(failuresOf('ok')).toEqual({ failed: [], latched: false });
```

  And: a summary with a 404 gives no key, no state and a tile that `isInstalled` refuses, without earlier data, and at the second one with some; a 403 then one 404 keeps the data, and a second 404 drops it; Supervision with a host in error, then two 404s, leaves that host with `latched: false` and `failed: []`, and the same for Slurm leaves no reason and no partition; an installed Supervision that never answered makes a host that Slurm calls OK unknown; a host the summary calls OK has no failed check and no error to acknowledge, whatever an older list says; one the summary finds failing takes the checks of the text and `latched` of the list; one in maintenance takes both from the list; an `api/hosts` of Slurm with `as_of: null` leaves `reads.slurmHosts.asOf` null; an event of kind `Note` and one of kind `Reboot` are drawn by `Feed` without an error; `validateConfig` refuses `slurm.timeZone: 'Paris'` with "slurm.timeZone must be a time zone, such as Europe/Paris" and keeps null; `outagesOf` names Supervision when its summary answers and its list fails twice, and finds no outage for a viewer whose lists were never asked; the sentence of a refused login, by the field and with another text.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data src/components src/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The offset of a zone comes from `Intl.DateTimeFormat`, computed twice: once for the time read as UTC, once for the result.
- [ ] **Step 4: Run** the same with `src/live src/sim src/pages`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(data): say when a pack is silent, absent or partly read`.

### Task 2: The packs' reads

**Files:**
- Create: `src/live/packs.ts`, the fixtures
- Modify: `src/live/{index,reads,queries,http,gate}.ts`, `src/live/fixtures/site.ts`
- Test: `src/live/{packs,index,http,gate}.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:

```ts
// gate.ts: `first` goes before those that wait, and does not fail with them
export type Gate = <T>(signal: AbortSignal, ask: () => Promise<T>, options?: { first?: boolean }) => Promise<T>;
/** `together`: when one finds the tool down, those that wait fail with it. False for a gate that several tools share. */
export function createGate(limit: number, options: { together: boolean }): Gate;
// http.ts
export const HUNG_WAIT_MS = 120_000;    // after 35 s with no answer from a pack or the federator
export const LOGIN_FRESH_MS = 5_000;
// packs.ts
export type PackServer = PackId | 'cluster';
/** One `Http` per pack: one request at a time to each, two in all, and one wait for all its reads. */
export function createPacks(deps: { http: Http; clock: Clock }): (server: PackServer, options?: { first?: boolean }) => Http;
export const ABSENT_ONCE_MS = 60_000;   // how long a proposed route is left alone after a 404
export const ABSENT_MS = 3_600_000;     // and after two in a row
```

| Read | URL | Period | Level |
|---|---|---|---|
| Summaries | `/webui/<pack>/api/summary` | 30 s | viewer |
| Slurm's nodes | `/webui/slurm/api/hosts` | 30 s | operator |
| Supervision's hosts | `/webui/supervision/api/hosts` | 2 min, and when a summary changes a host | operator |
| Operation's and Slurm's jobs | `/webui/<pack>/api/jobs` | 30 s | operator |
| `queryProbeGroups` | `/webui/supervision/api/groups` | When asked, kept 10 min | operator |

- **Two gates, one in the other:** each pack has its own, of 1, where the reads that wait fail with the one that has to wait (a 401, a hang). A failure with no wait, a 502, is of its own read, and the summary goes before the lists. The common one, of 2, only counts: Slurm's read that waits there while Operation hangs goes out when a place is free, and never fails with Operation's sentence.
- **A summary is checked:** `contract` is 1, `pack` is the one asked, `hosts` is an object, then its normalizer. Another pack's summary is `unreadable`.
- **A pack's other reads** start with the first answer of its summary, and stop while that is a 404.
- **Supervision's list follows its summary** (decision 16): each answer of the summary is compared with the one before, by the `state` and the `text` of each host, a host that comes or goes included. `as_of` does not count: it moves at each pass. One difference or a hundred, the list is read again once, through the `refresh` of its poller. That does nothing while the list waits for its turn, and it need not: the pack answers one request at a time, so the list leaves after the summary. Nor does it while the pack is left alone, or for a viewer.
- **Not installed lasts** (decision 8): from the 404 that settles it, `fromWire` gets the summary's part as that 404 left it, while the failures are `down` without `refusedLogin`. Any other answer ends this, and the data from before the 404 does not come back with it.
- **By role:** `wanted()` of `src/live/index.ts` names the reads to run, so the role goes there. The operator's reads run while `session.get().role` is not `viewer`, and follow `session.subscribe`. For a viewer their parts are `NO_PART`, whatever was read before.
- **Hidden tab:** the packs stop, as Prometheus does.
- **Every poll of Prometheus** goes through the gate of the charts, with `first`: the alerts, the GPUs, and the alert rules, which already go through it since #287, without `first`. `queryCovered` stays as it is. The gate is made in `src/live/index.ts`, whose `AT_ONCE` and its comment then count every read of Prometheus.
- **`queryProbeGroups`:** visits together share one request. A 404 rejects with the kind `absent`. It is remembered for a minute, since Apache may give one while it reloads, and for an hour after a second one in a row.

- [ ] **Step 1: Write the failing tests** on the fake clock and the fake `fetch`:
  - the URLs and periods of the table, for an operator and for a viewer, over 2 minutes;
  - Operation hangs: over 3 minutes, Supervision and Slurm answer every 30 s, Alertmanager every 10 s, and at most 5 requests to Prometheus and the packs are out at any time; the next request to Operation leaves 2 minutes after the first was given up, and none of its other reads goes out meanwhile;
  - Operation and the federator hang, and hold both places: Slurm's read waits, then goes out and answers. It has no failure meanwhile;
  - Prometheus hangs with four charts on the page: never more than 3 requests to it, its three polls included;
  - a 401 of Slurm's summary to a good login: one request to Slurm in 10 minutes, all its reads fail with "refused a login that BBUI accepts", and `refusedLogin` is true;
  - ten pack reads in 5 s ask `/me` once; one 6 s later asks again;
  - Slurm's summary is a 404 in HTML: no request to its other routes; when it answers 200, they start;
  - Slurm's summary is a 404, then hangs, then is a 502 twice: `isInstalled` stays false and no outage names Slurm. The same for Supervision: no host turns unknown. Then a 401: the pack is installed, and its tile says that it refused the login;
  - Supervision's summary takes c017 from `ok` to `failed: check_ping`: `api/hosts` is asked at once, and the host is `latched` with its answer. The next summary is the same but for its `as_of`: nothing more until 2 minutes after that answer. Three hosts that change in one summary make one request;
  - for a viewer, a summary that changes asks for nothing;
  - an operator becomes a viewer: `failed` comes from the summary's text, `slurmReason` is empty, no request to an operator's route; back to operator, they run at once;
  - Operation's jobs answer with three jobs that had ended before the page opened, then Slurm's a minute later with two: no notification. A Slurm job that ends after that makes one, while Operation is silent;
  - Supervision answers with `pack: "slurm"`: `unreadable`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/live`. Expected: FAIL.
- [ ] **Step 3: Implement.** The fixtures come from the lab's site, cut to the ten hosts the other fixtures know.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): read the packs`.

### Task 3: The Overview, the map and the shell

**Files:** `src/app/{startLive,site,pages,routes,hostRoute,notConnected,Palette,WatchList}*`, `src/pages/Overview.tsx`, `src/pages/overview/{Kpis,MapCard,RecentActions,SourceTiles}.tsx`, `src/components/{mapLayers.ts,ClusterMap.tsx,ActionsTable.tsx}`, `src/pages/host/ChartsOnly.tsx`, `src/pages/fixtures/livePage.tsx`, their tests and `src/pages/Overview.live.test.tsx`.

- `SitePart` loses `supervision`, `operation` and `slurm`, and gains `hostDetails`, "the details of each host": Operations, the host page's card and the Overview's Operations tiles need it until 3b. `MISSING` and `NOT_READ` are now `hostDetails`, `loki`, `slurmrestd`.
- **`usePageAccess`** says `absent` for `/slurm` when Slurm is not installed. The route goes through `OnSite`, the tile's button through `usePageAccess`.

| Where | What it shows |
|---|---|
| A pack's tile | Not installed: "Not installed on this site", no badge, no age, no button. Refused: "Your account cannot read Supervision." |
| Hosts OK | "No data yet" until the inventory has answered, and while Supervision is installed and has never answered, whatever the other packs did. Without Supervision, one installed pack that answered is enough |
| Power state | Absent when Operation is not installed: the tile gives the power alone |
| The map | No layer for a pack that is not installed. The legend of Supervision's layer says "No data yet", not "Never probed", until the pack has answered. The alerts' layer says "No data yet", not "No alert", while Alertmanager never answered |
| Recent actions | The jobs of the packs that answered. Empty: "No data yet from Operation", or the pack it waits for. Absent when neither Operation nor Slurm is installed. Its subtitle and its empty text name the installed packs, and Supervision only with `can.actions`: that pack keeps no list of its jobs, so only those BBUI starts can show |
| The watch list, the palette | They wait as Hosts OK does: no state beside a host meanwhile. The watch list keeps the hosts that another pack puts in error or in maintenance |

- [ ] **Step 1: Write the failing tests** with `openLive`, as operator and as viewer: each row above; a site with Supervision only; every pack down since the page opened, where no element reads "OK", "None", "Never probed", "0 need a look" or "No action yet"; the sidebar, the palette, `g s` and `/slurm` without Slurm.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/app src/pages/overview src/pages/Overview.live.test.tsx src/components`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again,** with `src/pages/Overview.test.tsx`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(overview): draw the packs of a live site`.

### Task 4: Hosts, and the filters that need a pack

**Files:** `src/pages/Hosts.tsx`, `src/pages/hosts/{HostsTab,GroupsTab}.tsx`, `src/pages/hosts/useProbeGroups.ts`, `src/pages/alerts/unanswered.ts`, their tests and a new `src/pages/Hosts.live.test.tsx`.

- The columns and filters of a pack that is not installed are absent, as Rack is with `knownFacts`.
- Before the host list: "No data yet", neither "0 hosts, 0 need a look" nor "No host matches these filters". A power state that is stale reads "Unknown", as on the map.
- `useProbeGroups` gives `error: { message: string; kind: FailureKind | null } | null`. Kind `absent`: no Groups tab, no count, and `?tab=groups` opens the list. Kind `refused` shows on the Hosts list too: "Your account cannot read the groups' probes."
- **Alerts:** an active `partition` filter with `reads.slurmHosts.asOf` null waits for "the Slurm pack", through `unanswered`. For a viewer, or with Slurm not installed, it says "The partitions of the hosts are not known here: this filter matches nothing." So do `rack` and `hw` when no host has one and no alert matches.

- [ ] **Step 1: Write the failing tests:** each line above, and `?group=fn_gpu` on a site without `api/groups`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/hosts src/pages/Hosts.live.test.tsx src/pages/Hosts.test.tsx src/pages/alerts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `unanswered` takes `canRead` and `isInstalled` as two arguments, not the role.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(hosts): list the hosts of a live site`.

### Task 5: Slurm

**Files:** `src/pages/Slurm.tsx`, `src/pages/slurm/{Kpis,Jobs,OutOfProduction,Partitions,SlurmActions}.tsx`, `src/data/{model,wire}.ts`, `src/data/normalize/{index,parts,metrics}.ts`, `src/sim/serialize/{index,metrics}.ts`, their tests and a new `src/pages/Slurm.live.test.tsx`.

- "CPUs allocated" and "GPUs allocated" use `useTile` of the Overview: a failure says so, and the GPU tile is absent only when the series is (`absent`). These tiles draw no chart, so what they say of a failure or a wait is the headline's query alone; the range only says whether the series exists. `Snapshot.metrics`, `WireParts.metrics`, `ClusterMetricsWire`, `fromClusterMetrics` and `NO_SERIES` go, with what only they used in `src/sim/`: `clusterMetrics` goes, `clusterSeries` and its scales stay in `src/sim/metrics.ts`, since `queryRange` reads them.
- The tiles and lists of the pack say "No data yet" until `reads.slurmHosts` has answered: no "0 / 0", "0 partitions", "Every node is in production". A stale summary gives no count.
- "No partition in the Slurm data" names the Slurm pack, not slurmrestd. The header's period comes from the summary's `refresh`.
- Jobs: the card is `Needs part="slurmrestd"`, and its tile is absent, until #263.
- Slurm's actions: "No data yet" while `reads.slurmJobs` has no answer, whatever Operation does. "Drains and resumes show up here as soon as one is run" stays, since anyone can run one.
- The page's readers of `slurmReasonAt` do not change: the zone is settled in the normalizer.

- [ ] **Step 1: Write the failing tests:** each line above; a node drained at 12:00 in Paris, read in a browser in UTC with `slurm.timeZone` set, shows the right age; the pack's "Slurm not read: …" on its tile, and the nodes gray, since the pack answers.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/slurm src/pages/Slurm.live.test.tsx src/pages/Slurm.test.tsx src/data/normalize src/sim/metrics.test.ts src/sim/serialize`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again,** then `make typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(slurm): show the nodes of a live site`.

### Task 6: Against the lab's packs

**Files:** `lab/tests/browser/packs.spec.ts` (new), `lab/tests/browser/live-mode.spec.ts`, `lab/config/bbui/config.json.template` (`"timeZone":"Etc/UTC"` under `slurm`: the lab's containers run in UTC), `README.md`, `docs/monitoring-requirements.md`.

- [ ] **Step 1: Write the lab tests.** As jdoe: the map draws 488 hosts, Hosts lists 488, one filter on `error` agrees with Supervision's `api/hosts`; Slurm shows the partitions and the drained nodes with their reasons; after a drain sent to the pack by the test, Recent actions has it within 35 s, with its author, and the node's drain is less than 2 minutes old in a browser whose `timezoneId` is `Asia/Tokyo` (with UTC, the test would pass without the setting). As akim: the map, the hosts and no request to `api/hosts` or `api/jobs` of a pack (`page.on('request')`). With the proposed routes switched off through `POST /lab/api/proposed`: no Groups tab, no Rack column, no error on the console. An `afterEach` resumes the node and switches the routes back on, as `federator.test.ts` does: the tests share one site.
- [ ] **Step 2: Correct** `live-mode.spec.ts`: Hosts and Slurm show their content, Operations and Logs "Not connected yet".
- [ ] **Step 3: Run** `make lab-test`. Expected: PASS.
- [ ] **Step 4: Compare** Overview with the mockup at 2560 x 1440 on the running lab (**ask the Tech Lead before `make lab-up`**). With the packs' four reads added, count the browser's requests over a minute, and stop one pack's API to see the banner and the other tiles.
- [ ] **Step 5: Write** the README (what a live site shows now, `slurm.timeZone`), `docs/monitoring-requirements.md`, and the two places of `CLAUDE.md` that say what a live site reads: its first paragraph and the line on `src/live/`.
- [ ] **Step 6: Commit** `test(lab): read the lab's packs in a browser`.

---

## PR 3b: a host, and Now (`feat/live-host`, worktree `../bluebanquise-ui-live-host`)

**Settle first: the gray flash on return to a hidden tab** (my decision, 2026-12-26). The reads stop while the tab is hidden. After more than three refresh periods, 90 s for Slurm, the hosts of a pack are gray for about a second on return, until the packs answer. 3a leaves it so. 3b starts with it, before Task 7. Built: when the tab hides, or the machine sleeps, the hosts of each pack that was answering are judged at the time its reads stopped, until its summary answers or has a failure that holds after the return: a silence from the second in a row, a refusal or a time limit at once. A laptop that wakes before its Wi-Fi thus keeps its states through one failed read, and a question from before the pause ends nothing, whether it is answered or fails, unless the pack refuses it. The states are kept for 35 s at most, the time limit of one read, counted over all the times the tab is shown. A summary that was not asked, because a list had its pack left alone, keeps them too. A pack already silent before is judged at the present time, as always, and one that then stays silent follows decision 18. Now's notices and counters, and the Overview's two tiles, call the data of a pack old by that same time. The tiles tell the real age of the data all along.

**Then the route that hangs** (Task 8). In 3a, while a list of Slurm hangs, its summary is read about every 2 min 30, and its nodes are gray about half of the time. Built, before Task 7: decision 6 as refined. After the first hang and its wait, the summary is read every 30 to 65 s, the other list too. The data can already be up to one refresh period old when it is read, so the nodes may still turn gray for a few seconds.

**Decided in Task 9:** a node whose Slurm data is old keeps "State unknown" on its page, even where the node map says OK. Production asks whether Slurm takes jobs there, which Slurm alone knows, while the map shows the general state. A host outside Slurm is not touched.

### Task 7: A host in parts

**Files:**
- Create: `src/data/hostEvents.ts`, `src/data/useConsole.ts`
- Modify: `src/data/{model,source,runAction}.ts`, `src/data/normalize/{index,supervision,console}.ts`, `src/data/fixtures/hosts.ts`, `src/sim/{index,operation}.ts`, `src/live/index.ts`, `src/components/Console.tsx`, `src/pages/Host.tsx`, `src/pages/operations/useOperations.ts`, `src/pages/operations/fixtures/{ops,source}.ts`, what the compiler names, and the tests that build a `DataSource`
- Test: `src/data/{source,hostEvents}.test.ts*`, `src/data/normalize/{supervision,console}.test.ts`, `src/sim/index.test.ts`

**Interfaces — produces:**

```ts
// model.ts
export interface HostDetail {
  status: 'ready';
  host: Host;
  inventory: InventoryHost;
  /** null until the pack has answered, and for a host it does not watch. */
  supervision: {
    lastProbe: number | null; probes: ProbeResult[]; config: ProbeConfig | null; latched: boolean;
    /** `since` is null when the pack gives no start. */
    maintenance: { since: number | null; by: string; reason: string } | null;
  } | null;
  /** What the packs' own routes say of this host, newest first. */
  events: ClusterEvent[];
  /** null on a site that has no store. */
  store: HostStore | null;
  reads: Record<'supervision' | 'events' | 'config' | 'inventory', ReadState>;
}
/** 'loading' until the host list answers; null for a host it does not have. */
export type HostRead = HostDetail | { status: 'loading' } | null;
export type ConsoleRead = { lines: ConsoleLine[]; asOf: number | null; failure: ReadFailure | null };
ConsoleLine gains id: number;

// source.ts: DataSource
hostDetail(name: string): HostRead;
/** Reads these hosts until the returned function is called. A viewer's call reads nothing. */
watchHosts(names: readonly string[], depth: 'page' | 'maintenance'): () => void;
/** Follows a host's console until the returned function is called. */
tailConsole(host: string, onChange: (read: ConsoleRead) => void): () => void;

// normalize
fromSupervisionHost(detail: SupervisionHostDetail, config: ProbeConfig | null): NonNullable<HostDetail['supervision']>;
/** `open`: the last line has no line feed yet. `nextId`: an id is never used twice, after a `reset` too. */
export type ConsoleText = { lines: ConsoleLine[]; open: boolean; nextId: number };
export const NO_CONSOLE: ConsoleText;
/** The text after `next`, from the start on `reset`. */
export function appendConsole(before: ConsoleText, next: OperationConsole): ConsoleText;
export const CONSOLE_LINES_MAX = 5_000;

// hostEvents.ts: the host's events in the snapshot and in its detail, each once over the two, by id
export function hostEvents(events: readonly ClusterEvent[], detail: HostDetail): ClusterEvent[];
```

- `HostDetail.console` goes: the Console section uses `useConsole(host)`, over `tailConsole`.
- **`appendConsole` replaces `fromConsole`,** and `consoleOf` leaves the simulator, whose `tailConsole` reads `consoleWire`. It keeps `toneOf` as 2a leaves it, with the tests of both. A line that goes on takes its tone from its whole text: `[  O` then `K  ] Started` is `ok`.
- **With no `config`,** the checks are those of the last pass: `ssh` first when `probes.ssh` is not null, the probes in the pack's order with the arguments the pass gives, `drift` last when it is there.
- The simulator gives every part, `reads` at `w.now`, `events` as the snapshot has them, `watchHosts` does nothing, and `tailConsole` calls back at once, then each second, with the same `lines` when no text came.
- The live source gives `loading`, then `supervision: null` and `store: null`, until Task 8.

- [ ] **Step 1: Write the failing tests:** the checks of a pass without `config`, from `lab/packs/recorded/supervision.real.json` (cases `no-ssh/host`, `gpu-xid/host`): SSH failed, then the skipped probes; `appendConsole` with `abc` then `def` (one line), `abc\n` then `def` (two), a `reset`, and 5,200 lines, where the ids of the lines that stay do not change, and a dated line cut in the middle of its `[  OK  ]`; `hostEvents` gives an event found on both sides once; the simulator's `hostDetail` for a known and an unknown host.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data src/sim/index.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement,** then follow the compiler. Callers that need a detail test `detail?.status === 'ready'`.
- [ ] **Step 4: Run** `make check` and `make test-screens`. Expected: PASS, no picture differs.
- [ ] **Step 5: Commit** `refactor(data): read a host in parts`.

### Task 8: A host's own routes

**Files:**
- Create: `src/live/hosts.ts`, `src/live/console.ts`, the fixtures
- Modify: `src/live/index.ts`, `src/live/fixtures/site.ts`
- Test: `src/live/{hosts,console,index}.test.ts`

**Interfaces — produces:**

```ts
export function createHosts(deps: {
  routes: Reads['hostRoutes']; packs(server: PackServer): Http; clock: Clock; now(): number; changed(): void;
  /** Whether this server may be asked about this host. */
  ready(server: PackServer, host: string): boolean;
  /** What the summary and `api/hosts` say of a host: in maintenance, it is read again when it changes. */
  said(host: string): { state?: string; checks?: string };
}): {
  watch(names: readonly string[], depth: 'page' | 'maintenance'): () => void;
  detail(host: string): Pick<HostDetail, 'supervision' | 'events' | 'reads'> & { interfaces: FederatorInterface[] | null };
  start(): void; stop(): void; refresh(): void;
  retry(server: PackServer): void; drop(server: PackServer): void;
};
// data/production.ts, which the page reads too
export const MAINTENANCE_MAX = 100;
```

| Route | `page` | `maintenance` |
|---|---|---|
| Supervision `hosts/<host>`, `hosts/<host>/events` | At once, then every 30 s | At once, when `said` changes, and after 5 min |
| Supervision `hosts/<host>/config` | At once, then every 10 min | Never |
| Federator `hosts/<host>` | At once, then every 10 min | Never |
| Operation `hosts/<host>/console` | Every 5 s, and every 30 s once its failure holds, from the last `offset` and `inode`, while the Console section shows | Never |

- **A route that hangs, settled first.** These routes and the console go through the same `createPacks` as the lists. Built before Task 7: the first hang of a route leaves its whole pack alone for 2 minutes, and that route comes back after the others of its server. While it goes on hanging and the pack answers another route, it alone is left alone. `createPacks` keeps this memory in the `Http` it returns, so each route, or family of routes, takes one and keeps it: one for the details of all hosts, not one per host. A family waits as one, and the hang of a URL is forgotten when that URL answers, not another of its family.
- **`first`** is for the summaries and the host list only: no route of a host takes it.
- **A wait** reaches the caller as `ReadError.waitMs`. The poller honours it, and so must a reader without one.
- **By role:** the reads of `watchHosts` and `tailConsole` stop for a viewer, through `stop()`. `sessionChanged` drops their data when the operator becomes a viewer, and `summaryRead` drops a pack's host details when the pack becomes absent.
- **One request at a time.** The `page` hosts go before the `maintenance` ones, and the pollers of Task 2 between two of them.
- **Two watchers of one host** make one read, at the deeper depth. A host nobody watches keeps its last answers for 5 minutes, then loses them.
- **Past 100 hosts in maintenance,** the first 100 by name are read.
- `said` is the state of the summary, and `latched` and `failed` of `api/hosts`, without `last_probe`, which changes at each pass. Every host that is kept is compared. When the state changes, what was read of the host is dropped, so it reads as unread; when only its checks change, who and why stay while it is read again. A page that shows the host keeps what it has, and reads it every 30 s: a change that no answer has followed counts when the page leaves. A maintenance that ends and another that starts between two reads of the summary cannot be seen.
- **A failure.** A page asks again after 30 s at most. A host in maintenance does so until the failure holds, then every 5 min. A summary that answers again brings the silent routes forward, the hosts in maintenance once in 5 minutes at most. A return to the tab, or from sleep, reads the hosts of a page at once: those in maintenance keep their wait.
- **`/config` is a 404 while the detail has answered:** the site has no such route. No host asks it for a minute after one such 404, for an hour after two in a row. The detail is a 404 too: the pack does not watch this host, `reads.supervision.failure.kind` is `absent`, and nothing is concluded about the route.
- `ip4` may be an empty string. The first interface that has an address gives `ip`, the first of those whose name starts with `ib` gives `ibIp`. `bmcIp` stays null.
- An answer for a host that is no longer watched changes nothing on screen.
- A host name goes into the URL through `encodeURIComponent`.
- A console answer after the section has gone is dropped. A failure keeps the lines.
- The first answer starts in the middle of a line when the log is longer than its 64 KiB: with `offset` above 65,536, its first line is dropped. Not after a later `reset`, which reads from the start of a new file.

- [ ] **Step 1: Write the failing tests** on the fakes: each row of the table over 11 minutes; 120 hosts in maintenance make 200 requests, one at a time, and the summary is still read every 30 s meanwhile; one of them changes state and is read again alone; the page and Now both watch c017; c017 then c018 within 100 ms, with c017's answer last; the two meanings of a 404 on `/config`; the console: offsets sent back, a first answer with `offset` 70,000 and one with 60,000, a `reset`, the 404 of a host with no log, with the pack's whole sentence as its failure; a viewer's `watchHosts` sends nothing.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/live`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): read a host when a page shows it`.

### Task 9: The host page

**Files:** those of 3b's row under `src/pages/Host.tsx` and `src/pages/host/`, but `TodoCard`, `NextLine` and `production.ts`; `src/data/{probeOutput,hostJournal,verdict,systemStates}.ts`, and `isStale`, `productionOf`, `dataAt` and `noFreshData` of `src/data/production.ts`; `src/app/{hostRoute,routes,Shell}.tsx`. Delete `ChartsOnly.tsx` and its test. New: `src/pages/Host.live.test.tsx`.

- `Host` calls `watchHosts([name], 'page')`. Until the host list answers it shows the name, the range and the charts (`HostCharts.tsx`), with why once the list has failed, then the whole page. "No host named X" comes only once the inventory has answered.

The verdict, the four system tiles, the attention rows and the steps all read a pack's silence in `production.ts`, so it is settled there:

- **Whether a pack is there is `isInstalled`; whether it gave data is `reads`.** `reads.slurmSummary.asOf` is null too when the summary answered and names no host.
- **After a tab hidden for more than 3 refresh periods,** the verdict keeps the states the hosts had until the packs answer ("Settle first", above).
- **A pack that is not installed is never stale.** Today a pack with no answer is stale on every host, so a site without Slurm would have no host in production, and two unknown steps on each.
- **`productionOf` without Supervision installed:** Slurm alone tells. A host that Slurm does not list either is "State unknown", with "No pack says whether it is in production". With Supervision installed, its silence still makes the state unknown, as today.
- **`noFreshData` for Supervision** says "Never probed" only when the pack has answered for this host. Before, it says "No data yet from Supervision"; for a host the pack does not have, which is a 404 for a host that the summary does not list, "Supervision does not watch this host".

| Part | On a live site |
|---|---|
| The four system tiles | A pack that is not installed: "None", "Not installed on this site", as Slurm says "None", "Not a Slurm node" |
| Probes, its summary, Drift | "No data yet from Supervision" until it has answered, and for the 404 of a host that the summary lists; "Supervision does not watch this host" for the 404 of one it does not list; the tab is absent when Supervision is not installed. "Never probed" only when the pack says so, and "Probe now runs its checks" only with `canAct` |
| Where the probes come from | Absent when `config` is null, and the checks take the whole width |
| The collapsed line of a failed probe | `causeOf(output)`: the first line that starts with `CRITICAL`, `ERROR`, `FAIL` or `WARNING`, in any case; else the first that starts with neither `Checking` nor `OK`; else the first |
| Journal | Named "Events" in the tab, the title and the card when `store` is null: the packs' events only, no filter, no "Demo" badge, "from the packs · 24 h". The address stays `/journal`. `RouteHandle.title` takes `can` as its second argument |
| Console | Absent when Operation is not installed. Why it waits until the first answer. The pack's own sentence when it has no log |
| Jobs of Slurm, "N running", "No job running" | Absent without the Slurm pack. `Needs part="slurmrestd"` for the card and the tab, which says "Not configured" on a site without it; the counts and the sentence are absent while `reads.jobs` has no answer |
| The packs' jobs | From the cluster's lists (decision 17): "None among the last 50 jobs of each pack", of Operation or of Slurm alone where one is installed. Each list that came and cannot be read again says "Could not refresh" |
| Logs, their card | `Needs part="loki"` |
| Addresses | Identity: "Address" and "InfiniBand", as today. Inventory: one row per interface the federator gives, under its own name, where the demo keeps `eth0` and `ib0` (`InventoryHost` gains `interfaces?: { name: string; ip: string }[]`). The BMC's row is absent |
| "Open in" | Absent when none of the four links is set |
| GPUs | The threshold of the probe is absent without `config` |

- [ ] **Step 1: Write the failing tests** with `openLive`: each row, with and without `/config`; Supervision down, where the charts draw and nothing says "Never probed", the verdict and the reason typed for the reader included; a site without Slurm, where a host that Supervision calls OK is "In production"; a site without Supervision, with a node that Slurm calls idle and a host it does not list; `causeOf` on the two real outputs of the issue (`CRITICAL: Xid GPU errors detected in dmesg`, `CRITICAL: dmesg contains entries at level 'crit'`), on `Skipped: SSH connection to the host failed`, on the demo's outputs, whose line does not change, and on an empty one.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/host src/pages/Host.live.test.tsx src/pages/Host.test.tsx src/data`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** in two: `feat(host): show a host of a live site`, `fix(host): show why a probe failed, not what it checks`.

### Task 10: Back to production, to read

**Files:** `src/data/production.ts`, `src/pages/host/{production.ts,TodoCard.tsx,NextLine.tsx}`, `src/pages/operations/stages.ts`, their tests.

- `productionSteps` has no `record` step when `detail.store` is null, so the steps read 1 to 5 on a Slurm node and 1 to 3 elsewhere. `productionRecord` is null then, and the probes' step does not wait for it.
- `runBlockedReason` says nothing of a step that is not there. Today it would say "step 0".
- With `supervision` null, Supervision's three steps are `unknown`; they are absent for a host that the pack does not watch (no `packs.supervision`). Supervision's are absent too where it is not installed. Slurm's two are absent when Slurm is not installed (`isInstalled`: `isStale` is false for such a pack) or the host is not a node.
- The `ack` step is done only when neither `host.latched` nor `supervision.latched`, from the host's own answer, says otherwise.
- Without a store, a probe pass of a host in maintenance counts only when it is later than the start of the maintenance. The step is `unknown` without that start.
- **A step that is not there blocks nothing.** `doneBefore` is false today for a step it does not find: without Supervision, Resume would stay "Once Supervision is clear." for ever.
- `TodoCard` draws a button only with `canAct`: the steps' own, "Run the remaining steps" and "Start maintenance…". The states, the blocked reasons and the links stay.
- On Now, "Ready to finish" no longer needs a record when there is no store.

- [ ] **Step 1: Write the failing tests:** the steps and their numbers for a Slurm node and another, with and without a store; a drained node on a site without Supervision, and one that Supervision does not watch: Drain is done and Resume is to do; a host in maintenance whose probes pass and whose error is acknowledged is ready, with "step 4 of 5: End maintenance"; no button in the card as an operator with `CAN_NOTHING`; the demo's card, unchanged.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/production.test.ts src/pages/host src/pages/operations/stages.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(host): list the steps back without a store`.

### Task 11: Now, and its two tiles

**Files:** `src/pages/{Operations,Overview}.tsx`, `src/pages/operations/{useOperations,issues,stages,facts,params}.ts`, `src/pages/operations/{NowTab,StageCounters,StaleNotices,ItemsTable,IssuePanel}.tsx`, `src/pages/overview/OperationsTiles.tsx`, `src/app/{startLive,site,notConnected,routes}*`, their tests and a new `src/pages/Operations.live.test.tsx`.

- `useMaintenanceDetails({ watch })` calls `watchHosts(names, 'maintenance')` in an effect keyed by the names, for Operations alone, and leaves a host that is loading out of its map. **The Overview's tiles pass `watch: false`:** two counters are not worth 200 requests. Their "oldest since" shows only when every host in maintenance has its detail, as in the demo. Now reads the events of these hosts through `hostEvents`.

**Absent without `can.store`:** Taken and Back today, the band, the tab bar, the All, Mine and Unclaimed filter, "Group by person", the "New" marks and `?since=visit`, the panel's thread, "nobody" and "nobody on it", the "Demo" badge. The links `?tab=journal`, `?tab=planned`, `?stage=taken`, `?stage=back`, `?who=` and `?groupby=person` open Now as if they were not there: `params.ts` takes `can`.

| Where | What it says |
|---|---|
| Who | Who started the maintenance; "—" when it is not known, as for a viewer |
| Hosts in maintenance, past the 100 | "The first 100 of N hosts in maintenance show who and why" |
| An empty table | "Nothing to handle" only when the inventory has answered and Alertmanager, Supervision and Slurm, where installed, have fresh data; otherwise "No data yet from Alertmanager", or "Slurm has no fresh data since 10:02", for the source it waits for |
| A counter and a tile that would read 0 | The same rule: "—" or "No data yet" before an answer, "Stale" after it, with the source under it. A number above 0 stays, with that line. On the return to a tab, "old" is judged as the states are |
| The notices | Alertmanager like the packs: "Alertmanager has not answered yet: alerts are left out until it answers." A silent one that had answered keeps its alerts, so it says "Alertmanager has no fresh data since X." alone. Supervision that had answered: "its old checks and maintenances are left out.", since a pack whose worker is stuck still reads the hosts in maintenance. Nothing about a pack that is not installed |
| The issue panel | No jobs, and no "No running job", while `reads.jobs` has no answer. "No data yet from X" rather than "This issue is over" while a source has not answered |
| The Overview | Two tiles side by side, where the picture has them: "Issues", every open one, and "In maintenance", which counts nodes ("3 nodes") with "oldest since 06:29 (g013)" under them once each has its start. Each leads to Operations on what it counts, and no link stands above them |

A tile that a component hides by returning null still takes a cell of `KpiGrid`: the condition goes in the parent, as in `src/pages/overview/Kpis.tsx`.

**Two host-down alerts on one node** are one signal, whatever their names, when `alerts.hostDown` matches both: the second is not under "Also". Nodes down under two names make one row: `itemsOf` groups them by the flag `hostDown` alone, and the row's `cause` stays the alert of its first node. The demo has one name and does not change. Silencing such a row by one alert's name would miss the others: #265 settles it.

An alert whose machine is not in the inventory is already counted among those that are not about a host, once the inventory has answered. Before that, Now waits for it.

- [ ] **Step 1: Write the failing tests:** each element absent and each link; each row of the table, as operator and as viewer; three hosts put in maintenance by two people make two rows; `HostInstanceDown` and `DemoHostDown` on c017, then one of them on c018; the Overview, open for 10 minutes with 100 hosts in maintenance, sends no request to `hosts/<host>`; Supervision not installed: Now lists the alerts and the Slurm nodes, with no notice; the demo's tests, unchanged.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/operations src/pages/Operations.live.test.tsx src/pages/overview`. Expected: FAIL.
- [ ] **Step 3: Implement.** `hostDetails` leaves `SitePart`, `MISSING` and `NOT_READ`.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): show Now on a live site`.

### Task 12: Against the lab

**Files:** `lab/tests/browser/{host,now}.spec.ts` (new), `lab/tests/browser/{alerts,live-mode}.spec.ts`, `README.md`, `docs/monitoring-requirements.md`.

- [ ] **Step 1: Write the lab tests.** Put c017 in maintenance as jdoe through the pack, with a reason: Now shows who and why within 35 s, and its Events tab the event. Its Console tab shows lines. After the test resets a node that runs no job through Operation, that node's Console keeps the lines it had and adds those of the boot, and the test waits until the node is up again. `/hosts/g042/gpus` has its GPUs, `/hosts/c017/metrics` its charts (`alerts.spec.ts` looks for them on the Overview address: move it). With the proposed routes off: the Probes tab lists the checks, without "Where the probes come from". An `afterEach` ends the maintenance and switches the routes back on. As akim: Now has the host, with "—" under Who, and no request to `hosts/<host>`.
- [ ] **Step 2: Run** `make lab-test`. Expected: PASS.
- [ ] **Step 3: Compare** Now and the host page with the mockup at 2560 x 1440 on the running lab (**ask the Tech Lead first**). What waits for #263 is the only difference allowed.
- [ ] **Step 4: Write** the README, `docs/monitoring-requirements.md` and the same two places of `CLAUDE.md`.
- [ ] **Step 5: Commit** `test(lab): follow a host of the lab in a browser`.

---

## PR 3c: Settings, to read (`feat/live-settings`, worktree `../bluebanquise-ui-live-settings`)

### Task 13: The site's settings

**Files:**
- Create: `src/pages/settings/{ReadOnlySettings,ConfigFileCard}.tsx`, `lab/tests/browser/settings.spec.ts`
- Modify: `src/pages/Settings.tsx`, `src/pages/settings/tabs/DataTab.tsx` (its config.json card moves out), `src/app/configOverridesContext.ts`, `src/app/{startLive,site,pages}.ts`, `src/app/notConnected.tsx`, `src/pages/fixtures/livePage.tsx`, `README.md`
- Test: `src/pages/Settings.live.test.tsx` (new), `src/pages/Settings.test.tsx`

**Interfaces — produces:** `ConfigOverridesContextValue.editable: boolean`, false outside a provider, which is how a live site runs. `Settings` draws `ReadOnlySettings` when it is false.

- One page, no tabs, no form: a card per section (General, Pages, Node map, Operations, Alerts and hosts, Tile expressions, config.json), each a list of names and values. At the top: "These settings come from the site's config.json. To change one, edit its template on the server."
- A link that is not set reads "Not set". Matchers go through `formatMatchers`. "Name a group by its rack past" is absent when no host has a rack.
- It shows `hosts.labels`, `hosts.bmcName`, `alerts.*` and, once 3a is in, `slurm.timeZone`, which no page shows today.
- Nothing from `src/app/sources.ts`: those addresses are the demo's.
- Admin only, as now: others go to Profile. `settings` leaves `SitePart`, `MISSING` and `NOT_READ`.

- [ ] **Step 1: Write the failing tests:** an admin on a live site sees each section with the values of a given configuration, no field, no Save, no "Demo", and no `mg1`; an operator goes to Profile; the sidebar leads an admin there; the demo's page, unchanged.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/Settings.live.test.tsx src/pages/Settings.test.tsx src/pages/settings src/app`. Expected: FAIL.
- [ ] **Step 3: Implement,** then the lab test, as the lab's admin: `alerts.hostDown` reads as its template has it.
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(settings): show a live site its settings`.

The mockup has no Settings screen. The pull request shows pictures of the page at 2560 x 1440, and the maintainer says yes before the merge.

---

## Before each pull request

1. Merge the latest `origin/main`.
2. `make check`, `make test-e2e`, `make test-e2e-image`, `make test-screens`, `make lab-test`. Bare, never inside a `flock`.
3. A review of the whole branch. Base BBUI reads the diff of `lab/` and `src/sim/`.
4. After the merge, rebuild the demo.

## Left to the next ones

| To | What |
|---|---|
| #263 | The audit lines repeat some of a host's events (a maintenance, an acknowledge): `hostEvents` drops doubles by id only. `Needs` and `SitePart` go |
| #265 | A row of Now that holds host-down alerts of several names is silenced by one name |
| #264 | A power job says `Waiting for the worker` for up to a second, and its `results` stay `{}` until it ends. The buttons of the steps, "Probe now", drain and resume; the entries BBUI keeps itself in `Snapshot.actions` |
| S4d | With Prometheus and two packs hung, the store's requests share the last connection with Alertmanager. `store` is no longer null: the record step, the Journal's name and Now's hidden parts come back by themselves. The age of a failed check, from `firstSeen` |
| #272 | The comparison with the real Operation (2b), Slurm and federator |

## Not checked

- No route of Slurm or the federator has been asked for real: I read their sources. Operation's were, in #272's trial, on 3 nodes with simulated BMCs.
- Whether a browser gives a second login window when a request that waits behind the first is given up after 35 s. The 2 minutes of decision 3 rest on it.
- A console log that rotates, one longer than 64 KiB, and an answer of 256 KiB: the lab keeps 400 lines and never rotates, so only fixtures test them.
- The 404 of a host with no console log, and "Operation has not read its power state yet": in the lab all 488 hosts have console lines and a power state, so only fixtures test them.
- The time to read 100 hosts in maintenance one at a time. At 53 ms a password check (measured by Base BBUI), 200 requests take 11 s at least.
