# BBUI store, S5: the worker. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a live site, BBUI's server ends the claims whose nodes are back in production, and runs the planned maintenances: it drains the nodes, puts them in maintenance, and brings them back.

**Architecture:** `server/worker/` runs in the server, under a lease in the database. Every 30 s it reads the packs, the federator and Alertmanager with a service account, and turns the answers into the `Snapshot` the pages use, through `src/data/normalize/`. The rules (when a claim ends, which step is due, what comes back) stay in `src/store/`, which the simulator calls too. A plan's step is written before the packs are called and closed after, so a stop in the middle is picked up from what the packs say.

**Tech Stack:** Node 26 (`fetch`, `node:sqlite`), `pg`, TypeScript, React, Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-15-bbui-store-design.md`, sections 2, 3, 5, 6, 7, 14, 15, "Tests" and "Delivery" (row S5), corrected by the pull request that brings this plan. Issue #134.

## S5 is four pull requests

| PR | Title | Waits on | Tasks |
|---|---|---|---|
| S5a | `feat(worker): end the claims whose nodes are back` | Nothing | 1 to 7 |
| S5b | `feat(worker): run the planned maintenances` | S5a, #122 M2, #263 4c | 8 to 14 |
| Mockup | No code: the screens of a plan that did not start | Nothing; can run beside S5a and S5b | 15 |
| S5c | `feat(live): plan a maintenance on a live site` | S5b, the approved mockup | 16 to 18 |
| S5d | `feat(worker): keep the first-seen times` | S5a, S5c | 19, 20 |

Each leaves a working app. After S5a, a claim ends by itself. After S5b, scripts and the lab can plan through the API while the pages still hide it. S5c opens the pages. S5d ends #134.

## Decisions

The maintainer's, 2026-12-28:

1. **With no service password, live mode starts and says so.** It ends no claim and refuses a new plan.
2. **"Until the maintenance ends" comes with #265,** with the rest of the silences. S5 has no silence link: no table, no route, no step of the tick.
3. **S5 does not wait for #264.** The worker calls the packs from the server, with its own account; #264 is about the browser's calls.
4. **The screens of a plan that did not start get a mockup first,** at 2560x1440.
5. **The first-seen times are a small pull request at the end.**
6. **Three or four pull requests.**

Mine, to check while reading:

7. **One lease, in the `worker` row, on both engines.** The spec had an advisory lock on a connection of its own for PostgreSQL. That connection can be lost while a pack is being called, and nothing would tell the call. With the row, every write of the worker checks in its own transaction that it still holds the lease. It is also one code path to test. The cost: when a server dies, the next one waits 60 s. A clean stop gives the lease back at once.
8. **`/readyz` does not wait for the packs.** The spec wanted the worker's first read. A pack that is down would then take BBUI out of service while its pages work. `/status` and `/metrics` say how the worker is.
9. **Two migrations:** `0004_worker` in S5a, `0005_plans` in S5b. A merged migration is never edited, and S5a has no use for the plans' tables.
10. **A pack that does not answer is not a pack that refuses.** A refusal (a 4xx, or a job that failed on a node) marks the node failed, as #52 decided. With no answer (a timeout, a 5xx, a refused login), the step stays due and is tried at each read, until it is 15 minutes late. The end is tried for as long as it takes. A plan is `waiting` only when no node took the step: once one did, the step closes at 15 minutes, and the nodes without an answer have failed (Task 11).
11. **A claim ends once its nodes have been clear for 2 minutes in a row, on data from at least 2 minutes after it was taken.** Someone takes a node, then drains it: until the drain shows, the node reads "in production". The age is that of Slurm's data (`as_of`), not of my read, since the pack does not read Slurm again during a job. The 2 minutes in a row are for an Alertmanager that has just restarted: it answers an empty list until Prometheus sends its alerts again, every minute by default. The server alone needs both: the simulated packs answer at once.
12. **`waiting` counts as live:** another plan cannot take its nodes, since "Start now" may still run it.
13. **"Start now" moves the start to now,** and the drain too when it has not run, then the plan is `scheduled` again. That is what the Director's "The plan starts" does.
14. **The worker's times in the journal are in UTC, and say so,** as the refusal of an overlapping plan does. The server knows no reader's zone.
15. **No `BBUI_WORKER_READ_EVERY`.** Nobody has asked for another period, and the tests inject theirs.
16. **`known_hosts` waits for S7,** which is the first to need the hosts that have left. Writes keep the check of S4, with the writer's login.
17. **"Back in production today" stays hidden on a live site until #264.** With plans alone it would leave out every node brought back from the packs' pages.
18. **The account is named `bbui`, with no variable to change it.** The packs sign with the login, and `src/store/plans.ts` and `src/data/validate.ts` know a plan's nodes, and count the length of a reason, with that name. Under another one, a plan would take every node for someone else's and leave it drained. `BBUI_SERVICE_USER` leaves the spec.

## Read before writing

| Fact, and where I read it | Consequence |
|---|---|
| `src/data/normalize/`, `src/data/production.ts` and `src/store/` reach no external package (imports followed from each entry). `src/config.ts` imports React | The server calls `fromWire` as it is. Task 1 takes the alert rules out of `src/config.ts` |
| A write is one transaction that awaits only its rows. PostgreSQL ends a silent one after 3 s, SQLite has one queue for everything (`server/db/`) | No pack is ever called inside `repository.write` |
| Supervision: `POST` and `DELETE api/hosts/<host>/maintenance` answer 200 or 409 at once; `POST api/hosts/<host>/probe` answers 202 and a job, for one host each. The job waits while the daemon is stopped | One call per node, 8 at a time, and a limit on the wait |
| Supervision writes the pass, then ends its job. A probe that crashes, or a daemon that restarts, ends the job `failed` with no new pass: the last one is then the old one. `GET api/hosts/<host>` gives `probes.request_id`, the job of an on-demand pass | Once the plan's probe job has ended, the last pass proves the node when it is that job's, or started later: someone may have run Probe now since |
| Slurm: `drain` and `resume` take a node set of 1000 characters at most and answer 202 and one job. 409 for the whole call when one node is in a running job. `results` is `{}` until the end. A pack restarted during a job ends it `failed` with no result | Split long sets, leave busy nodes out, and read the state again when there is no result |
| Slurm's pack refreshes its data every 30 s, but not while jobs run or wait: 200 nodes can take minutes, and the wrapper gives a node up to 120 s | After a job of the plan, its nodes are read only from an `as_of` later than the `ended` of that job, both on the pack's clock. That time is kept in the database |
| `GET slurm/api/jobs` gives the 50 newest jobs, or those of a host with `?host=`; a job keeps its `reason`, and its `started` is in whole seconds. Jobs are kept 7 days, then a 404 | Task 13 finds a job by host, and a drain by its signed reason, with no clock. A 404 in JSON is a job with no result |
| A 404 in HTML is Apache's: the pack is not installed, or not where I ask | It is no answer from the pack. The reads alone take it for "not installed" |
| slurmctld adds ` : <message>` to the reason of a drained node: "Not responding" when it loses it, "reboot complete" after some reboots (`set_node_reason`, 25.05). The "unexpectedly rebooted" branch, which replaces a reason, leaves out drained nodes | A node is still the plan's when its reason is the plan's, or starts with it followed by ` : ` |
| The packs of `user_interface` limit failed logins by address, and BBUI's inventory reads come from the same address | After a refused login, the worker waits 5 minutes, or until the password file changes |
| With #122 M2, a probe that could not check neither fails nor passes, and `uncheckedErrors` (`src/data/production.ts`) says from the host's events whether it holds the node | The return needs that rule too, and the events of such a host |
| `lab/site/http/` answers in the packs' formats from a simulated world | The tests of the plans play the packs with it, inside the process |

## Global Constraints

- **The demo does not change** in S5a, S5b and S5d: `make test-e2e` passes as it is.
- **The rules are written once, in `src/store/`,** with `now` as an argument. A rule moved there is moved in a commit of its own.
- **No pack call inside `repository.write`.** Every write of the worker goes through `asLeader` (Task 4).
- **The service password is in no log, error, answer or audit line.** A redirect is never followed.
- **The worker never changes power,** and never retries a node that failed.
- **No free text in an audit line:** an id and a length.
- **Shared SQL** on both engines, `STRICT` tables on SQLite, times in ms.
- **No dead code:** no silence link, history table or purge in S5. S5a only reads the packs: the client's writes come with Task 11.
- **Containers only,** `make` targets bare. One test file: `./devctl run pnpm vitest run <file>`; several files go under `flock /tmp/bbui-e2e.lock`.
- A test that fails first for each behaviour, `make check` before every commit, conventional commits in English in my voice, no trailer, `git commit -F <file>`, never amended. The pull requests write "Refs #134"; only S5d closes it.

## Review Focus

1. **BBUI is stopped in the middle of a drain, or never hears the answer.** Once back, it recognises what it did and does not drain twice, nor forget a node. Test: Task 13, "a stop between the call and its answer".
2. **A plan is cancelled while its drain or its start runs.** The nodes that get drained afterwards, and those already in maintenance, come back too. Tests: Task 12, "a cancel during the drain" and "a cancel during the start".
3. **The service password is wrong or has been changed.** BBUI serves, says it once in the log and in `/status`, does not lock the packs' login, and goes on by itself once the file is right. Test: Task 3, "a refused login".
4. **Two servers on one database.** One acts. If it is cut off while it calls a pack, it writes nothing afterwards, and a server that was frozen calls no pack when it wakes. Tests: Task 4, "a lease lost during a call"; Task 11, "a server that was frozen".
5. **A node goes silent or reboots during its maintenance.** It is still the plan's, and it comes back at the end if its probes pass. Test: Task 8, "a node that Slurm lost, or that rebooted".

## Files

| Path | Task | Content |
|---|---|---|
| `src/data/alertRules.ts` (new), `src/config.ts` | 1 | What `config.json` says of hosts and alerts, without React |
| `src/store/claims.ts`, `src/sim/bbui.ts` | 2 | `isClear` |
| `server/settings.ts`, `server/worker/packs.ts` (new) | 3 | The service account, the packs' client |
| `server/db/migrations/0004_worker.*.sql`, `server/db/repository.ts`, `server/worker/lease.ts` (new) | 4 | The lease and the gaps |
| `server/worker/reads.ts` (new) | 5 | From the answers to a `Snapshot` |
| `server/worker/{worker,claims}.ts` (new), `server/main.ts`, `server/http/{api,metrics}.ts` | 6 | The tick, the claims, the stop |
| `lab/users/`, `lab/compose.yml`, `lab/tests/`, `README.md` | 7, 14 | |
| `src/store/{plans,operations,contract}.ts`, `src/data/{plans,wire,model}.ts`, `src/sim/{planner,store}.ts` | 8 | `waiting`, the catch-up, Start now |
| `server/db/migrations/0005_plans.*.sql`, `server/db/repository.ts` | 9 | The plans' rows |
| `server/store/store.ts`, `server/http/api.ts`, `src/data/storeHttp.ts`, `server/testing/{store,packs}.ts` | 10 | The operations, over HTTP |
| `server/worker/{nodes,plans}.ts` (new) | 11 to 13 | The steps, the return, what was missed |
| `src/live/`, `src/pages/operations/`, `src/pages/overview/OperationsTiles.tsx`, `src/components/` | 16 to 18 | The pages |
| `src/data/signals.ts` (new), `src/pages/operations/issues.ts`, `server/worker/firstSeen.ts` (new) | 19, 20 | |

A test sits beside each file. On 2026-12-28, #122 M2 edits `src/data/{model,wire,production}.ts`, `normalize/`, `src/live/` and `lab/`, and #263 4c `src/live/`, `lab/` and the README. S5a meets them in `lab/` and the README only. S5b and S5c start once both are merged.

---

## S5a: the worker and the claims

### Task 1: the alert rules of `config.json`, without React

**Files:** Create `src/data/alertRules.ts` and its test. Modify `src/config.ts:331-405`.

**Interfaces:** Produces

```ts
/** `raw` is the block as parsed. A key that is wrong keeps its value in `base`, and has a line in `problems`. */
export function readHostRules(raw: Record<string, unknown>, base: HostRules): { rules: HostRules; problems: string[] };
export function readAlerts(raw: Record<string, unknown>, base: Config['alerts']): { alerts: Config['alerts']; problems: string[] };
/** The rules of the text of a `config.json`: the defaults for what is absent, wrong or not JSON. */
export function alertRulesOf(text: string): { rules: AlertRules; problems: string[] };
```

- [ ] **Step 1: Write the failing tests:** `alertRulesOf('{')` gives `DEFAULT_ALERT_RULES` and one problem; `{"hosts":{"labels":["nodename"],"bmcName":"bmc-{host}"},"alerts":{"ignore":"alertname=\"Watchdog\"","clusterWide":["ClusterDown"]}}` gives the four values; `{"hosts":{"bmcName":"bmc"}}` keeps `{host}-bmc`, with the sentence that `validateConfig` gives today.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/alertRules.test.ts`. Expected: FAIL, no such module.
- [ ] **Step 3: Move the two blocks** out of `validateConfig`, which calls them. `verdictColor` stays there, checked first, and the sentences and their order do not change.
- [ ] **Step 4: Run** the same, then `src/config.test.ts`. Expected: PASS, the second one unedited.
- [ ] **Step 5: Commit** `refactor(config): read the alert rules without React`.

### Task 2: when a node is clear, in the store's rules

**Files:** Modify `src/store/claims.ts`, `src/store/claims.test.ts`, `src/sim/bbui.ts:170-193`.

**Interfaces:** Produces

```ts
export interface ClearFacts {
  /** What Supervision says, `unknown` when its data is stale; null on a site without Supervision. */
  supervision: PackState | null;
  /** `up`: idle, mixed or allocated, and it answers. null for a host that is not a Slurm node. */
  slurm: 'up' | 'out' | 'unknown' | null;
  /** An alert that `holdsClaim` is on it. */
  alerting: boolean;
}
export function isClear(facts: ClearFacts): boolean;
```

- [ ] **Step 1: Write the failing test,** a table: `ok/up/no` and `ok/null/no` are clear, `null/up/no` too; `null/null/no` is not (no pack vouches for it); neither is any of `error`, `maintenance`, `unknown`, `out`, `slurm: 'unknown'` or `alerting: true`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/store/claims.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement,** and have the simulator's `clear` build the facts of a `SimHost` and call it. Its comment moves with the rule.
- [ ] **Step 4: Run** the same, then `src/sim/bbui.test.ts` and `src/sim/determinism.test.ts`. Expected: PASS, both unedited.
- [ ] **Step 5: Commit** `refactor(store): share the rule that ends a claim`.

### Task 3: the service account and the packs' client

**Files:** Modify `server/settings.ts` and its test. Create `server/worker/packs.ts` and its test.

**Interfaces:** Produces

```ts
// settings.ts, in LiveSettings
service: { passwordFile: string } | null; // null without BBUI_SERVICE_PASSWORD_FILE

// packs.ts
export type WorkerPack = 'cluster' | 'supervision' | 'slurm';
/**
 * `silent`: no answer to act on, and why, in one line with no address and no password. `notFound`: a
 * 404 that is not the pack's.
 */
export type Answer<T> = { status: number; body: T } | { silent: string; notFound?: true };
export type PackClient = {
  get<T>(pack: WorkerPack, path: string): Promise<Answer<T>>;
  /** Why the account cannot be used, for /status; null while it can. */
  fault(): string | null;
};
export function createPackClient(deps: {
  packsUrl: string; service: { passwordFile: string };
  fetch: typeof globalThis.fetch; readFile(path: string): string;
  now(): number; log(line: string): void; stop: AbortSignal;
}): PackClient;
```

- [ ] **Step 1: Write the failing tests:**
  - settings: no `BBUI_SERVICE_PASSWORD_FILE` gives `service: null`;
  - a call goes to `<packsUrl>/slurm/api/hosts` with the Basic login of `bbui` (`PLAN_USER`) and `redirect: 'manual'`;
  - 200, 202, 400, 404 and 409 are answers with their body; a timeout (10 s), a 3xx, a 429, a 5xx and a body that is not JSON are `silent`;
  - a 404 in HTML is `silent` with `notFound`, one in JSON is an answer: the check of the body comes before the status;
  - "a refused login": a 401 is `silent`, `fault()` is `The packs refused the login of bbui.`, one line is logged, and no pack is asked again for 5 minutes. A new content of the file ends the wait at once. A 403 gives `bbui needs the operator level.`;
  - a file that cannot be read asks nothing, gives a fault that names the variable and the code (`ENOENT`), and is tried again at the next call;
  - neither the log nor `fault()` ever holds the password, nor its Base64 form.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/worker/packs.test.ts`, then `server/settings.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** One line in the log when a fault begins, one when it ends. The sentences for a refused connection or certificate are those of `server/store/inventory.ts`: move `failureLine` to `server/packsFailure.ts`, for both.
- [ ] **Step 4: Run** the same and `server/store/inventory.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): call the packs with a service account`.

### Task 4: the lease and the gaps

**Files:** Create `server/db/migrations/0004_worker.{sqlite,pg}.sql`, `server/worker/lease.ts` and its test. Modify `server/db/{migrations,repository}.ts`, their tests and `server/db/pg/repository.pg.ts`.

The tables: `worker (id = 1, holder TEXT, heartbeat_at BIGINT)`, one row, both null at first; `gaps (id, started_at BIGINT, ended_at BIGINT)`.

**Interfaces:** Produces

```ts
// repository.ts
// Reads
worker(): Promise<{ holder: string | null; heartbeatAt: number | null }>;
gapsSince(at: number): Promise<{ from: number; to: number }[]>; // those that end at `at` or later, oldest first
// Writes
setWorker(holder: string | null, heartbeatAt: number | null): Promise<void>;
addGap(gap: { from: number; to: number }): Promise<void>;

// lease.ts
export const TICK_MS = 10_000;
export class LeaseLost extends Error {}
export type Lease = {
  /** Takes the lease, or renews it. False when another server holds it. */
  hold(): Promise<boolean>;
  /** `Repository.write`, which rejects with `LeaseLost`, nothing written, once another server holds the lease. */
  asLeader<T>(work: (rows: Reads & Writes) => Promise<T>): Promise<T>;
  /** Gives it back: the next server takes it at once. The heartbeat stays, for the gap. */
  release(): Promise<void>;
};
export function createLease(deps: { repository: Repository; holder: string; now(): number }): Lease;
```

- [ ] **Step 1: Write the failing tests,** on SQLite, and the two marked * on PostgreSQL too:
  - * two leases on one database: the first holds, the second gets false, and gets it 60 s after the last heartbeat, not at 59 s;
  - * "a lease lost during a call": the first lease holds, 61 s pass, the second takes it, then `asLeader` of the first rejects with `LeaseLost` and its write is not there;
  - after `release`, the other holds at once;
  - a heartbeat more than 60 s in the future (a clock that was set back) does not keep the lease from another server;
  - a gap is written when the lease is taken with a heartbeat more than 30 s old, from that heartbeat to now; none at 30 s, none on a new database, none on a renewal by the same holder within 30 s;
  - neither a renewal nor a gap moves the store's revision.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/worker/lease.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `holder` is a `randomUUID()` made at each start. `hold` reads the row and writes it in one `repository.write`.
- [ ] **Step 4: Run** the same, `server/db/migrations.test.ts`, then `make test-pg`. Expected: PASS, the schemas of the two engines equal.
- [ ] **Step 5: Commit** `feat(server): one worker per database`.

### Task 5: what the packs say, as the pages read it

**Files:** Create `server/worker/reads.ts` and its test.

**Interfaces:** Consumes `PackClient`, `AlertRules`. Produces

```ts
/**
 * `startedAt`: when the round began. `slurmAt`: the `as_of` of Slurm's nodes, in ms, null without one.
 * `alerts`: false when Alertmanager did not answer in this round.
 */
export type Seen = {
  snapshot: Omit<Snapshot, 'board'>; startedAt: number; slurmAt: number | null; alerts: boolean;
};
export type Reads = {
  read(): Promise<Seen>;
  /** By pack, the reads that gave nothing since the start. */
  errors(): ReadonlyMap<WorkerPack | 'alertmanager', number>;
};
export function createReads(deps: {
  packs: PackClient; alertmanager: string; fetch: typeof globalThis.fetch;
  rules: AlertRules; now(): number; log(line: string): void; stop: AbortSignal;
}): Reads;
/** The facts of `isClear` on a host, or null for one the federator does not list. */
export function clearFactsOf(seen: Seen, host: string): ClearFacts | null;
```

- [ ] **Step 1: Write the failing tests,** with the answers of `src/data/fixtures/`:
  - a round asks, side by side, `cluster/api/hosts`, the `api/summary` of Supervision and of Slurm, `supervision/api/hosts`, `slurm/api/hosts` and Alertmanager's `api/v2/alerts`, and nothing else;
  - a read that fails keeps its last answer, which turns stale after three refresh periods, so its hosts are not clear;
  - a 404 of a summary, in JSON or not (`notFound`), means "not installed" from the second round in a row: the first leaves the pack as it was;
  - an alert whose host label is the one `config.json` names is on that host, and an ignored one on none;
  - a silenced alert and an inhibited one both give `alerting: true`; with Alertmanager silent, `alerts` is false;
  - a host missing from the federator's list gives null; one of a site without Supervision gives `supervision: null`; a node whose Slurm data is stale gives `slurm: 'unknown'`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/worker/reads.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** on `fromWire`, with `NO_PART` for the parts the worker does not read (Operation, which does not count for a claim, the jobs, the silences, Loki).
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): read the packs and Alertmanager`.

### Task 6: the tick, the claims, the stop

**Files:** Create `server/worker/worker.ts`, `server/worker/claims.ts` and their tests. Modify `server/main.ts`, `server/http/{api,metrics,live}.ts` and their tests.

**Interfaces:** Produces

```ts
export type WorkerState = { leader: boolean; lastTick: number | null; fault: string | null };
export type Worker = {
  start(): void;
  state(): WorkerState;
  /** Starts nothing more, waits 3 s at most for the call under way, gives the lease back: 5 s in all. */
  stop(): Promise<void>;
};
/** A step of the tick. `seen` is the last round, null before the first. */
export type WorkerStep = (seen: Seen | null) => Promise<void>;
export function createWorker(deps: {
  lease: Lease; reads: Reads; steps: readonly WorkerStep[]; packs: PackClient;
  now(): number; after(ms: number, run: () => void): () => void; log(line: string): void;
}): Worker;
/** claims.ts */
/** How long the nodes of a claim are clear, in a row, and how much later than the claim their data is. */
export const CLAIM_SETTLE_MS = 120_000;
export function createClaimStep(deps: { lease: Lease; repository: Repository; now(): number; audit(line: string): void }): WorkerStep;
```

- [ ] **Step 1: Write the failing tests:**
  - the tick runs every 10 s, reads every third one, and two ticks never overlap; the lease is renewed every 10 s while a tick waits on a slow pack;
  - without the lease nothing is read. When the lease is lost, the tick under way stops at its next write, and the worker goes on trying to hold it;
  - a step that throws logs one line, and the other steps still run;
  - claims: a claim whose nodes were all clear in each round for `CLAIM_SETTLE_MS` ends, with the entry `ended`, "Back in production", by `bbui`, one move of the revision, and the line `AUDIT user="bbui" pack="bbui" action="claim.end" hosts="c017" result="ok" job="" message="c-12"`;
  - it does not end with one node of two clear, with an unknown node, with a node that left the inventory, or in a round where Alertmanager did not answer; after any of these, the 2 minutes start again;
  - "a long drain": a claim taken at 0, a drain of its node asked at 1 min whose job lasts 3 min, Slurm's `as_of` staying at 1 min meanwhile: the claim does not end at 2 min, nor after. The data counts from `CLAIM_SETTLE_MS` after the claim: `slurmAt` for a Slurm node, `startedAt` for another host;
  - "Alertmanager restarts": a claim held by an alert alone, an empty list for 90 s, then the alert again: it does not end;
  - a claim released or taken over between the read and the write is left alone: the step reads the claims again in its transaction;
  - `stop` during a call resolves within 3 s, and within 5 s when the database does not answer the release either; nothing is written after it;
  - `main`: without a password file, one line on stderr, `bbui: BBUI_SERVICE_PASSWORD_FILE is not set: claims do not end by themselves`, and the server serves;
  - `/status` has `worker: { leader, last_tick, gaps_7d, fault }`, and `worker: null` with no service account; `/readyz` is 200 while the packs are down;
  - `/metrics` has `bbui_worker_leader`, `bbui_worker_last_tick_timestamp_seconds` and `bbui_pack_read_errors_total{pack="slurm"}`, and none of them without the account.
- [ ] **Step 2: Run** each file. Expected: FAIL.
- [ ] **Step 3: Implement.** In `serveLive`, `worker.stop()` runs beside `running.stop()`, both before `live.idle()` and `database.close()`: 5 s for the two, then 3 s and 1 s, under Docker's 10 s. The clear rounds of each claim are kept in memory: after a restart, the 2 minutes start again. The rules come from the rendered `config.json` (`alertRulesOf`), whose problems are logged once.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): end the claims whose nodes are back`.

### Task 7: the lab and the documents

**Files:** `lab/users/users.yml`, `lab/users/bbui.password` (new), `lab/compose.yml`, `lab/tests/{store,worker}.test.ts` (the second new), `docker/db-image.sh`, `README.md`, `CLAUDE.md`.

- [ ] **Step 1: Write the failing lab tests,** in `worker.test.ts`: `/status` says `leader: true` and `fault: null`; a claim on a host with a failed check stays. In `make lab-test-slow`, since it takes more than 2 minutes: it ends by `bbui` once the check passes and its alert is gone, and the GPU scenario ends its claim that way, no longer by hand.
- [ ] **Step 2: Run** `make lab-test` and `make lab-test-slow`. Expected: FAIL.
- [ ] **Step 3: Add the account** `bbui`, level `operator`, its password file and the variable. The header of `users.yml` lists its lab password, as for the others. `db-image.sh` starts the image without the account, and checks the line and `/readyz`.
- [ ] **Step 4: The README:** in "Live mode", the account, whose name is always `bbui`, how to make its hash (`bbui hash-password`), the file and what BBUI does without it; when a claim ends, and that a Prometheus stopped for long lets its alerts expire in Alertmanager, so that a claim held by an alert alone ends; `/status` and the metrics, with an example alert on `bbui_worker_last_tick_timestamp_seconds`; "Known limitations" and "Phase 2" lose the line on claims that do not end. CLAUDE.md: `server/worker/` in "Layout".
- [ ] **Step 5: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make test-pg`, `make lab-test`, `make lab-test-slow`. Expected: PASS.
- [ ] **Step 6: Commit** `docs(worker): describe the service account`.

---

## S5b: the plans on the server

### Task 8: `waiting`, the catch-up and Start now, in the store's rules

**Files:** Modify `src/store/{plans,operations,contract,board}.ts`, `src/data/{plans,wire,model}.ts`, `src/sim/{planner,store}.ts`, `src/pages/operations/planned.ts` (the label only) and their tests.

**Interfaces:** Produces

```ts
// StorePlan.state, BbuiPlan.state and Plan.state gain 'waiting'
export const CATCH_UP_MS = 15 * 60_000;
export type PlanMove =
  | { type: 'run'; step: PlanStep; late: number }
  | { type: 'wait'; step: 'drain' | 'start'; dueAt: number }
  | { type: 'expire' };
/**
 * What the worker does with the plan at `now`, or null. The start is late from its time or from
 * `drainEnded`, the later of the two: a drain that ran past the start has missed nothing.
 */
export function nextMove(plan: StorePlan, now: number, drainEnded: number | null): PlanMove | null;
export function startRefusal(plan: StorePlan): string | null;
/** The plan as "Start now" leaves it. */
export function startedNow(plan: StorePlan, now: number): Pick<StorePlan, 'state' | 'drainAt' | 'startsAt'>;
export const NOT_STARTED = 'Not started before its end';
/** What the last pass of a node says. `events`: Supervision's of the host, null while they are not read. */
export interface PassFacts {
  failed: number; passed: number; notChecked: readonly Pick<ProbeResult, 'id' | 'lastChecked'>[]; latched: boolean;
  events: Parameters<typeof uncheckedErrors>[0]['events'] | null;
  /** Why Slurm holds the node out, without what Slurm adds to it. Empty when it is neither drained nor down. */
  slurmReason: string;
  outSince: readonly (number | null)[]; now: number;
}
/** `PlanNode.passes`; null when only the events, not read yet, can tell. */
export function passes(facts: PassFacts): boolean | null;

// operations.ts: linkSilence leaves PlanOperations
export interface PlanOperations { plan; cancelPlan; endPlan; startPlan(id: string): Awaitable<void> }
export interface SilenceLinkOperations { linkSilence }
// contract.ts: planContract without the silences, silenceLinkContract with them.
// PlanHarness gains miss(id): the store's worker was stopped until 16 minutes after the plan's drain.
```

- [ ] **Step 1: Write the failing tests:**
  - `nextMove`: a drain 14 minutes late runs, 15 too, 16 waits, with its `dueAt`; the same for a start whose drain ran; an end runs at any lateness, and gives it; a scheduled or waiting plan whose end has passed expires; a plan that returns has no move. A start due at 04:00 whose drain ended at 04:40 runs at 04:54 and waits at 04:56;
  - `passes`, a row each: nothing failed and one passed is true; one failed, a latched error, or nothing passed is false; a probe not checked with the events not read is null, with an error of this outage that names it false, with events that do not concern it true; with nothing left unchecked, the events are not needed. A node that Supervision drained for the probe not checked is false, with no event that names it, and with the events not read. So is a node whose probe not checked failed when it was last checked (`lastChecked`, #417), events read or not;
  - `startRefusal`: null for `waiting` only, else `Plan p-3 is scheduled: only a waiting plan can be started.`; `cancelRefusal` takes `scheduled` and `waiting`, and says `only a scheduled or waiting plan can be cancelled.`;
  - `startedNow` moves the drain only when it has not run;
  - "a node that Slurm lost, or that rebooted": with the plan's reason followed by ` : Not responding`, then by ` : Not responding : reboot complete`, the node is still the plan's in `stepTargets` and `toResume`. `[bbui] <reason> (plan p-30, alice)` is not that of p-3;
  - `planOverlap` counts a waiting plan; the board keeps one whose end is 8 days old;
  - the contract, for both suites that run it: Start now is refused unless waiting; a plan that was missed is `waiting`, starts, and can be cancelled; its entry is `start now`, by the user.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/store/plans.test.ts`, then `src/sim/store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `passes` is the rule that #122 M2 has put in `src/sim/planner.ts` (`passes`, `awaitsCheck`), moved here in a commit of its own; the planner calls it. `drainedByPlan` compares as "Read before writing" says, and the simulator no longer calls `ownReason` for it. `ownReason` (`src/data/normalize/slurmNodes.ts`) takes off ` : Not responding` alone: one function gives both the reason without what Slurm added, ` : reboot complete` included. `whyOf` dates a drain with it, so the change has tests of its own there. In `planner.ts`, `startPlan(w, id, user)`, and `missPlan(w, id)`, which puts a plan in `waiting` as the worker would, for the harness and the Director. The label is `Not started`.
- [ ] **Step 4: Run** the same, `src/sim/planner.test.ts` and `make test-e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(store): a plan that was missed waits for a person`.

### Task 9: the plans' rows

**Files:** Create `server/db/migrations/0005_plans.{sqlite,pg}.sql`. Modify `server/db/{migrations,repository}.ts`, their tests, `server/db/pg/repository.pg.ts`.

- `plans`: `id` (a number and a plain key, not an identity; `p-` is added in code, as for the entries), `kind`, `reason`, `assignee`, `author`, `created_at`, `drain_at`, `starts_at`, `ends_at`, `state`, `cancelled_at`, `drain_ran`, `returning`, `step`, `step_at`, `slurm_until`.
- `plan_hosts`: `plan_id`, `position`, `host`, `drained`, `maintained`, `failed`, `held`, `job`, `note`; key `(plan_id, host)`.
- `entries` gains `plan_id`, null but for a plan's entries.

**Interfaces:** Produces

```ts
/** The step under way: written before the packs are called, closed once they have answered. */
export type StepName = 'drain' | 'start' | 'probe' | 'stop' | 'resume';
export type PlanRow = StorePlan & {
  step: { name: StepName; at: number } | null;
  /** When its last Slurm job ended, on the pack's clock, null before one: older data says nothing of its nodes. */
  slurmUntil: number | null;
  /** By host: the pack's job under way, and why the host failed or was left, until the step's entry says it. */
  work: Map<string, { job: string | null; note: string | null }>;
};
// Reads
plans(filter: 'live' | { since: number }): Promise<PlanRow[]>; // live: scheduled, waiting, running, or returning
plan(id: string): Promise<PlanRow | undefined>;
nextPlanId(): Promise<string>;
// Writes
addPlan(plan: StorePlan): Promise<void>;
savePlan(plan: PlanRow): Promise<void>;
```

- [ ] **Step 1: Write the failing tests:** a plan reads back as it was written, `slurmUntil` included, its hosts in its order, on both engines; `savePlan` changes only its own hosts; `plans('live')` has a cancelled plan that returns, and not one that has come back; an entry of a plan reads back with its `plan`, one without has no such key; a plan of 5000 hosts goes in parts; `nextPlanId` is `p-1` on a new database, and `p-11` after ten plans.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/db/repository.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The id is needed before the insert, since `checkPlan` counts it in the length of the drain's reason. Writes run one at a time and no plan is deleted, so the highest plus one is free.
- [ ] **Step 4: Run** the same, then `make test-pg`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): keep the plans in the database`.

### Task 10: plan, cancel, end and start over HTTP

**Files:** Modify `server/store/store.ts`, `server/http/api.ts`, `src/data/storeHttp.ts`, `server/testing/store.ts`, `server/http/store.test.ts`, `server/db/pg/contract.pg.ts` and the tests beside them. Create `server/testing/packs.ts`.

**Interfaces:**
- `ServerStore` gains `plan(who, input)`, `cancelPlan(who, id, reason)`, `endPlan(who, id, reason)` and `startPlan(who, id)`; each gives the `StorePlan`.
- `createServerStore` takes `plans: { isRun: boolean; slurmNodes(authorization: string): Promise<ReadonlySet<string>> }`; `slurmNodes` rejects with `NoInventory` when Slurm does not answer.
- `createStoreHttp` gives `StoreOperations & PlanOperations`.
- `Worker` gains `wake(): void`: it ticks now, as after a write that made a step due, and does nothing without the lease.
- `server/testing/packs.ts`: `playedPacks(world: World): typeof globalThis.fetch`, on the routes of `lab/site/http/`, with the switches `silence(pack)` and `loseAnswer(path)` for Tasks 11 to 13.

| Route | Body | Answer |
|---|---|---|
| `POST /plans` | `{ kind, hosts, reason, drain_at, starts_at, ends_at, assignee }` | 201, `BbuiPlan` |
| `POST /plans/<id>/cancel`, `/end` | `{ reason }` | 200, `BbuiPlan` |
| `POST /plans/<id>/start` | None, with `Content-Type: application/json` | 200, `BbuiPlan` |

- [ ] **Step 1: Write the failing tests:** `planContract` over HTTP, on SQLite and on PostgreSQL; the board, the journal's `plan` filter and a host's record hold the plan and its entries; `POST /plans` with no service account is a 503, `BBUI runs no plan here: its service account is not set.`, and cancel and end still answer; a Drain only plan asks Slurm for its nodes with the writer's login, any other kind does not; the audit line is `plan.add`, `plan.cancel`, `plan.end` or `plan.start`, with `p-3, 9 characters`; a path such as `/plans/x/start` is a 404.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/http/store.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** A cancel sets `cancelled`, and `returning` when the drain ran or a step is under way, which the worker closes first (Task 12). End now sets the end to now and `returning`. After each write that makes a step due, the route's `after` wakes the worker. Until Task 13, the harness's `miss` writes `waiting` through the repository; from then on it stops the worker and moves the clock.
- [ ] **Step 4: Run** the same, then `make test-pg`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): serve the plans`.

### Task 11: the drain and the start

**Files:** Create `server/worker/{nodes,plans,calls,under}.ts` (the last two added on 2026-12-30) and the tests of the first two. Modify `server/worker/{packs,lease,reads}.ts` and their tests, `server/worker/site.ts` (corrected on 2026-12-30, it was `server/main.ts`).

**Interfaces:** Produces

```ts
// packs.ts, in PackClient; `createPackClient` gains the dependency `mayWrite(): boolean`
/** `silent`, and nothing sent, when `mayWrite` says no. */
send<T>(method: 'POST' | 'DELETE', pack: WorkerPack, path: string, body: unknown): Promise<Answer<T>>;
// lease.ts, in Lease
/** Whether the last `hold` that succeeded is 30 s old at most, by the time of day: a monotonic clock may stop with the machine. */
fresh(): boolean;
// nodes.ts
/** What the packs say now of the plan's hosts. `silent`: those Supervision said nothing of, and why. */
export type Nodes = {
  nodeOf(host: string): PlanNode; isSlurm(host: string): boolean;
  busy: ReadonlySet<string>; silent: ReadonlyMap<string, string>;
};
/** `silent` when Slurm does not answer, or Supervision for no host. `seen` says which packs the site has. */
export function readNodes(packs: PackClient, plan: PlanRow, seen: Seen): Promise<Nodes | { silent: string }>;
// plans.ts
export function createPlanStep(deps: { lease: Lease; repository: Repository; packs: PackClient; now(): number; audit(line: string): void }): WorkerStep;
```

Corrected on 2026-12-30:

- `Reads` gains `pack(name: 'supervision' | 'slurm'): 'there' | 'absent' | 'unknown'`, which `createPlanStep` takes as `pack`, with `stop`, in the place of `seen`: the plans' step runs at every tick, and no step opens while a pack is `unknown`.
- `readNodes` is `createNodeReader(deps)`, made at each tick: the plans of a tick share the lists of the packs, and each one gets its `Nodes`, with the jobs of Slurm in the place of `busy`, and `unanswered` for the hosts Supervision said nothing of.
- It is `silent` when Slurm's list has an `error` or no `as_of`, and when that list is older than three refresh periods with no job running, or than the end of a job on one of the plan's hosts.
- For the drain and the start, it reads `supervision/api/hosts`, then `supervision/api/hosts/<host>` for the plan's hosts that the list gives in maintenance. The detail of every host, and `passes`, are for the return (Task 12).
- Supervision that is not installed is silent for every plan but a Drain only one, and Slurm for a Drain only plan as well: they cannot run without it.
- A drain or a start does not open while another plan that returns, or whose end is due, has one of its nodes.
- For a drain, a list of Slurm older than three refresh periods is silent even while a job runs.
- A call with no answer may be done late: a host is "not done" only on a read made 2 minutes after it or more. Until then nobody calls for it again, and the step stays open, so the 15 minutes may last 17.
- A drain first looks for its own job, also when it opens and after a 409, and follows it. The step does not close while that job runs.
- A 400 of Slurm for a set fails no node: the set is made again from the next read of Slurm, and fails on a second 400.
- The calls of a plan last 60 seconds at most in a tick, and stop once the step is no longer due.
- `forbidden` in `packs.ts` is kept by pack and by level. A 403 is a silence, with the level of the account as its reason, and never the refusal of a node.

`readNodes` asks `slurm/api/hosts`, `slurm/api/jobs` and, for each host, `supervision/api/hosts/<host>`, 8 at a time. It is `silent` while Slurm's `as_of` is not later than `plan.slurmUntil`. `PlanNode.passes` is the shared `passes` (Task 8), on `fromSupervisionHost`; for a host with a probe not checked, it also asks `supervision/api/hosts/<host>/events`. With no answer there, the host is in `silent`: it never passes on events that were not read. With a 404 of the pack, it does not pass.

**A pack that is not installed is not a silent one.** Apache answers its paths with a 404, for ever. `readNodes` asks nothing of a pack that `seen.snapshot` gives as not installed (Task 5, two rounds): without Slurm, no host is a Slurm node; without Supervision, none is in maintenance. No step opens before the first round, nor while a pack's first 404 waits for the second.

**A pack that goes while a plan needs it is a silent one.** A role that runs again can take Slurm's Apache configuration away for a few rounds: the return would count the drained nodes as back, and forget them. So Slurm not installed is silent for a plan with a node in `drained`, and Supervision for one with a node in `maintained`. `drained` and `maintained` are written when a step closes, so a step that has sent a call to the pack counts too.

Every step goes through the same four moves, one plan at a time. The nodes are read first: while the packs are silent, no step opens.

1. **Open:** in `asLeader`, read the plan again. If `nextMove` or the return still wants the step, write `step` and `step_at`. Else stop here.
2. **Call,** outside any transaction, for the targets with no `job`. Write each job id as soon as it is known. Before each Slurm job, and before each group of 8 calls to Supervision, read the plan again: a cancel stops the calls that are left (Task 12).
3. **Follow:** ask each job until it ends, a tick at a time.
4. **Close:** in `asLeader`, record what the plan took, what failed and why, write the step's one entry with `noted`, set `slurm_until` to the `ended` of its last Slurm job (now, when the job has no result), clear `step`, move the revision.

**A 409 of Slurm is for the whole call,** though one node was busy: a job may start between the read of `api/jobs` and the call. It fails no node by itself. Read the jobs again, fail the busy nodes ("already in a running job"), send the others; after three 409 in a tick, go on at the next one.

**A drain or a start that is open when its 15 minutes pass** (`nextMove` gives the lateness). A job that the pack accepted is followed for as long as it runs. For the nodes without an answer:

| What is known | What the worker does |
|---|---|
| One node at least took the step | It closes the step. The others have failed: "Supervision did not answer" |
| None took it, and the packs were read since the last call | It clears `step`, and the plan is `waiting` |
| None is known to have taken it, and the packs were not read since the last call | It leaves the step open until they are: a call whose answer was lost may have worked |

- [ ] **Step 1: Write the failing tests,** on `playedPacks`, the world and the worker sharing one clock:
  - the drain takes the plan's Slurm nodes that nobody else holds; its entry is the one the simulator writes for the same plan (compare the two journals, but for ids and times);
  - the start puts every node in maintenance, signed; a Drain only plan starts with no maintenance and no entry;
  - a node drained by jdoe or already in maintenance is left, and the entry says so; a busy node fails with "already in a running job"; a 409 of Supervision fails that node alone; each goes no further;
  - a plan with no Slurm node drains nothing and still starts;
  - "a site without Slurm": a maintenance starts at its time and is not `waiting`; "a site without Supervision": a Drain only plan drains and starts. After a restart of BBUI, neither opens a step before the second round;
  - "a job that starts meanwhile": a job on one node of 200 begins after the read of the jobs. The drain is sent again without it, 199 nodes are drained, one has failed;
  - a start that 197 nodes took and 3 did not answer: at 15 minutes the plan is `running`, the 3 have failed. The same for a drain in two jobs whose second got no answer;
  - a start whose only answers were lost is not `waiting` before Supervision has been read, and is `running` when it says the nodes are in maintenance;
  - a drain whose job lasts 40 minutes, past the start: the start runs right after it;
  - "a server that was frozen": the clock jumps 31 s between Open and the call. `send` is `silent`, no pack is asked, and the step goes on once `hold` has succeeded again;
  - a write goes with `Content-Type: application/json`, and no log line has the password;
  - a set longer than 1000 characters goes in several jobs;
  - the start waits for the drain's job. A drain due at the same time as the start goes first.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/worker/plans.test.ts`, then `packs.test.ts` and `lease.test.ts` beside it. Expected: FAIL.
- [ ] **Step 3: Implement,** the rules from `src/store/plans.ts` only.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): drain the nodes of a plan and start its maintenance`.

### Task 12: the return

**Files:** Modify `server/worker/plans.ts` and its test.

The order: `probe` on the nodes in the plan's maintenance, `stop` (End maintenance) on those that pass, `resume` on those the plan still holds drained, then `finishOf`. A step with no node is skipped, with no entry. Closing one opens the next in the same write, so a restart knows where the return is.

**A node passes** when the plan's probe job has ended, its last pass is that job's (`probes.request_id`) or started at the job's `started` or later, and `PlanNode.passes` is true. A pass that ended more than 15 minutes ago is made again before `stop`.

**A cancel while a step is open** (the plan is still `scheduled` until its start closes): no call is sent any more, the calls under way end, and the step closes as usual, except that the plan stays `cancelled`. `drained` and `maintained` are written by that close, and the return needs them. A node whose answer was lost is read first. Then the return runs.

- [ ] **Step 1: Write the failing tests:**
  - each row of the table in the spec's section 7, the final state and the entries compared with the simulator's;
  - on a site without Slurm, a maintenance comes back with End maintenance alone; on a site without Supervision, a Drain only plan with Resume alone;
  - "a cancel during the drain": the job goes on, then every node it drained is resumed; a second job not sent yet never is;
  - "a cancel during the start", after 16 nodes of 40: the calls stop, 16 nodes are in `maintained`, the plan is never `running`, and the 40 come back. The simulator's start is instant, so the contract cannot see this;
  - a cancelled plan is not `held`, but the nodes that did not come back are in its `held`;
  - a node that fails its probe stays drained and in maintenance, named in `held`; so does one with a latched error, and one whose probe has not ended after 15 minutes, with "its probe did not end in 15 minutes";
  - a pass older than the plan's probe proves nothing: a job that ends `failed` because the daemon restarted leaves the old pass, which was good, and the node is held. A Probe now of jdoe after the plan's counts;
  - a node whose faulty probe was not checked is held; one whose events are not read waits, and comes back once they are and allow it;
  - the resume waits for Slurm data later than the plan's last job: with a drain that has just ended and older data, the node is not forgotten, nor is it when BBUI restarts between the two and the plan is then cancelled;
  - a node that jdoe brought back or drained again is left, and counts as back; one that Supervision drained again is held;
  - a resume whose job ended with no result is judged on the state of the node.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/worker/plans.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement. Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): bring back what a plan took out`.

### Task 13: what was missed, and what was cut

**Files:** Modify `server/worker/plans.ts` and its test, `server/testing/store.ts` (`miss` through the worker).

A step found open at a tick, with no call of this process under way, was cut. It is picked up from what the packs say. For a cancelled plan's `drain` or `start`, nothing is sent: "any other" is left.

| Step | A host with a job id | A host without one |
|---|---|---|
| `drain` | Follow the job | A job of `slurm/api/jobs?host=<host>` by `bbui` whose `reason` is the plan's signed reason: follow it. Else judge the node: already as the step wants it is done, any other is sent |
| `resume` | Follow the job | The same, for a `resume` by `bbui` that `started` at `step_at` or later, less 60 s: a resume has no reason, and the job's times are in whole seconds. Else judge the node |
| `start`, `stop` | None have one | `GET` the host: already as the step wants it is done, any other is sent |
| `probe` | Still running: follow it, its 15 minutes counted from now. Ended, or a 404: probe again, since that pass is from before the cut | Probe again: a second pass harms nothing |

The `reason` of a job is the text as it was sent: compare it with `signed(plan)`, not with the reason read on the node, to which the pack adds `[bbui] `.

A job that is a 404 (they are kept 7 days) ended with no result: the node is judged on its state.

- [ ] **Step 1: Write the failing tests:**
  - "a stop between the call and its answer", for each of the five steps: the worker is dropped after the call, a new one takes over, and the packs have been asked for one drain and one resume in all;
  - an answer lost on the way (`loseAnswer`) ends the same, with no restart;
  - a drain asked in the same second as `step_at` is found, and so is one that 50 newer jobs of other hosts follow;
  - BBUI down for 20 minutes during the plan's probe: a probe that ended meanwhile is made again, one that still runs is followed, and neither has failed for its length;
  - a cut in the middle of a start, then a cancel: nothing more is put in maintenance, and what was comes back;
  - BBUI down from 03:58 to 05:12 with a drain due at 04:00: the plan is `waiting`, with one entry `not started` by `bbui`, "Not started: due at 2026-12-28 04:00 UTC, BBUI was down from 2026-12-28 03:58 to 2026-12-28 05:12 UTC", and no pack was called;
  - Slurm silent for 16 minutes: the same state, "…, Slurm did not answer";
  - Slurm silent for 10 minutes: the drain runs, once;
  - a waiting plan whose end passes is `cancelled`, "Not started before its end", and its drained nodes come back;
  - an end that comes 74 minutes late runs, and its last entry says "74 minutes late"; 10 s late, it says nothing;
  - Start now on a waiting plan runs the drain, then the start, and keeps the end;
  - a pack that is silent at the return leaves the plan `running`, and it finishes when the pack answers.
- [ ] **Step 2: Run** the same file. Expected: FAIL.
- [ ] **Step 3: Implement.** The gap comes from `gapsSince(dueAt)`. "Did not answer" names the pack of the last `silent`, kept in memory; after a restart there is a gap instead.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): catch up with what was missed`.

### Task 14: the lab, the real packs, the documents

**Files:** `lab/site/director.ts` and its test, `lab/site/control/` if a label changes, `lab/tests/worker.test.ts`, `README.md`, `CLAUDE.md`.

- [ ] **Step 1: Write the failing lab test:** the `plan` scenario leaves its plan in BBUI, whose worker drains c065 to c068, starts their maintenance and brings them back; the world's own store holds no plan.
- [ ] **Step 2: Implement.** `labStore.plan` sends the plan to BBUI. "The plan starts" and "The plan ends" move times, which the API does not: in the lab, the scenario plans at the earliest time allowed, 5 minutes ahead, the start waits for its time, and the end is `POST /plans/<id>/end`. This test belongs in `make lab-test-slow`, since it waits those 5 minutes. `make lab-test` has a shorter one: plan, then cancel.
- [ ] **Step 3: Run** `make lab-test` and `make lab-test-slow`. Expected: PASS.
- [ ] **Step 4: Try the real packs, by hand:** `make lab-packs-up`, BBUI's image on their network with an account of theirs, one plan of 10 minutes on the three nodes, one of which gets a fault meanwhile. Expected: two nodes back, one `held`. The journal goes in the pull request.
- [ ] **Step 5: The README:** the plans over the API with `curl`, what a missed plan does, that a held node is brought back from the packs' pages until #264; "Phase 2" loses the line on the plans.
- [ ] **Step 6: Run** the checks of Task 7, step 5. Expected: PASS. **Commit** `docs(worker): describe the plans`.

---

## Task 15: the mockup, before S5c

No code, no pull request. One HTML file at 2560x1440, dark and light, approved by the maintainer through the Tech Lead, then linked in #134. It answers:

- **Planned:** how a plan that did not start looks in the calendar, in the list below md, and in the tab's badge.
- **Now:** where that plan goes, since an item of Now is about a node with a signal, and this plan's nodes may have none. Two variants: a banner above the list, or a row of its own.
- **The panel:** why it did not start, "Start now" (does it ask for a confirmation, as it drains at once?) and "Cancel…".
- **The Overview's tile** when the next plan is one that waits.
- **The worker does not run:** what Planned says when `/status` has a fault or no leader.
- **The Director:** the step that shows all this in the demo.

The maintainer approved it on 2026-12-28:

- **Now:** a banner above the counters, not a row of the table. The rows of Now are nodes with a problem, and a filter can hide a row. The same banner is in Planned. It names the plan, its nodes, who intervenes, when it was due and its end, with "Open the plan" and "Start now…". On a phone, the buttons go under the text.
- **Planned:** the calendar shows the plan in red, whatever its kind, with a title that starts with "Not started: ". The list below md has a red "Not started" badge.
- **Start now…** asks for a confirmation, from the banner as from the panel. It names the nodes and the time left before the end, which does not move, and asks for no reason.
- **The panel** says why the plan did not start, above its details, with "Cancel…" and "Start now…" below.
- **The Overview's tile** "Planned, next 7 days" turns amber and says "not started: …".
- **The worker does not run:** a red banner in Planned, "BBUI does not run the plans at the moment", with the reason. It comes before the banners of the plans.
- **The Director** has a scenario of two steps, "A plan that did not start": the plan waits, then the presenter starts it.

## S5c: the pages

This part is planned to the task. The tests on the looks are written from the approved mockup, which wins over the lines below.

### Task 16: the plans in the live source

**Files:** `index.html`, `server/http/site.ts`, `server/main.ts`, `src/app/{mode,startLive}.ts`, `src/live/{store,index}.ts`, `src/data/{source,fixtures/can}.ts`, `src/components/{actionAsks,actions/menuItems,actions/SilenceDialog}`, and their tests.

- [ ] **Step 1: Write the failing tests:**
  - a meta of its own in `index.html`, `bbui-plans`, is `yes` when the service account is set, and `can.plans` follows it. Not in `bbui-tools`: the live source counts those to share its places between the reads;
  - `plan`, `cancelPlan`, `endPlan` and `startPlan` of the live store go through `writes`, and the snapshot has the new board when they resolve;
  - `Can` gains `silenceLinks`: true in the demo, false on a live site. "Until the maintenance ends" and its sentence follow it, no longer `can.plans`;
  - with plans and no actions, `hasBack` is false.
- [ ] **Step 2: Run** each file. Expected: FAIL. **Step 3: Implement. Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(live): plan a maintenance on a live site`.

### Task 17: a plan that did not start, on the screens

**Files:** `src/pages/operations/{planned,params,issues}.ts`, `src/pages/operations/{PlannedTab,PlanPanel,NowTab}.tsx`, `src/pages/overview/OperationsTiles.tsx`, `src/sim/director.ts`, `tests/e2e/operations.spec.ts`, and the unit tests beside them.

- [ ] **Step 1: Write the failing tests:** `upcomingPlans` has a waiting plan whatever its start; the panel offers Start now and Cancel on one, and End now on a running one; a viewer sees the plan and neither button; Now shows it, and no longer once it has started; `PlanPanel` sends through `useStoreQueue`, so two different writes both leave, one after the other; the Director's step gives a plan that waits. The mockup shows a plan whose nodes nobody has touched. When the drain ran and the start was missed, the banner and the panel say that the nodes are drained, not that nothing has changed on them, and the confirmation speaks of the maintenance alone. For a Drain only plan, it speaks of the drain alone.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement. Step 4: Run** the same, then `make test-e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): show a plan that did not start`.

### Task 18: the lab in a browser, the looks

**Files:** `lab/tests/browser/plans.spec.ts` (new), `lab/tests/browser/{store,live-mode}.spec.ts`, `README.md`, `CLAUDE.md`.

- [ ] **Step 1:** in the lab, jdoe plans a maintenance on Planned, a second operator sees it, akim sees it with no reason and no button; jdoe cancels it. The tests that said Planned is hidden now say it of a site with no service account.
- [ ] **Step 2: Pictures** at 2560 and 1440, and at 390 for the list, dark and light, `reducedMotion: 'reduce'`, beside the mockup, in the pull request.
- [ ] **Step 3: The README:** Live mode has Planned; "Known limitations" says what a plan needs, and why Back today is still hidden.
- [ ] **Step 4: Run** the checks of Task 7, step 5. Expected: PASS. **Commit** `docs(live): describe the plans on a live site`.

---

## S5d: the first-seen times

### Task 19: the signals out of the pages

**Files:** Create `src/data/signals.ts` and its test. Modify `src/pages/operations/{issues,useReportFirstSeen}.ts` and `issues.test.ts`.

- [ ] **Step 1: Move** `untimedKeys`, `endedKeys` and what they alone need (`readsOf`, `signalsOf`, `isCheckOver`, `latchedOn`) as they are, with their tests. `issues.ts` imports them. The type `EndedKey` stays in `src/store/firstSeen.ts`, as `src/data/source.ts` takes it from there.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/signals.test.ts`, then `src/pages/operations/issues.test.ts` and `make test-screens`. Expected: PASS, no pixel differs.
- [ ] **Step 3: Commit** `refactor(data): the signals of a node out of the pages`.

### Task 20: the worker reports them

**Files:** Create `server/worker/firstSeen.ts` and its test. Modify `server/main.ts`, `README.md`.

**Interfaces:** `createFirstSeenStep(deps: { lease; repository; now }): WorkerStep`, on `untimedKeys`, `endedKeys` and `firstSeenChange`.

- [ ] **Step 1: Write the failing tests:** a node drained with no page open gets its key; one resumed loses it at the next round, so a second drain has a new time; a stale pack ends no key and adds none; nothing is written while nothing changes, but for one report every 10 minutes; past `FIRST_SEEN_MAX_KEYS`, the first ones go; a page and the worker that report the same key keep the older time.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** The pages go on reporting: a site with no service account needs them.
- [ ] **Step 4: Run** the same, then the checks of Task 7, step 5. Expected: PASS.
- [ ] **Step 5: Commit** `feat(worker): keep the first-seen times`. The pull request closes #134.

---

## Before each pull request

1. Merge `origin/main`.
2. `make check`, `make test-e2e`, `make test-e2e-image`, `make test-pg`, `make lab-test`, `make lab-test-slow`.
3. `dist-server/bbui.js` contains no `react` and no simulator, and `make test-build` passes.
4. A review of the whole branch, then Base BBUI's. For S5c, the pictures go to the maintainer.
5. After the merge, rebuild the demo.

## What S5 leaves

| What | Where it goes |
|---|---|
| Silences until the end of the maintenance: the table, the route, the step of the tick, `can.silenceLinks` | #265 |
| Back to production from BBUI for a held node, "Back in production today" | #264 |
| The history, the hosts that left, the purge, the gaps on screen | S7 (#136) |
| The summary contract, the account written by the role | S8 (#137) |
| The preferences and the site's config in the database: until then the worker reads `config.json` alone, not an admin's edits in their browser | S6 (#135) |
| A node that someone reboots with `scontrol reboot` and a reason of their own: it reads as theirs, and the plan leaves it | Written in the README, with S5b |
