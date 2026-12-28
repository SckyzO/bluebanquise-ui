# Loki and slurmrestd on a live site (#263)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a live site, an operator reads the logs, the packs' actions and the Slurm jobs, and nothing says "Not connected yet" any more.

**Architecture:** One module writes LogQL, from the site's own selector and labels. The snapshot loses its log lines: each page asks for its own. The packs' audit lines and the jobs join the live poller. Following a log is a question every 5 s. BBUI's server cuts each Slurm job down to the fields the pages read.

**Tech Stack:** React 19, TypeScript, Vitest, Playwright, the lab (Loki 3.7.11, a stand-in for slurmrestd). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-22-real-sources-design.md`, sections 3, 8, 9, 10 and 13. This is its PR 4. Issue #263 and its comments. Written on `adb4f3a`: where this plan and `main` differ, `main` is right.

## Three pull requests, and their order

| PR | Title | Waits for | Beside S4d-3? |
|---|---|---|---|
| 4a | `feat(logs): read a site's own log labels` | S4d-2 | Yes: it edits a few lines of `src/live/index.ts`, no more. The second to merge takes `main` in |
| 4b | `feat(live): read the logs and the packs' actions` | 4a, **S4d-3**, #283 | No |
| 4c | `feat(live): read the Slurm jobs` | 4b | No. It closes #263 |

**S4d-3 goes before the live part of #263.** Both rewrite `src/live/index.ts` and `http.ts`. S4d-3 replaces the refused `queryJournal` and `queryThread`, and ends the case `detail.store === null` that a host's events test today. Built first, 4b would write code around stubs that S4d-3 then removes. S4d-3 needs nothing from Loki.

**#283 goes before 4b.** It settles in `src/data/feed.ts` when an alert is really resolved, and 4b shows those events beside the packs' actions.

The full order: S4d-1, v0.2.0, S4d-2, then S4d-3 with 4a beside it if there is a session for it, #283, 4b, 4c, #264.

## What I measured

On Loki 3.7.11 with the lab's configuration, on 2026-12-27:

| Asked | Answered |
|---|---|
| `since=60s`, no `start` nor `end` | The last minute by Loki's own clock |
| A query that is wrong, or a range over 30 days and 1 hour | 400 in **plain text**, not JSON. BBUI's reader would show "Loki answered HTTP 400." and lose the reason |
| A selector that can match everything, `{job=~".*"}` | 400: it wants one matcher that does not accept an empty value |
| `start` after now | 400 |
| The values of a label nobody has | `{"status":"success"}`, **with no `data`** |
| `\| level=~"error\|warning"` | Works on the stream label |
| `direction=forward&limit=1` | The oldest line |
| 740 host names in one query | An address of 6029 characters; 1000 names, 8109 |

**The size of the job list.** I made job records with about 170 fields, as many as slurmrestd documents: 6 KB each. These are not records of a real slurmrestd.

| Jobs | As slurmrestd gives them | With the 11 fields the pages read | The whole cut, from bytes to bytes (median, worst of 7) |
|---|---|---|---|
| 2000 | 11.9 MB | 0.7 MB | 34 ms, 44 ms, 34 MB more of memory |
| 10,000 | 59.5 MB | 3.4 MB | 191 ms, 215 ms, 196 MB more of memory |

Every open page of an operator would take that every 30 s. So the server cuts it (decision 8).

## Decisions

I settled the two marked (Q) on 2026-12-27, as they are written here.

1. **The settings**, in `config.json`: `logs.selector` (`{job="syslog"}`), `logs.labels.host`, `.unit`, `.level` (`host`, `app`, `level`), `logs.labels.group` (null) and `logs.datasource` (null). A mounted template sets them, as for `slurm.timeZone`. No `BBUI_*` variable.
2. **(Q1) `logs.datasource` is the uid of Loki in the site's Grafana.** Without it a live site has no "Open in Explore" link for logs: Grafana would open its default source, with a LogQL query it cannot read. The demo keeps `loki`.
3. **Explore opens what the page runs, on the range of the page,** `now-7d` to `now` for seven days. Today it is always the last hour. A list of hosts cut in several queries opens as many in Explore, side by side. The short form with "…" is for the eye alone, and never runs. The host's header opens the range of its page, and Loki's tile the packs' actions of the last 24 hours, which it counts.
4. **A query over a period uses `since`,** so a browser with a wrong clock still gets the right hours.
5. **A long list of hosts is cut at 6000 characters of address, in 4 requests at most,** about 2800 names of 5 characters. Past that nothing is asked, and the page says: "This filter names 5000 hosts, more than BBUI asks Loki for at once. Use a prefix, such as `c0`." For a group it ends with "Set `logs.labels.group`, or filter on a prefix." Cutting the list in silence would hide hosts.
6. **Following cannot leave a hole in the view.** The page keeps the 400 newest lines and an answer has up to 1000, so the lines on screen always follow each other. The spec wanted a message when an answer is full: only the count while paused can be wrong, so it says "Stopped, more than 1000 new lines since."
7. **Connections.** A browser keeps six to one site over HTTP/1.1, and all six are given: 3 Prometheus, 2 packs, 1 Alertmanager with BBUI's own API. When the site has Loki or slurmrestd, Prometheus gets 2, and Loki and slurmrestd share the third. The jobs and the packs' actions go before the log queries that wait, but after two of them in a row the log query that has waited the longest goes. A tool that hangs can so hold a read of the jobs for up to 105 s: three questions of 35 s before it. Measure the opening of the Overview in the lab, before and after: the figures go in the pull request.
8. **The server keeps 11 fields of each job, and only the running and pending ones.** It answers once for every reader already, so it does this once per 15 s. It cuts the list job by job as the answer comes, and answers nothing else for 21 ms at worst at 10,000 jobs. It also stops sending every job's working directory and command line to the browser, which no page shows. An answer it cannot read in full, or one with something in `errors`, is a failure: a 500 "slurmrestd gave an answer BBUI cannot read", and a log line with none of its content. Not a 502, which the banner reads as a tool that has not answered (section 9 of the spec). Passed on as it is, it would send what this decision holds back. The body of slurmrestd's errors stays on the server too, since it may hold jobs: the reader gets BBUI's own message.
9. **(Q2) A viewer never reads Loki.** The tile then says "For operators only", without a state badge. Today it would say "No data yet" for ever.
10. **Supervision's own events win over its audit lines** on a host's page, where both tell the same: `acknowledge`, `maintenance.start`, `maintenance.stop` and `note`, once accepted. Its other audit lines show there, `probe` and those that failed among them, and all of them while its events have not answered. The demo's host page follows the same rule: a line that was there twice after an action is there once. The Overview's feed has the audit lines alone, so nothing is twice there.
11. **An action on several hosts shows on the page of each.** Today a drain of `c[001-002]` is on neither. A request that a pack refused outright names no host in its audit line: it stays in the Overview's feed alone.
12. **An alert with no host is named by its `instance`** in the feed: "TargetDown resolved on mg1:9100". Beside others that have a host, it joins their list: "on c017, mg1:9100".
13. **A notification links to a host only once the host list has answered.** Before that it links to the Alerts page.
14. **A log query that fails is asked again every 30 s,** as every other read of a live site. Today the Logs page stays on its error.
15. **The count of the pack events has a limit, and says it.** At 1000 lines the tile reads "More than 1000 pack events in 24 h".

## Global Constraints

- Everything under "Global Constraints" in `2026-12-24-real-sources-packs.md` that is not about one pull request.
- `make test-screens` finds two differences in the demo, both in 4a: the LogQL text, and Loki's tile. Nothing else, in any of the three.
- A viewer sends no request to `relay/loki/` or `relay/slurmrestd/`. A login that becomes a viewer's drops the lines, the actions and the jobs already read.
- A source that has not answered never reads as "no line", "no job" or "nothing happened".
- What the page runs is what "Open in Explore" opens. LogQL is written in `src/data/logql.ts` and nowhere else. The simulator always ships the default labels.
- `src/live/` reads the clock and the timers through its `Clock`. `src/sim/` stays deterministic.
- No fixed sleep in a browser test.

## Review Focus

1. **Loki stops while a page follows, or before the page opens.** The lines stay, the page says it could not refresh, and following goes on by itself. Tasks 2 and 6.
2. **A host named `c01` beside `c010`.** The page of `c01` must not show the lines of the other, nor its "Open in Loki". Tasks 2 and 3.
3. **A tab hidden for two hours, then shown.** It catches up in one question, with no line twice. Task 6.
4. **A link with `?group=` opened cold.** The names of the group are not known yet: the page waits for the host list, and never says that no line matches. Task 3.
5. **Slurm answers an empty list of jobs** to an account that may not see them. The page says "No running job", which is what Slurm said; the README's check is the only guard. Task 12.

## Who else edits these files

| Session | Files | What to do |
|---|---|---|
| #133, S4d-2 and S4d-3 | `src/pages/{host,operations}/`, `src/live/{http,poller,index}.ts` | The order above |
| #283 | `src/data/feed.ts` | Before 4b |
| #352 (#335) | `README.md`, `CLAUDE.md`, `src/data/wire.ts`, `lab/packs/` | Before 4a |
| #337, #334 | The sentences and pages of a host | Take `main` in before 4a's task 2 |
| #311 with #315 | `src/pages/slurm/`, `lab/packs/` | Before 4c, or not beside it |
| #348 | `server/` | 4c edits `server/relay/slurmrestd.ts` alone |

Base BBUI reads what touches `src/sim/` in 4a, `lab/` in 4b and 4c, and `server/` in 4c.

---

## 4a: the query, the labels and the demo

| File | Change |
|---|---|
| `src/config.ts` | `logs` |
| `src/data/logql.ts` (new) | every LogQL query; `src/pages/logql.ts` goes |
| `src/data/logLevels.ts` (new) | syslog's names to BBUI's three |
| `src/data/{logQuery,source,model}.ts`, `src/data/normalize/{loki,index,parts}.ts` | exact hosts, the site's labels, no lines in the snapshot |
| `src/sim/{query,index}.ts`, `src/sim/serialize/{loki,journal}.ts` | the demo ships `syslog` and `app` |
| `src/pages/Logs.tsx`, `src/pages/logs/`, `src/pages/host/`, `src/pages/Host.tsx` | their own queries |
| `src/app/{links,configOverrides}.ts`, `src/pages/overview/SourceTiles.tsx`, `src/pages/settings/ReadOnlySettings.tsx` | Explore, the settings, Loki's tile |

### Task 1: the settings

**Files:** `src/config.ts`, `src/app/configOverrides.ts` (it rebuilds the config key by key, and writes the download), `src/pages/settings/ReadOnlySettings.tsx`, `lab/tests/browser/settings.spec.ts`, their tests

**Interfaces:**
- Produces:

```ts
export type LogsConfig = {
  /** The matchers of every log query, without the braces. */
  selector: AlertMatcher[];
  labels: { host: string; unit: string; level: string; group: string | null };
  datasource: string | null;
};
// Config gains `logs: LogsConfig`.
```

- [ ] **Step 1: Write the failing tests:**
  - with no `logs`, a live site has `{job="syslog"}`, `host`, `app`, `level`, no group, no data source; the demo has the same with `loki`;
  - `{job="syslog", site="a\"b"}` is read, and so is the text without braces; `{}`, `{job=~".*"}`, `{job=""}` and `{job="syslog"` are refused with a problem that names `logs.selector`, and the default stays;
  - a label is `[A-Za-z_][A-Za-z0-9_]*`, else a problem that names it; an empty `group` or `datasource` is null;
  - `logs.label` and `logs.labels.hosts` are reported as unknown keys;
  - the read-only Settings show the six values, and "Download config.json" writes them in a form that `validateConfig` reads back the same.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/config.test.ts src/app/configOverrides.test.ts src/pages/settings`. Expected: FAIL.
- [ ] **Step 3: Implement** with `parseMatchers` and `matches` of `src/data/matchers.ts`: a selector is good when one of its matchers is `=` or `=~` and does not match an empty text.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(config): name the labels of a site's logs`.

### Task 2: no log line in the snapshot

**Files:** `src/data/{model,source,logQuery}.ts`, `src/data/normalize/{index,parts}.ts`, `src/sim/{query,index}.ts`, `src/live/index.ts` (the types and the empty part only), `src/pages/Logs.tsx`, `src/pages/logs/useLogs.ts`, `src/pages/Host.tsx`, `src/pages/host/{HostLogs,LatestLogs,OverviewTab,SectionPage}.tsx`, `src/pages/host/useHostLogs.ts` (new), their tests. Delete `src/pages/host/cardLogs.ts`

**Interfaces:**
- Produces:

```ts
// logQuery.ts: LogFilter gains `only`, LogQuery gains `oldest`
/** The exact name of one host, for its page; `host` is then empty. */
only?: string;
/** The oldest `limit` lines of the window rather than the newest. */
oldest?: boolean;

// DataSource
queryLogs(q: LogQuery, signal: AbortSignal): Promise<LogLine[]>;
/**
 * May give lines that `queryLogs` gave too, never the same one twice itself. `more`: lines were
 * left out of this delivery. `onError` takes null once it goes again.
 */
tailLogs(q: LogQuery, on: {
  onLines(lines: LogLine[], more: boolean): void;
  onError(message: string | null): void;
}): () => void;
/** The names of the units, sorted. */
queryLogUnits(signal: AbortSignal): Promise<string[]>;
```

- [ ] **Step 1: Write the failing tests:**
  - the Logs page lists the units of `queryLogUnits`, and keeps the unit of the address in the list when it is not among them;
  - a filter that changes aborts the query before it;
  - a query that fails shows its error and is asked again 30 s later; when it answers, the lines come and following starts;
  - `onError('Loki does not answer.')` keeps the lines and shows `RefreshError`; null removes it;
  - paused, a line that the query gave and the tail gives again is not counted; a delivery with `more` gives "Stopped, more than 1000 new lines since.";
  - `LOG_QUERY_LIMIT > MAX_LINES`, with decision 6 as its reason;
  - the host's card asks `{ only, levels: ['error', 'warning'], windowMs: 24 h, limit: 5 }`, and with no line, one more: `{ only, windowMs: 7 days, limit: 1, oldest: true }`. No line: "No line from c017 in what Loki holds now."; one older than 24 h: "No error in the last 24 h"; else "No warning or error in what Loki holds now.";
  - before its first answer the card says it is loading, and after a failure why: never one of those three sentences;
  - the host's Logs section follows, on the range of its page, and draws the 200 newest lines, as today;
  - `c01` does not get the lines of `c010`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages src/data src/sim src/live`. Expected: FAIL.
- [ ] **Step 3: Implement.** The card is a `usePolledQuery` every 30 s, the section a `useLogs`. The compiler finds each reader of `Snapshot.logs`. The text of `source.ts` on Loki's `tail` goes.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(logs): let each page ask for its own lines`.

### Task 3: one builder for LogQL

**Files:** `src/data/{logql,logLevels}.ts` (new), `src/data/{logQuery,wire}.ts`, `src/data/normalize/loki.ts`, `src/sim/query.ts`, `src/sim/serialize/{loki,journal}.ts`, `src/app/links.ts`, the three callers of `toLogQL` (`src/pages/Logs.tsx`, `src/pages/host/{HostLogs,HostPageHeader}.tsx`) and `src/pages/overview/SourceTiles.tsx`, `src/pages/logs/levels.ts`, their tests. Delete `src/pages/logql.ts`

**Interfaces:**
- Consumes: `LogsConfig`, `LogFilter.only`.
- Produces:

```ts
// logLevels.ts
export type LogLevel = 'error' | 'warning' | 'info';
export const LEVEL_NAMES: Record<LogLevel, readonly string[]>;
/** Any case. A name of no level gives null. */
export function logLevelOf(name: string): LogLevel | null;

// logql.ts
export const URL_MAX = 6000;
export const PARTS_MAX = 4;
export type HostsOf = (group: string) => readonly string[];
/** `run` has one query, or several for a long list of hosts; none when the filters exclude each other. */
export function logQueries(q: LogFilter, logs: LogsConfig, hostsOf: HostsOf):
  { run: string[]; shown: string; error: string | null };
export function auditQuery(logs: LogsConfig): string;
/** The matchers of the site in braces, for the names of the units. */
export function selectorText(logs: LogsConfig): string;

// normalize/loki.ts
export const fromLoki: (r: LokiQueryResponse, labels: LogsConfig['labels']) => LogLine[];

// links.ts. `range` is a value of RANGES. Null with no `links.explore`, no `logs.datasource` or no query.
export function exploreUrl(links: Config['links'], logs: LogsConfig, run: string[], range: string): string | null;
```

`LogLine.level` is a `LogLevel | null` from here on, and `levels.ts` loses the branches that no level reaches any more.

- [ ] **Step 1: Write the failing tests:**
  - `LEVEL_NAMES` is `error`: emergency, emerg, panic, alert, critical, crit, error, err; `warning`: warning, warn; `info`: notice, informational, info, debug;
  - `c[001-002]` with `sshd`, the text `a"b\c` and the level `error` gives `{job="syslog", host=~"c001|c002", app="sshd"} |~ "(?i)a\"b\\\\c" | level=~"(?i)emergency|emerg|panic|alert|critical|crit|error|err"`: a site may write `ERROR`;
  - `only: 'c01'` gives `host="c01"`; `g04, io` gives `host=~"g04.*|io.*"`;
  - a node set of 10 names runs with the 10 and is shown with 4 and "…";
  - 1000 names give two queries, each under `URL_MAX` once encoded, and no name is lost or twice; 5000 give no query and the sentence of decision 5;
  - a group with a group label gives `fn="fn_compute"`; without one, the names of its hosts. With `g04` typed as well, only its hosts that start with it; when none does, `run` is empty and `error` is null;
  - the Logs page with a group, no group label, and a host list that has not answered: nothing is asked, "No answer yet from the host list." shows, and the query leaves when the list comes;
  - other labels in the settings, in the query and in the lines read; a label that a stream does not have gives null; a value with a quote or a backslash stays in its quotes;
  - `auditQuery` is `{job="syslog", app=~"bluebanquise-.*-api"} |= "AUDIT"`;
  - a level in long names is read, and an unknown one is null, with the line kept;
  - `exploreUrl` carries the site's uid at both places, `now-6h` for `6h`, and three queries `A`, `B`, `C` for a `run` of three;
  - the header of `c01` opens `host="c01"`; no uid, no link on the Logs page, the host page and the tile.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data src/sim src/app src/pages`. Expected: FAIL.
- [ ] **Step 3: Implement.** The length is that of `new URLSearchParams({ query })`, plus 300 for the path and the other parameters. The simulator's streams carry `job`, `host`, `app` and `level`, and its audit lines `host="mg1"` as well. `SimLog.unit` stays: `lab/site/syslog.ts` reads it.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(logs): write LogQL in one place, on the site's labels`.

### Task 4: Loki's tile and the docs

**Files:** `src/pages/overview/SourceTiles.tsx`, `src/data/model.ts`, `src/data/normalize/index.ts`, `README.md`, `docs/monitoring-requirements.md`, `lab/config/bbui/config.json.template`, their tests

**Interfaces:**
- Produces: `ReadId` gains `'audit'`, and `Snapshot.reads.audit` follows the part `audit`.

- [ ] **Step 1: Write the failing tests:** the tile says "12 pack events in 24 h", "1 pack event in 24 h", "No pack event in 24 h", "More than 1000 pack events in 24 h", and takes its age from `reads.audit`. A viewer's says "For operators only", with no badge and no button. "Not configured" goes before it, and on a live site so does "Not connected yet", until 4b.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/overview src/data/normalize`. Expected: FAIL.
- [ ] **Step 3: Implement,** and set `"group": "fn"` and `"datasource": "lab-loki"` in the lab's template.
- [ ] **Step 4: Docs.** README: the `logs` settings, beside the time zone of Slurm. `docs/monitoring-requirements.md`, "Logs": the labels a site ships come first, and the text on the websocket goes.
- [ ] **Step 5: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make test-screens`, `make lab-test`. Expected: PASS, and the two differences of the constraints, which I look at one by one.
- [ ] **Step 6: Commit** `feat(overview): count the pack events on Loki's tile`.

---

## 4b: Loki on a live site

| File | Change |
|---|---|
| `src/live/loki.ts` (new) | the queries, the following, the units, the audit lines |
| `src/live/{http,checks,index}.ts` | plain-text errors, the type `streams`, the connections, the parts |
| `src/data/{feed,hostEvents,hostJournal,outages}.ts`, `src/pages/host/Journal*.tsx` | decisions 10 to 13, Loki in the banner |
| `src/app/startLive.ts`, `src/pages/Overview.tsx` | the source knows the site's tools; Loki is connected |
| `lab/tests/`, `lab/tests/browser/` | the real Loki |

### Task 5: ask Loki

**Files:** `src/live/loki.ts` (new), `src/live/{http,checks,index}.ts`, `src/app/startLive.ts`, `src/live/fixtures/site.ts`, their tests

**Interfaces:**
- Consumes: `logQueries`, `selectorText`, `fromLoki`, `Http.json`, `Gate`.
- Produces:

```ts
export function createLoki(deps: {
  http: Pick<Http, 'json'>; gate: Gate; clock: Clock; now(): number;
  basePath: string; logs: LogsConfig; hostsOf: HostsOf;
  hidden: typeof hiddenTab;
  /** Aborted for as long as the login is not an operator's. */
  operator(): AbortSignal;
}): {
  query(q: LogQuery, signal: AbortSignal): Promise<LogLine[]>;
  units(signal: AbortSignal): Promise<string[]>;
  tail: DataSource['tailLogs'];                      // task 6
  /** The kept lines of the last 24 h, with the new ones. `more`: Loki has others. */
  audit(signal: AbortSignal): Promise<{ lines: LokiQueryResponse; more: boolean }>; // task 7
};
// createLiveSource also takes `tools: ReadonlySet<OptionalTool>`, which startLive gives it.
```

- [ ] **Step 1: Write the failing tests:**
  - a query sends `query`, `since=1800s`, `limit=1000` and no `end`; `oldest` adds `direction=forward`;
  - two parts go one after the other, and the `limit` newest of both come back, oldest first, or the oldest with `oldest`; when the first fails, the second does not leave;
  - an `error` of `logQueries` rejects with that text and sends nothing; an empty `run` gives no line and sends nothing;
  - a 400 in plain text gives its first line, 300 characters at most, as the message; a 400 in HTML does not; Prometheus' JSON errors read as before;
  - the units are asked with the site's selector over 7 days, kept 10 minutes, and `{"status":"success"}` is an empty list;
  - with `loki` in the site's tools, Prometheus has 2 questions out at most, else 3; a read that goes `first` leaves before the log queries that wait;
  - with Loki, Prometheus and both packs silent, the alerts still come every 10 s;
  - a viewer: `query` and `units` reject, `tail` delivers nothing and calls nobody, and nothing leaves. A login that becomes a viewer's stops the question in flight.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/live`. Expected: FAIL.
- [ ] **Step 3: Implement.** Loki and slurmrestd take a gate of 1 that is not `together`.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): ask Loki for its lines`.

### Task 6: follow

**Files:** `src/live/loki.ts`, `src/live/loki.test.ts`

- [ ] **Step 1: Write the failing tests** on the fake clock:
  - `LOG_QUERY_LIMIT` lines at most are asked; the first question leaves 5 s after the call, then 5 s after each answer, never two at once;
  - it starts 10 s before the newest line delivered (`start`, in nanoseconds, written as text), and before the first line, 10 s before the call (`since`);
  - a line already delivered is not delivered again; one that arrives 8 s late is; two equal texts at two times are two lines;
  - the ids kept are those of the last 10 s, not all since the page opened;
  - 1000 lines in one answer: `more` is true;
  - two failures in a row call `onError` with the message, the next answer calls it with null, and the questions never stop; a 400 calls it at once;
  - a hidden tab asks nothing; shown again after two hours, it asks at once, from its last line;
  - the function given back stops the question in flight, and nothing is delivered after it.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/live/loki.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): follow the logs`.

### Task 7: the packs' actions

**Files:** `src/live/{index,loki}.ts`, `src/data/{model,feed,hostEvents,hostJournal,outages}.ts`, `src/data/normalize/{audit,index}.ts`, `src/pages/Overview.tsx`, `src/pages/overview/SourceTiles.tsx`, `src/pages/host/{JournalCard,JournalPage}.tsx`, `src/components/Feed.tsx`, `src/app/startLive.ts` (`MISSING`), `src/pages/fixtures/livePage.tsx` (`NOT_READ`), their tests

**Interfaces:**
- Consumes: `Loki.audit`, `reads.audit`.
- Produces: `ClusterEvent` gains `audit?: { action: string; accepted: boolean; hosts: string[] }`, set by `fromAudit` alone. `host` keeps its meaning. On a live site `hostDetail(name).events` also has the audit lines of the host, taken before the feed's limit of 400 events: `hostEvents` drops doubles by id.

- [ ] **Step 1: Write the failing tests:**
  - `Loki.audit` asks for 24 h and 1000 lines, then from 10 s before the last line, every 30 s, before the log queries that wait. It asks for 24 h again while it has no line. The lines older than 24 h leave; none is twice;
  - a later answer full at 1000 lines, after a tab hidden for hours: the older lines go, so that there is no hole, and `more` is true until the kept lines go back 24 h;
  - an action of Operation by `jdoe` is in the feed with that name; a drain of `c[001-002]` is on the page of `c001` and on that of `c002`; with 500 newer events in the snapshot, it still is;
  - c017 put in maintenance, and a note written in Supervision: one line each on its page, Supervision's. The simulator writes no such note, so the test makes the two answers;
  - a `maintenance.stop` that failed, and a `probe` that was accepted: the audit line shows. With Supervision's events unanswered, or no Supervision: all of them show;
  - the host's Journal while Loki has not answered, or fails: under the lines it has, "No answer yet from Loki." or why, never "Nothing happened in 24 h" nor "Nothing in this journal yet.". The same without Supervision;
  - the feed before the first answer of Loki says it waits for Loki, under the alert events it has; it never says that nothing happened;
  - two silent reads: the banner names Loki. A viewer has no banner for it, and no request;
  - without Loki in the tools: no request, `hasActivity` is false, the card says "Not configured", and so does the tile;
  - decisions 12 and 13, in `feed.test.ts`;
  - a login that becomes a viewer's: the lines kept go, and the actions leave the feed and the hosts at once.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/live src/data src/pages src/components src/app`. Expected: FAIL.
- [ ] **Step 3: Implement.** `MISSING` and `NOT_READ` keep `slurmrestd` alone.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): show what was done through the packs`.

### Task 8: the lab and the docs

**Files:** `lab/tests/logs.test.ts`, `lab/tests/browser/logs.spec.ts` (new), `lab/tests/browser/{live-mode,host,outage}.spec.ts`, `README.md`, `CLAUDE.md`

- [ ] **Step 1: Write the tests** against the real Loki:
  - jdoe drains a host through Slurm, with a reason of the test's own, since Loki keeps its lines after a reset: the action is in the Overview's feed with "jdoe", then on the host's page (the spec's lab test 4). The wait is 45 s, as the read comes every 30. An `afterEach` resumes the host, as in `packs.spec.ts`;
  - Logs with a node set of 10 names, a unit and a level shows lines of these alone, and "Open in Explore" carries the 10 names;
  - in Vitest: for `only`, a node set, a group, a unit, a text and a level, the queries of `logQueries` sent to Loki give the lines that `compileLogQuery` keeps among all those of the same minute. That minute is over before the test asks, with a fixed `start` and `end`, and holds fewer lines than the limit, else a line that comes between two questions fails it;
  - a line written after the page opened comes in without a reload;
  - the group filter gives the same hosts with `logs.labels.group` and without it (Vitest, on `logQueries`);
  - 1000 host names pass Apache and Loki in two requests;
  - `live-mode.spec.ts`: Logs shows lines, and leaving a page may cut a `relay/loki/` request;
  - akim, a viewer: no request to `relay/loki/`, and the tile says "For operators only".
- [ ] **Step 2: Run** `make lab-test`. Expected: PASS.
- [ ] **Step 3: Docs.** README: "Live mode", what an operator reads, the periods, what a site without Loki has. CLAUDE.md: "Layout", `src/live/` and `logql.ts`; "No dead code", where only slurmrestd still waits.
- [ ] **Step 4: Measure** the opening of the Overview in the lab, with 3 connections for Prometheus and with 2, five times each.
- [ ] **Step 5: Screenshots** at 2560 and 1440, dark and light, with `reducedMotion: 'reduce'`: Logs, the Overview, a host and its Logs, on the lab and on the demo.
- [ ] **Step 6: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make test-screens`, `make lab-test`. Expected: PASS, no pixel differs.
- [ ] **Step 7: Commit** `docs(live): describe the logs on a live site`.

---

## 4c: the Slurm jobs

### Task 9: the server cuts the list

**Files:** `server/relay/slurmrestd.ts`, `src/data/wire.ts`, `src/data/normalize/slurmrestd.ts`, `lab/site/http/slurmrestd.ts`, `lab/tests/relay.test.ts`, their tests

**Interfaces:**
- Produces, in `src/data/normalize/slurmrestd.ts`, which the server and the pages share:

```ts
/** Every field of the wire's job. A record, so that the compiler refuses one missing or too many. */
export const JOB_FIELDS: Record<keyof SlurmrestdJobs['jobs'][number], true>;
/** null for a job that is over. */
export function jobListOf(states: string[]): 'running' | 'pending' | null;
```

- [ ] **Step 1: Write the failing tests:**
  - a job keeps `account`, `cpus`, `job_id`, `job_state`, `name`, `nodes`, `partition`, `start_time`, `state_reason`, `submit_time` and `user_name`, and nothing else; `current_working_directory` is not in the answer;
  - `RUNNING`, `PENDING` and `["PENDING", "REQUEUED"]` stay; `COMPLETED` goes;
  - a 200 that is not JSON, has no `jobs`, has `jobs: [null]`, a job with no `job_state`, or an `errors` that is not empty: a 500 "slurmrestd gave an answer BBUI cannot read", one log line with nothing of the answer in it, and the function does not reject;
  - an error of slurmrestd (400, 404, 422, 429, 5xx) keeps its status, and its body stays on the server: the reader gets "slurmrestd gave an unexpected answer (500)";
  - ten readers at once make one request and one cut;
  - in the lab, whose slurmrestd now has a `COMPLETED` job and a `current_working_directory` in each: neither reaches the browser. They are added in `lab/site/http/`, not in `src/sim/serialize/`, which the demo shares.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/relay src/data/normalize lab/site`. Expected: FAIL.
- [ ] **Step 3: Implement** in `ask()`, as the body comes, inside a `try` of its own: `createSlurmJobs` promises never to reject.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Measure** the real function at 2000 and 10,000 jobs in the runtime image: the time the server is blocked, and its peak of memory. Over 500 ms at 10,000 jobs, stop and tell the maintainer and Base BBUI.
- [ ] **Step 6: Commit** `perf(relay): send the fields of a Slurm job that the pages read`.

### Task 10: the jobs on the pages

**Files:** `src/live/{reads,index}.ts`, `src/data/outages.ts`, `src/app/startLive.ts` (`MISSING`), `src/pages/fixtures/livePage.tsx` (`NOT_READ`), `src/pages/Slurm.tsx`, `src/pages/slurm/{Jobs,Kpis}.tsx`, `src/pages/overview/Kpis.tsx`, `src/pages/host/{JobsCard,JobsTab}.tsx`, `src/components/actions/{impact.ts,ActionDialog.tsx,SilenceDialog.tsx}`, `src/pages/operations/PlanDialog.tsx`, `src/data/fixtures/slurmrestd-jobs.json`, `src/data/normalize/slurmrestd.test.ts`, their tests

- [ ] **Step 1: Write the failing tests:**
  - an operator reads `relay/slurmrestd/jobs` every 30 s, only when the site has slurmrestd, before the log queries that wait; a viewer never;
  - before the first answer, the Jobs card, the tiles, a host's Jobs card and section say "No answer yet from slurmrestd."; after a failure, why; "No running job" only after an answer;
  - an action's dialog on a host whose jobs are unknown says "The jobs of this host are not known", not that there are none;
  - two silent reads: the banner names slurmrestd, from `reads.jobs`, and the last jobs stay. It is not in `SOURCE_NAMES`, which would give it a tile;
  - without slurmrestd, the Jobs tile of the Slurm page says "Not configured", not "0 running": it reads `ToolsContext`;
  - a site without the Slurm pack but with slurmrestd has no Jobs section, as today;
  - the fixture: job 48055 has `"job_state": ["PENDING"]`, `"state_reason": "BeginTime"` and `"restart_cnt": 1`, and no test expects "Requeued". No page reads `restart_cnt`, so the server does not send it.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src`. Expected: FAIL.
- [ ] **Step 3: Implement.** `MISSING` and `NOT_READ` are empty from here on. `BeginTime` is one of Slurm's documented reasons of a pending job.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): read the Slurm jobs`.

### Task 11: the end of "Not connected yet"

**Files:** `src/app/{notConnected.tsx,site.ts,start.tsx,started.ts,startDemo.ts,startLive.ts,routes.tsx}`, `src/pages/{Overview,Slurm}.tsx`, `src/pages/slurm/Kpis.tsx`, `src/pages/overview/SourceTiles.tsx`, `src/pages/host/{JournalCard,JournalPage,OverviewTab,SectionPage}.tsx`, `src/pages/fixtures/livePage.tsx`, `src/live/index.ts`, `tests/build/live-chunk.sh`, the tests that name it

- [ ] **Step 1: Write the failing test:** `tests/build/live-chunk.sh` finds "Not connected yet" in no file of `dist/assets/`. Run `make build test-build`. Expected: FAIL.
- [ ] **Step 2: Remove** `MissingContext`, `MISSING`, `NOT_READ` and `notConnected`. `Needs` stays for "Not configured", and its file takes the name `src/app/Needs.tsx`.
- [ ] **Step 3: Run** `make check`. Expected: PASS.
- [ ] **Step 4: Commit** `refactor(live): remove "Not connected yet"`.

### Task 12: the lab, the docs, the end

**Files:** `lab/tests/browser/{packs,live-mode,host}.spec.ts`, `README.md`, `CLAUDE.md`, `docs/monitoring-requirements.md`

- [ ] **Step 1: Write the tests:** the jobs of the stand-in are on the Slurm page and on a host's; on the packs of today (`propose(false)`), every page of the sidebar renders and **Now** lists a host in maintenance with who started it (the spec's lab test 5). An `afterEach` puts `propose(true)` back and ends the maintenance, as in `packs.spec.ts`: the files that follow need the lab as it was.
- [ ] **Step 2: Run** `make lab-test`. Expected: PASS.
- [ ] **Step 3: Docs.** README: "Live mode", "The relay", where the four tools are used, and the scenarios of the lab (l. 837), which still say "Not connected yet"; "The slurmrestd account": the server sends 11 fields of a job, and the check of `PrivateData=jobs` stays. CLAUDE.md: the introduction, "Layout", and the rule "No dead code", whose exception ends.
- [ ] **Step 4: Screenshots,** as in task 8, of Slurm, the Overview and a host's Jobs.
- [ ] **Step 5: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make test-screens`, `make lab-test`. Expected: PASS, no pixel differs.
- [ ] **Step 6: Commit** `docs(live): describe the Slurm jobs on a live site`. The pull request closes #263.

## Before each pull request

1. Merge `origin/main`.
2. The checks of its last task, bare, never inside a `flock`.
3. A review of the whole branch, then Base BBUI's on the folders named above.
4. After the merge, rebuild the demo.

## Left to the next ones

| What | Where it goes |
|---|---|
| A page that shows how many times a job was requeued, from `restart_cnt` | An issue, if someone asks for it |
| BBUI's own audit lines, `pack="bbui"` | #265 |
| A log line's link to the action or the alert of the same minute | Not planned |

## Not checked

- No real slurmrestd was asked. The size of a job comes from records I made.
- A site whose `level` is structured metadata and not a label: the documentation says the same filter works, and the lab only has the label.
- The first 24 hours of actions, on a Loki that has run for a day. In my trial, a line pushed with a date seven hours old did not come back. I think it is my trial: Loki looks for lines over 3 hours old in its store only (its documentation), and mine was still in memory. A line that arrives as it is written is in the store by then.
- A site that ships the hosts' own times to Loki, with a host over 10 s late: its new lines may not show while the page follows. On a BlueBanquise site the times are those of Alloy, so it cannot happen there.
- Whether slurmrestd ever answers 200 with something in `errors`. Its documentation has the field in every answer and does not say.
- Grafana with a wrong data source uid: seen by #259 on the lab, not tried again.
