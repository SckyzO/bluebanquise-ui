# The real sources, plan 1: the order, the log fix, and live mode

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** BBUI starts on a live site behind the packs' login, relays the tools it is allowed to read, and shows its shell, with every page that has no source yet saying so.

**Architecture:** The server gains a second mode. In `live`, one guard checks the packs' Basic login on everything under the base path, `/api/v1/me` says who is logged in, and `/relay/<tool>/…` forwards a closed list of GET paths. The page reads its mode from a meta tag and loads either the simulator or the live module. The lab runs that image as a `bbui` service behind its Apache.

**Tech Stack:** Node 26 (`node:http`, `fetch`), TypeScript, React 19, Vite, Vitest, Playwright, Docker Compose, Apache 2.4, Cosmos 0.17.0.

**Spec:** `docs/superpowers/specs/2026-12-22-real-sources-design.md`, called "the spec" below. Mockup: `mockup/real-sources.html`. Read both before any task.

This file holds the order of the whole build, then the tasks of PR 0 and PR 1. PR 2a and PR 2b are in `2026-12-22-real-sources-read.md`. PR 3 is in `2026-12-24-real-sources-packs.md`, as three pull requests. PR 4 to PR 6 get their plan when the pull request before them merges: their tasks depend on interfaces that PR 2b settles.

## The order

| PR | Title | Waits for | Can run beside |
|---|---|---|---|
| 0 | `fix(logs): read audit lines that end with a line feed` | Nothing | Everything |
| 1 | `feat(server): live mode with the packs' login and the relay` | Nothing | 0, 2a (tasks 1 and 2) |
| 2a | `refactor(data): read each source as its own part` | Tasks 1 and 2: nothing. Tasks 3 and 4: PR 1 | 0, 1 |
| 2b | `feat(live): read Prometheus and Alertmanager` | PR 1, PR 2a | #132 |
| 3 | `feat(live): read the packs` | PR 2b | #132 |
| 4 | `feat(live): read Loki and slurmrestd` | PR 0, PR 3 | #132 |
| 5 | `feat(live): act on the packs` | PR 4 | #132 |
| 6 | `feat(live): create and expire silences` | PR 5 | #132 |

- **Prometheus and Alertmanager first show in BBUI, against the lab, when PR 2b merges.** After PR 1, the lab already answers their data through BBUI's relay, but no page draws it.
- **The spec has one PR 2. I split it.** 2a changes the shared data layer and shows nothing new, which `make test-screens` proves. It can start beside PR 1, so the date of 2b moves closer, and the review of 2b is only about what is new.
- **#132 can start after PR 1.** It keeps the database, both engines, the migrations with the copy, `/status`, `last_visit`, `hash-password` and `backup`.

### The shared files

What each pull request edits outside folders of its own, to order it against #122's second lot (thresholds: `src/sim`, `src/data`, the host page) and #142 (`package.json`, the lockfile, many components). **No pull request here changes `package.json` or `pnpm-lock.yaml`.**

| PR | Shared files |
|---|---|
| 0 | `src/data/normalize/{audit,loki}.ts` |
| 1 | `server/**`, `lab/**`, `Dockerfile`, `Makefile`, `index.html`, `src/main.tsx`, `src/config.ts`, `src/app/{App,RoleProvider,Shell,Palette,routes,hostRoute}.tsx`, `src/app/{role,pages,links}.ts`, `src/components/ExternalLinkButton.tsx`, `src/pages/overview/SourceTiles.tsx`, `src/pages/profile/AccountTab.tsx`, `src/pages/settings/useConfigDraft.ts`, `tests/build/`, `tests/make/lab.sh` |
| 2a | `src/data/{model,wire,source}.ts`, `src/data/normalize/{index,alerts,summaries}.ts`, `src/sim/index.ts`, `src/live/index.ts`, `src/config.ts`, `README.md`, `lab/render/prometheus.ts`, `src/app/{role,RoleProvider}`, the 35 files that read `canAct` and the 24 that read `USER`, in every folder of `src/pages` and `src/components` |
| 2b | `src/data/{model,wire,source,range,useRangeQuery}.ts`, `src/data/normalize/{index,alerts}.ts`, `src/sim/serialize/{metrics,gpus}.ts`, `src/sim/index.ts`, `src/config.ts`, `README.md`, `src/pages/{Overview,Alerts,Host}.tsx`, `src/pages/overview/`, `src/pages/alerts/`, `src/app/Shell.tsx`, `lab/render/`, `lab/lab.sh`, `lab/config/bbui/` |
| 3 | `src/data/{model,wire,source}.ts`, `src/data/normalize/*`, `src/sim/index.ts`, `src/pages/{host,hosts,operations,slurm,settings}/`, `src/app/notConnected.tsx` |
| 4 | `src/data/{model,wire,source,feed,logQuery}.ts`, `src/data/normalize/{index,loki,audit,slurmrestd}.ts`, `src/sim/{index,logs}.ts`, `src/pages/{Logs,Overview}.tsx`, `src/pages/host/`, `README.md` |
| 5 | `src/data/{source,runAction}.ts`, `src/sim/index.ts`, `src/components/actions/`, `src/pages/{host,hosts,operations,slurm}/` |
| 6 | `src/data/{source,silences}.ts`, `src/sim/{index,alerts}.ts`, `src/components/actions/SilenceDialog.tsx`, `src/pages/alerts/`, `server/relay/` |

- **PR 0 and PR 1 meet neither #122's second lot nor #142**, except that #142 may edit `Shell.tsx` and `SourceTiles.tsx`: whichever merges second takes the other's version in.
- **PR 2a conflicts with #122's second lot** on `src/data/model.ts` and the host page. The second to start waits for the first to merge. PR 2a's task 4 touches about 60 files and goes alone: tell the Tech Lead before it starts, who holds #142, #176 and #122's second lot around it.
- **From 2b on, the pull requests are a line, not a fan.** Each needs `source.ts`, `model.ts` and `normalize/index.ts`.

### Issues to open

All go in the Phase 2 milestone, with the label `phase 2`. The numbers of the pull requests are this plan's, and the titles leave them out.

| Title | Waits on |
|---|---|
| Logs: read audit lines that end with a line feed | Nothing |
| Live mode: the packs' login and the relay (PR 1) | Nothing |
| Data: read each source as its own part (PR 2a) | The issue of PR 1, for its tasks 3 and 4 |
| Live mode: read Prometheus and Alertmanager (PR 2b) | The issues of PR 1 and 2a |
| Live mode: read the packs (PR 3) | The issue of PR 2b |
| Live mode: read Loki and slurmrestd (PR 4) | The issue of PR 3 |
| Live mode: act on the packs (PR 5) | The issue of PR 4 |
| Live mode: create and expire silences (PR 6) | The issue of PR 5 |
| Propose `groups` on the federator's `GET /api/hosts` to BlueBanquise | PR 1, which writes the proposal |

Three issues change:

- **#132** waits on the issue of PR 1, and its text loses the live mode, the guard, the login cache, `/me` and the user menu.
- **#153** (regex and negated silence matchers) waits on the issue of PR 6. It stays apart: PR 6 teaches `src/data/silences.ts` the three forms BBUI writes, and #153 the ones it does not.
- **#154** (an action's result) waits on the issue of PR 5.

The issue on `groups` holds the proposal only. Nothing goes to the BlueBanquise developers without the maintainer's word.

## Global Constraints

- The demo does not change: `docker run -p 8080:8080` runs the simulator, with no login, on `/`.
- Live mode never loads the simulator, not even when its configuration is broken.
- A path is on the relay's list or it is a 404. Reads are GET only.
- The slurmrestd token stays in the server. The user's `Authorization` never reaches a tool.
- Copy strings come from the spec, verbatim.
- No dead code: each pull request adds only what something in it reads.
- No dependency change, and no Cosmos change.
- PR 1 stays out of `src/data`, `src/sim` and `src/pages/{host,operations}`.
- No client name, hostname or address in the lab.
- Commits: conventional, English, the maintainer's voice, no trailer, `git commit -F <file>`, never `--amend`.
- Run `make` targets bare. Any other heavy command: `flock /tmp/bbui-e2e.lock <command>`. Never publish port 8080.
- Ask the Tech Lead before `make lab-up`. Send it the file list before each branch.
- Base BBUI reviews the `server/` and `lab/` diff of PR 1 before the merge.

## Review Focus

1. **A token file that ends with a line feed**, as every editor writes it. The header is sent without it, not refused by Node. Test: Task 1.4, "sends the token without its line feed".
2. **A password changed while a check of the old one runs.** The old password is not remembered. Test: Task 1.2, "forgets a check that began before the users changed".
3. **A `config.json` that is not valid JSON on a live site.** The page stays live, with a warning, no `atlas` and no link to `mg1`. Test: Task 1.7, "a broken config.json on a live site".
4. **BBUI restarts while someone opens the page, so `/me` fails.** The page says so and tries again by itself. It is neither blank nor the demo. Test: Task 1.8.
5. **A reader who leaves in the middle of a long answer, or a tool that breaks off.** The tool's request stops, the server logs nothing alarming and keeps serving. Test: Task 1.3.

---

## PR 0: the lost audit lines (`fix/audit-line-feed`, worktree `../bluebanquise-ui-audit-line-feed`)

### Task 0.1: One trailing line feed is dropped

**Files:**
- Modify: `src/data/normalize/loki.ts`, `src/data/normalize/audit.ts`
- Test: `src/data/normalize/loki.test.ts`, `src/data/normalize/audit.test.ts`

**Interfaces:**
- Produces: `lineText(raw: string): string` in `loki.ts`: `raw` without its one trailing `\n`. `linesOf` and `fromAudit` both read their text through it.

- [ ] **Step 1: Write the failing tests.**

In `audit.test.ts`, with the file's own `line` and `audit` helpers:

```ts
it('reads a line that ends with a line feed, as Alloy sends it', () => {
  const text = line('jdoe', 'supervision', 'maintenance.start', 'c001', 'ok', 'DIMM swap');
  const [event] = fromAudit(audit([['1794746697000000000', `${text}\n`]]));
  expect(event).toMatchObject({ host: 'c001', user: 'jdoe', text: 'maintenance.start: DIMM swap' });
});
```

In `loki.test.ts`:

```ts
it('drops one trailing line feed, and no other character', () => {
  const texts = ['a\n', 'b\n\n', ' c ', '\nd'];
  const lines = fromLoki({
    status: 'success',
    data: {
      resultType: 'streams',
      result: [{ stream: {}, values: texts.map((t, i) => [String((i + 1) * 1_000_000), t]) }],
    },
  });
  expect(lines.map((l) => l.text)).toEqual(['a', 'b\n', ' c ', '\nd']);
});
```

- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run src/data/normalize`. Expected: both fail, the first with `event` undefined.
- [ ] **Step 3: Implement `lineText`** and call it in `linesOf` and `fromAudit`. The ids keep the raw text: Loki tells `a` from `a\n`, and an id must too.
- [ ] **Step 4: Run them again.** Expected: PASS, the rest of the folder too.
- [ ] **Step 5: Commit** `fix(logs): read audit lines that end with a line feed`. The body says that every pack event of a real site was lost in silence.

Before the pull request: `make check`, `make test-e2e`, `make test-e2e-image`.

---

## PR 1: live mode (`feat/live-mode`, worktree `../bluebanquise-ui-live-mode`)

New files, and what each is for:

| File | Responsibility |
|---|---|
| `server/auth/login.ts` | Remembers the checks that passed, shares those that run |
| `server/relay/paths.ts` | The list: which path of which tool, at which level |
| `server/relay/relay.ts` | One forwarded request: headers, timeouts, the error table |
| `server/relay/slurmrestd.ts` | The token, and one answer shared for 15 s |
| `server/http/pages.ts` | The built app and `config.json`, taken out of `handler.ts` for both modes |
| `server/http/live.ts` | The live handler: guard, `/me`, the relay, the pages |
| `src/app/mode.ts` | Reads the two metas |
| `src/app/startDemo.ts`, `src/app/startLive.ts` | The two modules `main.tsx` loads on demand |
| `src/app/session.ts` | Who is logged in, from `/me` |
| `src/app/notConnected.tsx` | "Not connected yet", removed by PR 4 |
| `src/app/openLink.ts` | Opens a tool, or says where it would go |
| `src/live/index.ts` | `createLiveSource`: in this pull request, a source with nothing in it |
| `lab/site/http/federator.ts`, `lab/site/proposed.ts` | The federator on 8090, the switch for today's packs |
| `lab/tests/{relay,federator}.test.ts`, `lab/tests/playwright.config.ts`, `lab/tests/browser/live-mode.spec.ts` | The lab tests, the second in a browser |

### Task 1.1: The settings of live mode

**Files:**
- Modify: `server/settings.ts`, `server/healthcheck.ts`, `server/serve.ts` (it takes an `Address`), `server/main.ts` (the `healthcheck` command), `server/auth/users.ts`
- Test: `server/settings.test.ts`, `server/auth/users.test.ts`, `server/main.test.ts`

**Interfaces — produces:**

```ts
export type Address = { host: string; port: number; basePath: string };
export type SlurmrestdSettings = { url: string; version: string; user: string; tokenFile: string };
export type ToolSettings = {
  alertmanager: string;
  prometheus: string;
  loki: string | null;
  slurmrestd: SlurmrestdSettings | null;
};
export type LiveSettings = Address & { mode: 'live'; usersDir: string; tools: ToolSettings };
export type Settings = (Address & { mode: 'demo' }) | LiveSettings;
export function readAddress(env: NodeJS.ProcessEnv): Address;
export function readSettings(env: NodeJS.ProcessEnv): Settings;

// server/auth/users.ts
export type UsersSource = {
  users(): ReadonlyMap<string, StoredUser>;
  /** Whether `users.yml` was read and parsed the last time the files changed. */
  readable(): boolean;
  /** Goes up by one each time the files are read again. */
  version(): number;
};
export function createUsersSource(dir: string, log: (line: string) => void): UsersSource;
```

`createUsersReader` stays, as `createUsersSource(dir, log).users`: the lab's site uses it. `readable()` and `version()` look at the files first, as `users()` does.

- [ ] **Step 1: Write the failing tests** in `settings.test.ts`:

```ts
const live = { BBUI_MODE: 'live' };
const slurm = {
  ...live,
  BBUI_SLURMRESTD_API: 'http://127.0.0.1:6820',
  BBUI_SLURMRESTD_USER: 'bbui-reader',
  BBUI_SLURMRESTD_TOKEN_FILE: '/run/token',
};

it('is the demo by default, and reads none of the live settings then', () => {
  expect(readSettings({ BBUI_PROMETHEUS_API: 'nonsense' })).toEqual({
    mode: 'demo', host: '0.0.0.0', port: 8080, basePath: '/',
  });
});
it('has the defaults of a live site', () => {
  expect(readSettings(live)).toMatchObject({
    mode: 'live',
    usersDir: '/etc/bluebanquise/webui',
    tools: {
      alertmanager: 'http://127.0.0.1:9093',
      prometheus: 'http://127.0.0.1:9090',
      loki: null,
      slurmrestd: null,
    },
  });
});
it('keeps a path prefix, without its last slash', () => {
  const settings = readSettings({ ...live, BBUI_PROMETHEUS_API: 'https://mon/prom/' });
  expect(settings).toMatchObject({ tools: { prometheus: 'https://mon/prom' } });
});
it('reads slurmrestd whole', () => {
  expect(readSettings(slurm)).toMatchObject({
    tools: { slurmrestd: { version: 'v0.0.46', user: 'bbui-reader', tokenFile: '/run/token' } },
  });
});
it.each([
  [{ BBUI_MODE: 'prod' }, 'BBUI_MODE must be demo or live, got "prod"'],
  [{ ...live, BBUI_LOKI_API: 'ftp://loki' }, 'BBUI_LOKI_API must be an http or https URL, got "ftp://loki"'],
  [{ ...live, BBUI_LOKI_API: 'http://loki/?x=1' }, 'BBUI_LOKI_API must be an http or https URL, got "http://loki/?x=1"'],
  [{ ...slurm, BBUI_SLURMRESTD_USER: undefined }, 'BBUI_SLURMRESTD_API needs BBUI_SLURMRESTD_USER'],
  [{ ...slurm, BBUI_SLURMRESTD_TOKEN_FILE: undefined }, 'BBUI_SLURMRESTD_API needs BBUI_SLURMRESTD_TOKEN_FILE'],
  [{ ...slurm, BBUI_SLURMRESTD_VERSION: '../x' }, 'BBUI_SLURMRESTD_VERSION must look like v0.0.46, got "../x"'],
])('refuses %o', (env, message) => {
  expect(() => readSettings(env)).toThrow(message);
});
it('never repeats a password written in a URL', () => {
  expect(() => readSettings({ ...live, BBUI_LOKI_API: 'http://a:s3cret@loki' })).toThrow(
    'BBUI_LOKI_API must not carry a login'
  );
});
```

A variable set to an empty string counts as not set, for every live setting and for `BBUI_MODE`, which is then `demo`.

In `users.test.ts`: `readable()` is false when `users.yml` is missing, true again once it is written, false when it is not YAML, and still true when only a `users.d` file is broken; `version()` goes up when a file changes and not between two calls. In `main.test.ts`: `healthcheck` with `BBUI_MODE=live` and a bad `BBUI_LOKI_API` still probes the address.

- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run server`. Expected: FAIL, `createUsersSource` is not exported and `mode` is missing.
- [ ] **Step 3: Implement** the interfaces above. `healthcheck(address: Address)` takes `readAddress(env)`.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): read the settings of live mode`.

### Task 1.2: A checked login is remembered

**Files:**
- Create: `server/auth/login.ts`
- Modify: `server/auth/check.ts` (`AuthDeps.verify` takes the user's name third)
- Test: `server/auth/login.test.ts`, `server/auth/check.test.ts`

**Interfaces:**
- Produces: `createLoginCache(deps: { verify(hash: string, password: string): Promise<boolean>; now(): number; version(): number }): { verify(hash: string, password: string, user: string): Promise<boolean> }`, and `LOGIN_TTL_MS = 300_000`.
- `AuthDeps.verify(hash: string, password: string, user: string): Promise<boolean>`. The lab's two-parameter function still fits.

The key is a SHA-256 of `JSON.stringify([user, password, hash])`. Only checks that pass are remembered, and never one against `UNKNOWN_USER_HASH`: its password is in this public repository, so it passes for any name that does not exist. Remembered, the second try would answer at once and tell which names exist, and anyone could fill the map. Checks that run at the same time with the same key share one promise, pass or fail. When `version()` changes, everything is forgotten, and a check that began under the old version is not remembered.

- [ ] **Step 1: Write the failing tests**, with a counting `verify` whose promises the test settles:

```ts
it('checks once for ten requests that arrive together', async () => {
  const all = Array.from({ length: 10 }, () => cache.verify('h', 'pw', 'jdoe'));
  settle(true);
  expect(await Promise.all(all)).toEqual(Array(10).fill(true));
  expect(calls).toBe(1);
});
it('forgets a check that began before the users changed', async () => {
  const old = cache.verify('h', 'pw', 'jdoe');
  version++;
  settle(true);
  expect(await old).toBe(true);
  void cache.verify('h', 'pw', 'jdoe');
  expect(calls).toBe(2);
});
```

And, in the same style:
  - "remembers a pass for 5 minutes": no new call at `now` + 299 999 ms, one more at + 300 000 ms.
  - "never remembers a failure": after a `false`, the next call checks again.
  - "keeps two users apart, even with the same password and hash": 2 calls.
  - "a check that throws reaches everyone who waits, and is not remembered".
  - "never remembers an unknown name": the real `verifyPassword` with `UNKNOWN_USER_HASH` and its password, twice for the same name: 2 calls. In `check.test.ts`, that request gets a 401 both times.

- [ ] **Step 2: Run them.** Expected: FAIL, no such module.
- [ ] **Step 3: Implement.** Expired entries go away when a new one is written, so the map stays as small as the users who came in 5 minutes.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run server lab/site`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): remember a checked login for five minutes`.

### Task 1.3: The relay

**Files:**
- Create: `server/relay/paths.ts`, `server/relay/relay.ts`
- Modify: `server/http/metrics.ts`
- Test: `server/relay/paths.test.ts`, `server/relay/relay.test.ts`, `server/http/metrics.test.ts`

**Interfaces — produces:**

```ts
// paths.ts
export type Tool = 'alertmanager' | 'prometheus' | 'loki' | 'slurmrestd';
export const TOOL_NAMES: Record<Tool, string>; // Alertmanager, Prometheus, Loki, slurmrestd
/** `rest` is what follows `/relay/`, as it came: nothing is decoded. null is a 404. */
export function relayRoute(rest: string): { tool: Tool; path: string; level: Level } | null;

// relay.ts
export type RelayAnswer = { status: number; type: string; body: ReadableStream<Uint8Array> | Buffer };
export const RELAY_TIMEOUT_MS = 30_000;
export function createRelay(deps: {
  tools: ToolSettings;
  /** Task 1.4. null when slurmrestd is not configured. */
  slurmJobs: (() => Promise<RelayAnswer>) | null;
  fetch: typeof fetch;
  timeoutMs: number;
  log(line: string): void;
}): (route: { tool: Tool; path: string }, query: string, signal: AbortSignal) => Promise<RelayAnswer>;
export function failed(tool: Tool, status: 502 | 504 | 404, what: string): RelayAnswer;
/** Sends the answer with the server's headers. A body that breaks off cuts the connection. */
export function sendRelay(res: ServerResponse, answer: RelayAnswer, log: (line: string) => void): Promise<void>;

// metrics.ts gains
countRelay(tool: Tool, code: number): void; // bbui_relay_requests_total{tool,code}
```

- [ ] **Step 1: Write the failing tests.** `paths.test.ts`, one row each: the eight paths of the spec's table with their level (`alertmanager/api/v2/alerts` viewer, `alertmanager/api/v2/silences` viewer, `prometheus/api/v1/query` viewer, `prometheus/api/v1/query_range` viewer, `prometheus/api/v1/alerts` viewer, `loki/loki/api/v1/query_range` operator, `loki/loki/api/v1/label/app/values` operator, `slurmrestd/jobs` operator). And null for: `prometheus/api/v1/rules`, `prometheus/api/v1/series`, `alertmanager/api/v2/status`, `prometheus/api/v1/../v1/query`, `prometheus/api%2Fv1/query`, `prometheus/api/v1/query/`, `prometheus//api/v1/query`, `loki/loki/api/v1/label/a-b/values`, `loki/loki/api/v1/label/a%2Fb/values`, `slurmrestd/slurm/v0.0.46/jobs`, `grafana/api`, the empty string.

`relay.test.ts` runs a real `node:http` server as the tool:

| Test | The tool | Expected |
|---|---|---|
| passes the query as it is | answers 200 with what it got | `query=up%7Bhost%3D%22c017%22%7D&x=a+b` byte for byte |
| keeps a prefix | set at `/prom` | asked for `/prom/api/v1/query` |
| never sends the login | echoes its headers | no `authorization`, no `cookie`, no `x-forwarded-*` |
| passes its own errors | 400, 404, 422, 429, 500 and 503, with a body | the same status and body |
| hides a refusal | 401 with `WWW-Authenticate`, then 403 | 502 `{"error":"Prometheus refused BBUI's request"}`, no such header |
| does not follow | 302 to a second server | 502 `{"error":"Prometheus gave an unexpected answer (302)"}`; the second server got nothing |
| nobody there | a closed port | 502 `{"error":"Prometheus does not answer"}` |
| too slow | never answers, `timeoutMs: 50` | 504 `{"error":"Prometheus took more than 30 seconds"}` |
| not configured | `loki: null` | 404 `{"error":"Loki is not configured"}` |
| breaks off | sends half a body, then destroys the socket | the reader's connection ends, one log line, and the next request answers 200 |
| the reader leaves | answers slowly; the test aborts `signal` | the tool sees its socket close within 1 s, and nothing is logged |

The last two rows go through `sendRelay` on a real server. One more: a tool that starts its body and stalls past `timeoutMs`. The headers are gone, so no 504 is possible: the connection is cut, with one log line. The 504's text is fixed, so the test reads the sentence with its own short timeout.

- [ ] **Step 2: Run them.** Expected: FAIL, no such module.
- [ ] **Step 3: Implement** with `fetch(url, { redirect: 'manual', signal })`, no header of the browser copied but `Accept`. The 30 s cover the whole answer, body included. Only `Content-Type` comes back, `application/json` when the tool gives none. The body of an answer that is not passed on (401, 403, 3xx) is cancelled, or its connection stays held.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): relay the tools' reads`.

### Task 1.4: slurmrestd, its token and its shared answer

**Files:**
- Create: `server/relay/slurmrestd.ts`
- Test: `server/relay/slurmrestd.test.ts`

**Interfaces:**
- Consumes: `SlurmrestdSettings` (1.1), `RelayAnswer`, `failed` (1.3).
- Produces: `createSlurmJobs(deps: { settings: SlurmrestdSettings; fetch: typeof fetch; now(): number; timeoutMs: number; log(line: string): void }): () => Promise<RelayAnswer>`, `SLURM_SHARE_MS = 15_000`. The body is a `Buffer`, since several readers get it.

- [ ] **Step 1: Write the failing tests:**
  - "sends the token without its line feed": the file holds `abc\n`; the stand-in gets `x-slurm-user-name: bbui-reader`, `x-slurm-user-token: abc`, on `/slurm/v0.0.46/jobs`.
  - "reads the token again when the file changes": same file, new content and new mtime, after 15 s: the second request carries the new one.
  - "one request for ten readers together", then none for 15 s from the answer, then a second one at 15 001 ms.
  - "a failure is shared by those who wait, then forgotten": 502 for both readers, and the next call asks again at once. A 500 from the tool counts as a failure here: it is passed on, not kept.
  - "a reader who leaves does not stop the others": the function takes no signal, so the test checks that the relay (1.3) resolves the second reader after the first aborts.
  - "a token file it cannot read": 502 `{"error":"slurmrestd refused BBUI's request"}`, one log line with the path and the code, never the token, and no request sent.
  - "a token with a character no header can carry": the same answer, and the log line does not show the token.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The file is looked at (mtime and size) before each request to slurmrestd, not for each reader.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): read Slurm's jobs once for every reader`.

### Task 1.5: The live handler

**Files:**
- Create: `server/http/pages.ts`, `server/http/live.ts`
- Modify: `server/http/handler.ts`, `server/http/metrics.ts` (routes `api`, `relay`, `readyz`)
- Test: `server/http/live.test.ts`; `handler.test.ts` stays as it is and passes

**Interfaces:**
- Consumes: `UsersSource` (1.1), `createLoginCache` (1.2), `relayRoute`, `createRelay` (1.3), `checkRequest`, `auditLine`.
- Produces:

```ts
// pages.ts: what handler.ts does today for a path under the base, the answers' headers included
export function createPages(deps: {
  site: Site; config: Asset; metrics: Metrics; assets: 'public' | 'private';
}): (req: IncomingMessage, res: ServerResponse, rel: string) => void;

// live.ts
export function createLiveHandler(deps: {
  site: Site; config: Asset; basePath: string; metrics: Metrics;
  users: UsersSource;
  verify(hash: string, password: string, user: string): Promise<boolean>;
  relay: ReturnType<typeof createRelay>;
  /** An audit line, on stdout, as the packs print theirs. */
  audit(line: string): void;
  log(line: string): void;
}): RequestListener;
```

The order in the handler: 400 for a target that does not start with `/`, as today; `/healthz`, `/readyz`, `/metrics` (no login, GET and HEAD only); the redirect to the base path; 404 outside it; the login, with the level of the relay's route; then the method (405 with `Allow`), then the answer. A rejection is a 500 and one log line, as the lab's `guard` does.

- [ ] **Step 1: Write the failing tests**, on a real server under `/webui/bbui/`, with `alice` (admin), `jdoe` (operator) and `akim` (viewer) from `server/auth/fixtures`:
  - `/webui/bbui/`, `/webui/bbui/hosts/c017`, `/webui/bbui/config.json`, an asset, `/webui/bbui/api/v1/me` and `/webui/bbui/relay/prometheus/api/v1/query` give 401 without a login, with `WWW-Authenticate: Basic realm="BlueBanquise"` and the security headers.
  - `/api/v1/me` as akim: 200, `{"user":"akim","role":"viewer"}`, `Cache-Control: no-store`.
  - `/api/v1/nope`: JSON 404 `{"error":"Not found"}` with a login.
  - akim on `relay/loki/…`: 403 `{"error":"operator level needed, akim is viewer"}`; jdoe passes. A path off the list: 404 for both.
  - An asset: `Cache-Control: private, max-age=31536000, immutable`. In `handler.test.ts` it stays `public`.
  - `POST relay/prometheus/api/v1/query` as JSON: 405, `Allow: GET`. As a form: 415 and one audit line, `AUDIT user="jdoe" pack="bbui" action="POST /relay/prometheus/api/v1/query" hosts="" result="refused" job="" message="POST, PUT, PATCH and DELETE requests must be sent as JSON (Content-Type: application/json)"`. Without a login: 401 and no line. An `X-BlueBanquise-Job` header goes to the line's `job`, as in the packs.
  - `/readyz` is 200, then 503 `users.yml cannot be read` once the file is gone, then 200. `/healthz` stays 200.
  - A relay answer that is a 200 carries `no-store` and the security headers, and `bbui_relay_requests_total{tool="prometheus",code="200"} 1` shows in `/metrics`.
  - A handler dependency that throws gives a 500, and the next request a 200.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Move** the asset, config and index code of `handler.ts` to `pages.ts`, unchanged, and run `handler.test.ts`: PASS. **Then implement** `live.ts`.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run server`. Expected: PASS.
- [ ] **Step 5: Commit** in two: `refactor(server): serve the pages from one module`, `feat(server): guard live mode with the packs' login`.

### Task 1.6: Start in live mode, tell the page

**Files:**
- Modify: `server/main.ts`, `server/http/site.ts`, `server/http/configJson.ts`, `server/testing/site.ts`, `index.html`, `Dockerfile`
- Modify: `tests/make/run-env.sh`. It reads the variables from the Dockerfile's `ENV`, where only `BBUI_BASE_PATH` is left: it would still pass and check nothing. It reads the names of `DEMO_ENV` in `server/http/configJson.ts` too, and fails when it finds fewer than eleven
- Test: `server/main.test.ts`, `server/http/site.test.ts`, `server/http/configJson.test.ts`

**Interfaces — produces:**
- `loadSite(distDir: string, page: { basePath: string; mode: 'demo' | 'live'; tools: readonly ('loki' | 'slurmrestd')[] }): Site`. `index.html` gains `<meta name="bbui-mode" content="demo" />` and `<meta name="bbui-tools" content="loki slurmrestd" />`. The tools are separated by a space. A missing meta is a `SiteError` that names it.
- `DEMO_ENV: Readonly<Record<string, string>>` in `configJson.ts`: the ten `BBUI_*` defaults of the Dockerfile, which keeps only `BBUI_BASE_PATH=/`.
- `configEnv(mode: 'demo' | 'live', env: NodeJS.ProcessEnv): NodeJS.ProcessEnv`: in demo, `DEMO_ENV` under `env`; in live, an empty string for each of the ten that is not set.

- [ ] **Step 1: Write the failing tests:**
  - `renderTemplate('${BBUI_CLUSTER_NAME}|${BBUI_GRAFANA_URL}|${BBUI_OTHER}|${HOME}', configEnv('live', { BBUI_CLUSTER_NAME: 'x' }))` is `x||${BBUI_OTHER}|${HOME}`. In demo with an empty `env`: `atlas|http://mg1:3000/d/bb-node/node|${BBUI_OTHER}|${HOME}`.
  - The same through `main` with a mounted template, in live mode.
  - `main` in live prints `bbui: serving live on 127.0.0.1:<port> under /webui/bbui/`; in demo, today's line.
  - `main` in live returns 1 with one line on stderr, `bbui: cannot read <dir>/users.yml`, when the file is missing, and when it is not YAML.
  - `loadSite` writes `content="live"`, and `content="loki"` with Loki only.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `Io.out` prints the audit lines, `Io.err` the log.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run server`, then `make test-e2e-image`. Expected: PASS both. The image's tests prove that moving the defaults changes nothing in the demo.
- [ ] **Step 5: Commit** `feat(server): start in live mode`.

### Task 1.7: The page without the demo's defaults

**Files:**
- Create: `src/app/mode.ts`, `src/app/openLink.ts`
- Modify: `src/config.ts`, `src/app/links.ts`, `src/components/ExternalLinkButton.tsx`, `src/app/Shell.tsx` (the Tools section), `src/pages/overview/SourceTiles.tsx`, `src/pages/settings/useConfigDraft.ts`
- Test: `src/app/mode.test.ts`, `src/config.test.ts`, `src/app/links.test.ts`, `src/components/ExternalLinkButton.test.tsx`

**Interfaces — produces:**

```ts
// src/app/mode.ts
export type Mode = 'demo' | 'live';
export function readMode(doc: Document): Mode; // 'live' only when the meta says it
export type OptionalTool = 'loki' | 'slurmrestd';
export function readTools(doc: Document): ReadonlySet<OptionalTool>;

// src/config.ts
export const LIVE_DEFAULTS: Config; // DEFAULT_CONFIG with clusterName 'Cluster' and every link null
export function validateConfig(parsed: unknown, base?: Config): LoadedConfig; // base: DEFAULT_CONFIG
export function loadConfig(basePath?: string, mode?: Mode): Promise<LoadedConfig>; // 'demo'
// Config['links'][key] becomes string | null

// src/app/links.ts: each builder gives string | null, null for a link that is not set
// src/app/openLink.ts
export function useOpenLink(): (label: string, url: string) => void;
```

`ExternalLinkButton` takes `url: string | null` and renders nothing for null, so the host and Operations pages compile unchanged. `useOpenLink` shows the "Would open" toast when a Director is there, else `window.open(url, '_blank', 'noopener,noreferrer')`. An empty string in `config.json` reads as not set, with no warning, for every key the template writes.

- [ ] **Step 1: Write the failing tests:**

```ts
describe('a live site', () => {
  it('has no link and a plain name when nothing is set', () => {
    const empty = { clusterName: '', links: { grafana: '', explore: '', alertmanager: '', prometheus: '', thanos: '' }, slurm: { partitionsLayout: '', partitionsCardsMax: '' }, hosts: { verdictColor: '' }, nodeMapStyle: { preset: '' } };
    expect(validateConfig(empty, LIVE_DEFAULTS)).toEqual({ config: LIVE_DEFAULTS, warning: null });
    expect(LIVE_DEFAULTS.clusterName).toBe('Cluster');
    expect(Object.values(LIVE_DEFAULTS.links)).toEqual([null, null, null, null, null]);
  });
  it('a broken config.json on a live site keeps it live, with a warning', async () => {
    fetchAnswers('{"clusterName": ', 'application/json');
    const { config, warning } = await loadConfig('/webui/bbui/', 'live');
    expect(config).toEqual(LIVE_DEFAULTS);
    expect(warning).toBe('config.json is not valid JSON: using the defaults.');
  });
});
```

And: `readMode` gives `demo` with no meta; `alertmanagerUrl({ ...links, alertmanager: null })` is null; the Tools section has no Grafana entry when its link is null, and a click on another calls `window.open` with no Director and shows the toast with one.

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The keys of `Settings > General` accept an empty link in the draft only if they do today: no new behavior there.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/config.test.ts src/app src/components src/pages/settings src/pages/overview` and `make typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(config): leave out what a live site does not set`.

### Task 1.8: Two modules, the session, "Not connected yet"

**Files:**
- Create: `src/app/startDemo.ts`, `src/app/startLive.ts`, `src/app/session.ts`, `src/app/notConnected.tsx`, `src/live/index.ts`
- Modify: `src/main.tsx`, `src/app/{App,RoleProvider,Shell,Palette,routes,hostRoute}.tsx`, `src/app/{role,pages}.ts`, `src/pages/profile/AccountTab.tsx`, `tests/build/chunk-size.sh`
- Test: `src/app/{session,startLive,Shell,RoleProvider}.test.tsx`, `src/live/index.test.ts`, `tests/build/live-chunk.sh` (new, run by `make test-build`)

**Interfaces — produces:**

```ts
// session.ts
export type Me = { user: string; role: Role };
export type Session = { get(): Me; subscribe(listener: () => void): () => void };
export const SESSION_PERIOD_MS = 60_000;
/** Asks `/api/v1/me`, then again every minute. Resolves with the first answer. */
export function openSession(deps: {
  basePath: string; fetch: typeof fetch;
  /** Called while there is no first answer, with what went wrong. */
  onFailure(message: string): void;
}): Promise<Session>;

// startDemo.ts, startLive.ts: the two modules main.tsx loads with import()
export type Started = { source: DataSource; director: Director | null; session: Session | null; missing: readonly Part[]; tools: ReadonlySet<OptionalTool> };

// notConnected.tsx
export type Part = 'alertmanager' | 'prometheus' | 'supervision' | 'operation' | 'slurm' | 'loki' | 'slurmrestd' | 'settings';
export const MissingContext: Context<readonly Part[]>; // [] by default, and always in the demo
export function Needs(props: { part: Part; children: ReactNode }): ReactNode;

// role.ts: useRole() gains
user: string;                              // 'jdoe' in the demo, the login in live
setRole: ((role: Role) => void) | null;    // null in live

// live/index.ts
export function createLiveSource(): DataSource; // an empty snapshot, every query rejects
```

- `Needs` shows Cosmos's `EmptyState`: title "Not connected yet", text "This page needs the Supervision pack. It comes with a next version.", or "This card needs …" in a card. The names: `Alertmanager`, `Prometheus`, `the Supervision pack`, `the Operation pack`, `the Slurm pack`, `Loki`, `slurmrestd`.
- In this pull request `missing` holds every part. The routes: Overview, Operations, Hosts and a host need `supervision`, Slurm needs `slurm`, Alerts `alertmanager`, Logs `loki`. Profile opens. `settings` is not a source: while it is missing, Settings is not in the sidebar and its route is the Not found page. PR 3 brings it back, read only.
- With no `loki` in `tools`, Logs is in neither the sidebar nor the palette, and its route is the Not found page.
- The snapshot of `createLiveSource` has no host, no alert, `asOf: 0` on each source, and never changes. `act` and `store` throw `Error('BBUI only reads this site')`.
- `USER` stays in `role.ts` for the pages: PR 2a replaces its last uses.

- [ ] **Step 1: Write the failing tests:**
  - `openSession`: two 502, then `{"user":"akim","role":"viewer"}`: `onFailure` is called twice, 5 s apart, and it resolves with akim. A role changed on the next minute reaches `subscribe`. A failure after the first answer keeps the last one. An answer that is not `{ user, role }` is a failure.
  - `startLive` while `/me` fails: the page shows "BBUI does not answer" and "Trying again every 5 seconds.", then the shell, with no reload.
  - The shell with a session and no Director: the menu's header is `akim` with the badge `viewer`, then "Signed in as akim" and "To sign out, close the browser.", then Profile. No `Viewer:`, `Operator:` or `Admin:` entry, no "Simulated cluster", no Director. Slurm and Logs are absent for akim.
  - The shell with a Director: today's tests pass unchanged.
  - `AccountTab` in live: no role choice, the role as text, "Set in the site's users file.".
  - `Needs` with the part in the context shows the sentence above; without it, the children.
  - `tests/build/live-chunk.sh` on `dist/`: a `startDemo-*.js` and a `startLive-*.js` exist; `index.html` preloads neither; the seed `20261211` is in the first and in no file that `index.html` or `startLive-*.js` loads statically.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `main.tsx` starts `loadConfig` and the `import()` together, so the demo's world is still made while the browser fetches `config.json`.
- [ ] **Step 4: Run** `make check`, then `make test-e2e` and `make test-screens`. Expected: PASS, and no picture differs.
- [ ] **Step 5: Compare** the user menu and "Not connected yet" with `mockup/real-sources.html` at 2560 x 1440, `reducedMotion: 'reduce'`.
- [ ] **Step 6: Commit** in two: `feat(app): load the simulator only in the demo`, `feat(app): show who is logged in on a live site`.

### Task 1.9: The lab's federator, and today's packs

**Files:**
- Create: `lab/site/http/federator.ts`, `lab/site/proposed.ts`
- Modify: `lab/site/{site,main}.ts` (the start line too), `lab/site/Dockerfile` (`EXPOSE 8090` and its comment), `lab/site/http/{pack,root,supervision,control,slurmrestd}.ts`, `lab/users/slurmrestd.yml` (its header too: the spec has decided), `lab/reference/README.md`
- Create: `lab/users/slurmrestd.token` (`lab-slurmrestd-token` and a line feed)
- Test: `lab/site/http/{federator,root,supervision,control,slurmrestd}.test.ts`, `lab/site/site.test.ts`

**Interfaces — produces:**

```ts
// proposed.ts: what BBUI proposes upstream, on or off
export type Proposed = { on(): boolean; set(on: boolean): void };
export function createProposed(on: boolean): Proposed; // LAB_PROPOSED=0 starts it off

// federator.ts, on port 8090, prefix /webui/cluster
export const FEDERATOR_ROUTES: (proposed: Proposed) => readonly Route[];
export type FederatorHosts = { hosts: { host: string; group: string; groups?: string[] }[] };
export type FederatorHost = {
  host: string; group: string; groups: string[];
  network_interfaces: { interface: string; ip4: string; network: string }[];
};
```

- `Pack` gains `'cluster'`, `root.ts` its text ("Cluster", "the hosts of the inventory, with their groups and network interfaces"), and `SitePorts` gains `federator: 8090`.
- The federator takes no write. One that is refused is one line in the site's log: the simulator's journal knows the three packs only.
- `GET api/hosts` is viewer level, sorted by name, `groups` sorted and present only while the switch is on. `GET api/hosts/:host` is operator level; it always has `groups`, as upstream. An unknown host: 404 `{"error":"zz9 is not in the inventory"}`.
- The interfaces: `eno1` with the host's address on `net-admin`, and `ib0` on `net-ib` when it has InfiniBand.
- While the switch is off, `GET api/hosts/:host/config` and `GET api/groups` of Supervision are out of the routing, not refused by their handler: `PackDeps.routes` becomes `() => readonly Route[]`. So akim gets the 404 of today's packs and not a 403, the 401 still comes first, and the page at the root does not list `api/groups`.
- The control API: `GET /lab/api/proposed` gives `{"on": true}`, `POST /lab/api/proposed` takes the same body and refuses another with a 400.
- `slurmrestd.yml`'s user becomes `bbui-reader`.

- [ ] **Step 1: Write the failing tests** for each line above, among them: akim gets `api/hosts` with 488 hosts and a 403 on `api/hosts/c017`; `c017` has `["fn_compute","hw_supermicro_as2125","os_rocky9","rack_r00"]` or the rack `groupsOf` gives it, read from `groupsOf` in the test; the answer has no `bmc` key anywhere; with the switch off, akim gets a 404 on both routes, no login gets a 401, and the root page does not name `api/groups`; the text of `slurmrestd.token`, trimmed, equals the token of `slurmrestd.yml`.
- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run lab/site`. Expected: FAIL.
- [ ] **Step 3: Implement**, `groups` from `groupsOf` (`src/sim/checks.ts`).
- [ ] **Step 4: Write proposal 7** in `lab/reference/README.md`: the field, why, the line that changes in the federator's `get_hosts` (`hosts.yml` already holds the groups), and that it widens what a viewer sees.
- [ ] **Step 5: Run them again.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(lab): play the federator`.

### Task 1.10: BBUI in the lab

**Files:**
- Create: `lab/config/bbui/config.json.template`, `lab/tests/relay.test.ts`, `lab/tests/federator.test.ts`, `lab/tests/playwright.config.ts`, `lab/tests/browser/live-mode.spec.ts`
- Modify: `lab/compose.yml`, `lab/compose.demo.yml`, `lab/compose.test.yml`, `lab/lab.sh`, `lab/config/apache/packs.conf`, `lab/config/apache/lab.conf`, `lab/site/health.ts`, `lab/site/main.ts`, `Makefile` (help texts), `tests/make/lab.sh`
- Test: those, and `lab/site/health.test.ts`

**The service:**

```yaml
bbui:
  image: ${LAB_BBUI_IMAGE:?}
  pull_policy: never
  read_only: true
  tmpfs: [/tmp]
  mem_limit: 512m
  volumes:
    - ./users:/etc/bluebanquise/webui:ro
    - ./config/bbui:/etc/bluebanquise-ui:ro
  environment:
    BBUI_MODE: live
    BBUI_LISTEN: 0.0.0.0:8099
    BBUI_BASE_PATH: /webui/bbui/
    BBUI_CLUSTER_NAME: lab
    BBUI_ALERTMANAGER_API: http://alertmanager:9093
    BBUI_PROMETHEUS_API: http://prometheus:9090
    BBUI_LOKI_API: http://loki:3100
    BBUI_SLURMRESTD_API: http://mg1:6820
    BBUI_SLURMRESTD_USER: bbui-reader
    BBUI_SLURMRESTD_TOKEN_FILE: /etc/bluebanquise/webui/slurmrestd.token
  labels:
    org.bluebanquise-ui.lab.worktree: ${LAB_WORKTREE:?}
```

- `lab.sh` sets `LAB_BBUI_IMAGE=${LAB_BBUI_IMAGE:-bluebanquise-ui:lab-$worktree_hash}` and exports it with the others, since every command reads `compose.yml`, `down` and `clean` included. `image` builds both images, and `make clean-lab-image` removes both, as `make clean-e2e-image` does for its own.
- The image checks its health every 10 s with no start interval, so `up --wait` could wait 10 s for nothing. The service sets its own: `start_period: 30s`, `start_interval: 1s`, `interval: 30s`. Apache waits for it.
- BBUI reads its template once, at its start, and compose does not recreate a container for a changed mounted file. `up` therefore restarts `bbui` where it sends SIGHUP to the tools.
- Apache: `/webui/bbui/` to `http://bbui:8099/webui/bbui/`, `/webui/cluster/` to `http://mg1:8090/webui/cluster/`, each with its redirect and its `ProxyPassReverse`.
- `compose.demo.yml` sets `BBUI_GRAFANA_URL`, `BBUI_EXPLORE_URL`, `BBUI_ALERTMANAGER_URL` and `BBUI_PROMETHEUS_URL` from the lab's ports. No Thanos. The template is a copy of the image's.
- `HealthPart` gains `bbui`, from `LAB_BBUI_URL` (`http://bbui:8099`): 200 on `/readyz`.
- `compose.test.yml` gains the `browser` service (profile `runner`): `mcr.microsoft.com/playwright:v1.64.1-noble`, the same mounts, user and `LAB_*` variables as `runner`, `LAB_BBUI=http://apache/webui/bbui/`, `mem_limit: 1g`, command `node_modules/.bin/playwright test --config lab/tests/playwright.config.ts`. The config sets `outputDir` to `test-results/lab-browser`: Playwright empties it at each start. `lab/tests/browser` has a `tsconfig.json` of its own with the `DOM` library, and `lab/tsconfig.json` leaves the folder out. `lab_test` runs it after the runner, and the exit status is the first that failed. `test-slow` does not run it.
- `up` prints `BBUI: http://127.0.0.1:$LAB_HTTP_PORT/webui/bbui/` first.

- [ ] **Step 1: Write the failing checks.** In `tests/make/lab.sh`: `test` runs `run --rm runner` then `run --rm browser`, still tears down when the second fails, and returns its status; `up` restarts `bbui`; `down` runs with `LAB_BBUI_IMAGE` set. In `health.test.ts`: `bbui` is not ok on a 503.
- [ ] **Step 2: Write the lab tests.**

`relay.test.ts`, through Apache at `${HTTP}/webui/bbui/`:
  - 401 with the realm for no login, on the page, on `api/v1/me` and on the relay.
  - akim: 200 on the five viewer paths, 403 on Loki's two and `slurmrestd/jobs`. jdoe: 200 on all eight, asked with a real query (`query=up`, `query={job="syslog"}` over the last minute).
  - `relay/prometheus/api/v1/query?query=up` gives the same number of series as Prometheus asked directly.
  - `relay/slurmrestd/jobs` as jdoe has a `jobs` array.
  - `relay/prometheus/api/v1/rules`: 404.
  - `metrics` and `readyz` under `/webui/bbui/` are not the server's own: the page, behind the login.

`federator.test.ts`: 488 hosts for akim; `POST /lab/api/proposed {"on":false}` removes `groups` and turns `/config` into a 404, then it is set back in `afterEach`.

`live-mode.spec.ts`, with `httpCredentials`:
  - jdoe opens `/webui/bbui/`: the heading or empty state "Not connected yet", the menu says "Signed in as jdoe", and no "Simulated cluster".
  - No request of the page load matches `/startDemo-/`, and one matches `/startLive-/`.
  - akim has no Slurm and no Logs in the sidebar.
  - Every request to BBUI answered below 400, the first 401 of the login apart. Playwright may show it or not: check, and send the header from the start (`httpCredentials.send: 'always'`) if it does.
- [ ] **Step 3: Run** `make lab-test`. Expected: FAIL, no `bbui` service.
- [ ] **Step 4: Implement** the service, Apache, `lab.sh`, the health part.
- [ ] **Step 5: Run** `make lab-check`, `make lab-test`. Expected: PASS.
- [ ] **Step 6: Measure `mem_limit`** as `compose.yml`'s header does: `memory.peak` of `bbui` after `make lab-test` and after 8 parallel logins repeated for 30 s. Twice the peak, rounded up to 64 MiB. Write the numbers in the header.
- [ ] **Step 7: Commit** `feat(lab): run BBUI in live mode behind Apache`.

### Task 1.11: Documents

**Files:** `README.md`, `CLAUDE.md` (Commands and Layout), `docs/superpowers/specs/2026-12-16-lab-design.md` (only what was built differently).

- [ ] **Step 1: Write** "Live mode" in the README: what works after this pull request (the login, the relay, no page yet), the table of the spec's section 2 with its defaults, the token file holds the token alone (`scontrol token` prints `SLURM_JWT=` before it), and `PrivateData=jobs` (the spec's section 14). Then the lines that say BBUI is not in the lab: the lab section of the README ("BBUI does not read it yet", "answers 404 until BBUI joins the lab") and the same 404 in section 10 of the lab spec. In `CLAUDE.md`: `server/relay/`, `src/live/`, the lab's `bbui` service and browser tests.
- [ ] **Step 2: Run** `make check`. Expected: PASS.
- [ ] **Step 3: Commit** `docs: describe live mode`.

**Before the pull request:** merge the latest `origin/main`; `make check`, `make test-e2e`, `make test-e2e-image`, `make test-screens` (no picture differs), `make lab-test`; Base BBUI reads the `server/` and `lab/` diff; a final review reads the whole branch.
