# BBUI store, S3: the database in live mode. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In live mode, BBUI opens its own database at start, SQLite by default or PostgreSQL, brings its schema up to date after a copy, and says so in `/api/v1/status` and `/readyz`. `bbui hash-password` and `bbui backup` come with it. The demo does not change.

**Architecture:** `server/db/` holds one module per engine behind one small `Database` interface, a migrator they share, and a repository with the queries. The server listens first and answers "starting" until the database is ready, then swaps in live mode's handler. Migrations are numbered SQL files, one per engine, bundled into `dist-server/bbui.js`.

**Tech Stack:** Node 26.13 (`node:sqlite`, SQLite 3.54), `pg` 8.23.1, TypeScript 6, Vite 8 (server bundle), Vitest 5, PostgreSQL 15 and 18 in containers.

**Spec:** `docs/superpowers/specs/2026-12-15-bbui-store-design.md`, sections 2, 5, 6 (`/me`, `/status`), 11, 12, "Tests" and "Delivery" (row S3), with `2026-12-22-real-sources-design.md`, section 2. Both are corrected by the pull request that brings this plan. Issue #132.

## Decisions

The maintainer's, 2026-12-23, who also approved the plan and its build by one subagent per task:

1. Live mode refuses to start when it cannot open its database. One line says what to mount and which uid must own it.
2. `BBUI_DATABASE_URL` keeps its SQLite default, `sqlite:/var/lib/bluebanquise-ui/bbui.db`.
3. `pg` 8.23.1 and `@types/pg` 8.23.1 are approved for this build. Nothing else is added or bumped.

Mine, to check while reading:

4. **All pending migrations run in one transaction,** and the SQLite copy is made inside it from a second connection. The spec took a lock with one transaction and ran each migration in its own, which SQLite refuses. It is also safer: a migration that fails leaves the database as it was, so the previous image still runs on it.
5. **The server listens before it migrates.** A second BBUI whose port is taken stops before it touches the schema that the running one uses, and `/healthz` answers during a long copy. It does not answer during a wait for SQLite's lock, 5 s at most, which blocks the process. Meanwhile the container is healthy but not ready: whoever waits for BBUI asks `/readyz`, not the health check. A SIGTERM during the migration is acted on once it ends.
6. **`/me` does not depend on the database.** When the database does not answer, `/me` still gives the user and the role, without `last_visit`. A database outage must not close the monitoring pages.
7. **`last_visit` is null for everybody in S3.** Its writer, `PUT /me/last-visit`, is one of S4's endpoints. **`/status` has no `worker` in S3:** the field comes with the worker, in S5. v1 only grows, so adding it then breaks nobody.
8. **S3 creates two tables:** `schema_migrations` and `users (name, last_visit)`. The column is `name`, not the spec's `user`, which is a reserved word in PostgreSQL. Each later table or column comes with the pull request that reads it.
9. **`hash-password` also reads a pipe:** with no terminal it takes the password from stdin, once. The Ansible role (S8) calls it that way.
10. **The image does not get a `/var/lib/bluebanquise-ui` directory.** With one, a container started without a volume would keep its data in its own layer and lose it at the next upgrade.

## Measured before writing

In the dev image (Node 26.13.0), in throwaway folders:

| Fact | Consequence |
|---|---|
| `backup()` fails on the connection that holds a write transaction, and works from a second one in WAL mode | Task 3 |
| `backup()` copies 100 pages at a time by default and starts again at each write by another connection. Under constant writes it did not end in 5 s (2339 restarts). In one step (`rate: 2 ** 31 - 1`), 10,564 pages took 145 ms, and the copy passed `quick_check` | Tasks 3 and 7 always pass that `rate` |
| `PRAGMA journal_mode = WAL` does not wait for the busy timeout. With 10 processes starting at once on a new file, 25 starts of 1,910 failed with "database is locked". With a retry, none of 1,840 did | Task 3 retries it |
| `backup()` onto a file that a killed copy left behind fails with "database disk image is malformed" | Tasks 3 and 7 remove the `.partial` file first |
| A database file in mode 0444, already in WAL mode, passes `BEGIN IMMEDIATE`, `CREATE TABLE IF NOT EXISTS` and `COMMIT`. `PRAGMA user_version = <the same value>` fails on it with error 8. A directory in mode 0555 fails with 1544, whose low byte is 8 | Task 3 writes at every start, and compares `errcode & 0xff` |
| With a PostgreSQL that is frozen, `pool.end()` resolves at once but its sockets keep the process alive. Destroying them after 1 s ends it in 1,002 ms; with a live server it takes 2 ms | Task 4, `close()` |
| `node:sqlite` binds `$1`, `$2` from an object (`{ $1: 'a' }`), not from a list | The shared SQL uses `$n` on both engines |
| `DatabaseSync` and `Database` are the same class, but `@types/node` 26.6.12, the latest, only types `DatabaseSync` | Import `DatabaseSync`, until the types have the other |
| `pg` bundles with the settings of `vite.server.config.ts`, without `pg-native`, and queries a PostgreSQL 18 from a folder with no `node_modules` | No change to the build |
| `pg` gives a `BIGINT` as a string, and raises `error` on the pool when an idle connection breaks | Task 4 |
| PostgreSQL's `lock_timeout` covers advisory locks | Task 4 |
| Compose accepts a service that ends (`service_completed_successfully`) under `up --wait`, on the first and the second `up` | Task 9 |

## Global Constraints

- **The demo does not change:** no database, no new variable read, the same `docker run`.
- **No password in a message.** `BBUI_DATABASE_URL` may hold one: no error, log or start line quotes its value.
- **Shared SQL.** A query of the repository runs as it is on both engines: `$n` parameters, `ON CONFLICT`, `RETURNING`. What differs sits in the engine's module or in its migration files.
- **Times** are integer milliseconds in UTC in the database (`INTEGER` in SQLite, `BIGINT` in PostgreSQL), ISO 8601 in UTC on the wire.
- **SQLite tables are `STRICT`.** A migration file holds plain SQL, with no `BEGIN`, `COMMIT` or `PRAGMA`.
- **No dead code.** S3 adds no write to the repository, no transaction helper and no metric: S4 brings what its writes need.
- **Do not touch `vite.config.ts`** (#272 edits it). The PostgreSQL tests have a Vitest config of their own.
- **Dependencies:** `./devctl run pnpm add pg@8.23.1` and `./devctl run pnpm add -D @types/pg@8.23.1`, versions exact in `package.json`. Never `pnpm approve-builds`. If a supply-chain setting refuses the install, stop and ask.
- **Containers only,** `make` targets bare. Any other heavy command: `flock /tmp/bbui-e2e.lock <command>`. One test file: `./devctl run pnpm vitest run <file>`.
- A test that fails first, for every step that adds behaviour. `make check` before every commit. Conventional commits in English, in my voice, no trailer, `git commit -F <file>`, never amended.

## Review Focus

1. **Two BBUI start at once on one database.** One migrates and the other finds the work done. Only a migration that takes more than 5 s makes the second one stop, and its line says why. Tests: Task 3 "waits for a start that came first", Task 4 "two starts at once migrate once", Task 8 with two containers.
2. **PostgreSQL goes away while BBUI runs, then comes back, or freezes.** The process stays up, `/readyz` says 503 then 200, `/me` keeps answering, and BBUI still stops when asked. Tests: Task 4 "survives a server that stops", Task 5, Task 8 with a paused server.
3. **The data directory or the file is missing, read-only or someone else's,** as after a restore without a `chown`, **or the file is not a database.** One line, exit 1, nothing created. Tests: Task 3, Task 8.
4. **A wrong PostgreSQL URL or password.** The message names the host and the reason, never the password. It is never empty either: Node gives an `AggregateError` with no message when `localhost` refuses on both its addresses. Tests: Tasks 2 and 4.
5. **The disk fills up during the copy, or `bbui backup` runs while the server writes.** A copy that fails, or that a kill cuts short, stops the migration before its first statement, leaves no file under the final name and does not prevent the next start. A backup under writes ends, and it is whole. Tests: Tasks 3 and 7.

## Files

| Path | Task | Content |
|---|---|---|
| `eslint.config.js`, `src/sim/determinism.test.ts` | 1 | `src/store/` takes only types from the React files of `src/data/`, and no `import()` |
| `server/settings.ts` | 2 | `readDatabase` |
| `server/version.ts` | 3 | `APP_VERSION`, from `package.json` |
| `server/db/database.ts` | 3, 4 | `Database`, `Value`, `Row`, `DbError`, `openDatabase` |
| `server/db/migrations.ts`, `server/db/migrations/0001_users.{sqlite,pg}.sql` | 3, 4 | The files, their order, `migrate` |
| `server/db/sqlite.ts` | 3, 7 | `openSqlite`, `backupSqlite` |
| `server/db/postgres.ts` | 4 | `openPostgres` |
| `server/db/pg/{postgres.pg.ts,vitest.config.ts}`, `tests/pg.sh` | 4 | The tests that need a PostgreSQL |
| `server/db/repository.ts` | 5 | `createRepository` |
| `server/http/{starting,live}.ts`, `server/main.ts` | 5 | The start, `/me`, `/status`, `/readyz` |
| `server/auth/hash.ts`, `server/terminal.ts` | 6 | `hashPassword`, the hidden prompt |
| `server/bbui.ts` | 6, 8 | The terminal, the umask |
| `docker/db-image.sh` | 8 | The image with a database |
| `lab/compose*.yml`, `lab/tests/relay.test.ts` | 9 | The lab's database |
| `Makefile`, `.github/workflows/ci.yml`, `tests/make/e2e-teardown.sh` | 4, 8 | `make test-pg`, its CI job |
| `README.md`, `CLAUDE.md` | 9 | Live mode, the commands, the layout |

## Who else edits these files

- **#272, PR 1** (real packs): `Makefile`, `README.md`, `CLAUDE.md`, `vite.config.ts`, `lab/packs/`, `lab/site/http/`. S3 meets it in the first three. Whoever merges second merges `origin/main` first and keeps both sides: the `.PHONY` line of the `Makefile` is where they will collide.
- **#261** (PR 2b of the sources): `lab/compose.test.yml`, `lab/lab.sh`, `README.md`, `src/`. S3 meets it in `lab/compose.test.yml` (another service) and the "Live mode" section. S3 changes nothing in `src/` but `determinism.test.ts`.
- **#268** (bound the password checks) shares Node's four threads with `backup()` and PostgreSQL's DNS lookups. S3 does not touch it.

Tasks 1, 2 and 6 depend on nothing. Then 3, 4, 5, and 7, 8, 9. One pull request: `feat(server): the database in live mode`, `Closes #132`. Base BBUI reviews it before the merge.

---

### Task 1: `src/store/` stays free of React

Nothing in `server/` imports `src/store/` before S4. This closes the way in first, as asked on #132.

**Files:**
- Modify: `eslint.config.js`
- Test: `src/sim/determinism.test.ts`

- [ ] **Step 1: Write the failing tests,** in `describe('the store determinism lint rule')`, each for `src/store/board.ts` and `src/store/contract.ts`:
  - refused by `no-restricted-imports`, with a message that contains `takes only types from`: `import { useSource } from '../data/source';`, `import { useRangeQuery } from '../data/useRangeQuery';`, `import { useGpuQuery } from '../data/useGpuQuery';`, each used once;
  - refused by `no-restricted-syntax`, exactly one report, with a message that contains `src/store/ loads nothing on demand`: `export const l = () => import('../data/nodeset');`;
  - still allowed: `import type { Identity } from '../data/source';` (the case exists).
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/determinism.test.ts`. Expected: the new cases fail with `[]`.
- [ ] **Step 3: Change `eslint.config.js`.** Add to `STORE_PATTERNS` `{ regex: '^\\.\\./data/(?:source|use[A-Z][^/]*)(?:\\.[jt]sx?)?$', allowTypeImports: true, message: … }`. For `import()`, give the store a `no-restricted-syntax` of its own. Flat config replaces a rule's options, so take the simulator block's list into a constant that both use, and add for the store an `ImportExpression` selector that leaves out what the list already reports (the simulator and the Node built-ins), so that no import is reported twice.
- [ ] **Step 4: Run the file again, then** `make lint`. Expected: PASS, and no report in the repository.
- [ ] **Step 5: Commit** `test(store): keep React out of the store the server will import`.

### Task 2: The database's address

**Files:**
- Modify: `server/settings.ts`
- Test: `server/settings.test.ts`

**Interfaces:**
- Produces:
  - `type DatabaseSettings = { engine: 'sqlite'; path: string } | { engine: 'postgresql'; url: string }`
  - `readDatabase(env: NodeJS.ProcessEnv): DatabaseSettings`, throws `SettingsError`
  - `LiveSettings` gains `database: DatabaseSettings`

- [ ] **Step 1: Write the failing tests.** Accepted:

| `BBUI_DATABASE_URL` | Result |
|---|---|
| not set, or empty | `{ engine: 'sqlite', path: '/var/lib/bluebanquise-ui/bbui.db' }` |
| `sqlite:/data/x.db` | `{ engine: 'sqlite', path: '/data/x.db' }` |
| `postgresql://bbui:p%40ss@db:5432/bbui?sslmode=verify-full`, or `postgres://…` | `{ engine: 'postgresql', url: <as given> }` |

Refused with `BBUI_DATABASE_URL must be sqlite:/<path> or postgresql://<user>@<host>/<database>`: `sqlite:x.db`, `sqlite:/data/`, `sqlite://data/x.db`, `sqlite::memory:`, `mysql://bbui:hunter2@db/bbui`, `postgresql://bbui:hunter2@db:port/bbui`. For the last two, also `expect(message).not.toContain('hunter2')`.

`BBUI_DATABASE_URL_FILE`:
  - a file that holds the URL and a line feed gives the URL without it;
  - both variables set: `set BBUI_DATABASE_URL or BBUI_DATABASE_URL_FILE, not both`;
  - a missing file: `cannot read BBUI_DATABASE_URL_FILE (<path>): ENOENT`;
  - a file with a wrong value, or an empty one: the message above, starting with `BBUI_DATABASE_URL_FILE must hold`, and without the value.

And: demo mode with `BBUI_DATABASE_URL: 'nope'` still reads as the demo.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server/settings.test.ts`. Expected: FAIL, `readDatabase` is not exported.
- [ ] **Step 3: Implement it.** `readSettings` calls it in live mode only.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): read the address of the database`.

### Task 3: SQLite, with its migrations

**Files:**
- Create: `server/version.ts`, `server/db/{database,migrations,sqlite}.ts`, `server/db/migrations/0001_users.sqlite.sql`
- Test: `server/db/migrations.test.ts`, `server/db/sqlite.test.ts`

**Interfaces:**
- Produces:

```ts
// server/version.ts
export { version as APP_VERSION } from '../package.json';

// server/db/database.ts
export type Value = string | number | null;
export type Row = Record<string, Value>;
/** A fault of the database told in one line, with no password in it. */
export class DbError extends Error {}
/** `from`: the schema found, 0 for a new database. `copy`: the copy made before migrating. */
export type Opened = { from: number; schema: number; copy: string | null };
export interface Database {
  readonly engine: 'sqlite' | 'postgresql';
  readonly opened: Opened;
  /** One statement of the SQL both engines read, with `$1`, `$2`… for `params`. */
  query(sql: string, params?: Value[]): Promise<Row[]>;
  close(): Promise<void>;
}

// server/db/migrations.ts
export type Migration = { version: number; name: string; sql: string };
export type OpenOptions = {
  migrations: Migration[];
  appVersion: string;
  now(): number;
  /** How long to wait for another start's lock: 5000 by default, shorter in the tests. */
  lockWaitMs?: number;
};
/** `./migrations/0001_users.sqlite.sql` and the others, in order. */
export function readMigrations(files: Record<string, string>): Migration[];
export const SQLITE_MIGRATIONS: Migration[];
/** What an engine gives the migrator, once its lock and its transaction are taken. */
export type Session = {
  run(sql: string): Promise<void>;
  query(sql: string, params?: Value[]): Promise<Row[]>;
  /** Copies the database before a change and gives the copy's name; null when the engine makes none. */
  copy(): Promise<string | null>;
  /** How to go back, for the refusal of a newer schema, given the version of BBUI that first went past this one. */
  goBack(appVersion: string): string;
};
export function migrate(session: Session, options: OpenOptions): Promise<Opened>;

// server/db/sqlite.ts
export function openSqlite(path: string, options: OpenOptions): Promise<Database>;
```

The first migration:

```sql
-- Who has used BBUI, and when they last marked the board as read (ms, UTC).
CREATE TABLE users (
  name TEXT NOT NULL PRIMARY KEY,
  last_visit INTEGER
) STRICT;
```

`schema_migrations` is the migrator's own table: `version INTEGER NOT NULL PRIMARY KEY`, `name TEXT NOT NULL`, `applied_at` (ms) and `app_version TEXT NOT NULL`. Each engine creates it with `IF NOT EXISTS`, inside the transaction.

- [ ] **Step 1: Write the failing tests of `migrations.test.ts`:**
  - `readMigrations` sorts by number; throws on a gap (`0001`, `0003`), on two files with one number and on a name that is not `NNNN_name.<engine>.sql`;
  - no file of `SQLITE_MIGRATIONS` matches `/\b(BEGIN|COMMIT|ROLLBACK|PRAGMA)\b/i`.
- [ ] **Step 2: Write the failing tests of `sqlite.test.ts`,** on real files in a temporary directory, with migration lists of their own (`one`, `two`, `three`, each creating a table) and `now: () => 1_766_000_000_000`:
  - "creates the database": `opened` is `{ from: 0, schema: 1, copy: null }`, `PRAGMA journal_mode` is `wal`, `PRAGMA foreign_keys` is 1, and `schema_migrations` holds `{ version: 1, name: 'one', applied_at: 1766000000000, app_version: '0.5.0' }`;
  - "opens it again without a change": `{ from: 1, schema: 1, copy: null }`, and no `bbui.db.before-*` file;
  - "copies it before a migration": opened with `[one]` and a row added, then with `[one, two]` by version `0.6.0`: `{ from: 1, schema: 2, copy: 'bbui.db.before-0.6.0' }`. The copy, opened, is at schema 1 and has the row;
  - "keeps the last three copies": five upgrades leave the three most recent, and a file named `bbui.db.old` is not touched;
  - "changes nothing when a migration fails": `[one, two, broken]` from schema 1 rejects with a `DbError` that names `0003_broken`; the database is still at schema 1, without `two`'s table;
  - "changes nothing when the copy fails": a directory stands where the copy's file goes; rejects with a `DbError`, the schema is still 1 and no `.partial` file is left;
  - "copies over what a killed copy left": `bbui.db.before-0.6.0.partial` holds the first 3,000 bytes of a database; the upgrade passes and the copy is whole;
  - "refuses a newer schema, and names the copy that this version can read": 0.5.0 creates schema 1, 0.6.0 moves it to 2, 0.7.0 to 3. Opened with `[one]`: `the database is at schema 3, this BBUI knows up to 1: run a newer image, or restore bbui.db.before-0.6.0`. Not `before-0.7.0`, the most recent, which is at schema 2 and would be refused too. The name comes from `app_version` of the first migration this version does not know. When that file is gone, the message stops after `run a newer image`;
  - "waits for a start that came first": the other start has to be another process, since SQLite's wait blocks this one. A child (`node -e`, plain `node:sqlite`) takes `BEGIN IMMEDIATE` on the new file, creates `schema_migrations` with version 1, says so on stdout, and commits 300 ms later. The open that follows gives `from: 1` and runs nothing. The file is not in WAL mode yet, and that is the point: without the retry of step 4, this case fails every time with "database is locked";
  - "refuses a directory it cannot use", for a missing one: `cannot open /…/none/bbui.db: unable to open database file. Mount a directory that uid <uid> can write at /…/none, or set BBUI_DATABASE_URL`;
  - "refuses a database it cannot write", at a schema that is up to date: the file in mode 0444, then the directory in mode 0555: `cannot open …/bbui.db: attempt to write a readonly database. The file and its directory must belong to uid <uid>`. Skipped for root, as the file's other permission test is;
  - "says that another BBUI may be at work": a child holds the lock and the open is given a wait of 200 ms: `cannot open …: database is locked. Another BBUI may be migrating it`;
  - "refuses a file that is not a database": `cannot open …: file is not a database`, without the advice to mount;
  - "closes the file": after `close()`, no `-wal` and no `-shm`.
- [ ] **Step 3: Run them.** Expected: FAIL, the modules do not exist.
- [ ] **Step 4: Implement.** The order in `openSqlite`:
  1. open with `timeout: lockWaitMs`. Nobody is served yet, so blocking the process is fine here;
  2. `PRAGMA journal_mode = WAL`, tried again every 50 ms for `lockWaitMs` while `errcode & 0xff` is 5: this statement does not wait by itself;
  3. `BEGIN IMMEDIATE`, then `migrate`, then `PRAGMA user_version = <schema>`, then `COMMIT`, or `ROLLBACK` and close on any error. Nothing reads `user_version`: it is a real write at every start, the only way to see that the file is read-only before S4's first note is lost;
  4. `PRAGMA busy_timeout = 1000`: from here on a wait blocks every request.

  `migrate` reads the versions applied, refuses a newer one, calls `copy()` once when something is pending and `from` is above 0, then runs and records each migration. The copy removes a `.partial` file left by a killed one, opens a second, `readOnly` connection and calls `backup(source, '<file>.partial', { rate: 2 ** 31 - 1 })`, then renames it: a file with the final name is always whole. The file names come through `import.meta.glob('./migrations/*.sqlite.sql', { query: '?raw', import: 'default', eager: true })`, typed by `/// <reference types="vite/types/importMeta.d.ts" />`.
- [ ] **Step 5: Run again, then** `make typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(server): open a SQLite database and migrate it after a copy`.

### Task 4: PostgreSQL

**Files:**
- Create: `server/db/postgres.ts`, `server/db/migrations/0001_users.pg.sql`, `server/db/pg/postgres.pg.ts`, `server/db/pg/vitest.config.ts`, `tests/pg.sh`
- Modify: `package.json`, `pnpm-lock.yaml`, `server/db/{database,migrations}.ts`, `server/db/migrations.test.ts`, `Makefile`, `.github/workflows/ci.yml`, `tests/make/e2e-teardown.sh`

**Interfaces:**
- Consumes: Task 3's types and `migrate`.
- Produces:
  - `POSTGRES_MIGRATIONS: Migration[]`
  - `openPostgres(url: string, options: OpenOptions & { log(line: string): void }): Promise<Database>`
  - `openDatabase(settings: DatabaseSettings, deps: { appVersion: string; now(): number; log(line: string): void }): Promise<Database>` in `database.ts`: it picks the engine and its migrations
  - `make test-pg`

- [ ] **Step 1: Add the two dependencies** (Global Constraints), in a commit of their own: `chore(deps): add pg`. Check in the lockfile's diff that only `pg`, its 13 dependencies and `@types/pg` came in.
- [ ] **Step 2: Write `tests/pg.sh` and its target.** It sources `tests/teardown.sh`, labels its containers with `$E2E_LABEL`, and works on a private network with no port published. It starts PostgreSQL 15 and 18 side by side, both pinned by digest (`postgres:18.6-alpine@sha256:9ba53c7d41ea093baf5c1ba635ba5434c4f979880527d49bb7d9237d3193085b`, and the current `15-alpine`), data in a tmpfs. It waits for `pg_isready -h 127.0.0.1` (over TCP: the socket answers during the image's own setup), then runs Vitest once in the dev image with both URLs in `BBUI_TEST_PG`. The Makefile target: `tests/e2e-lock.sh tests/pg.sh`. Add a case to `tests/make/e2e-teardown.sh`: stopped while its tests run, `make test-pg` leaves no container.
- [ ] **Step 3: Write the failing tests of `postgres.pg.ts`,** for each server of `BBUI_TEST_PG`, each case in a database it creates:
  - creates, opens again, changes nothing when a migration fails, refuses a newer schema (`…run a newer image, or restore your own copy`), `copy` always null: Task 3's cases;
  - "two starts at once migrate once", with `Promise.all`;
  - "gives numbers for BIGINT": a `last_visit` of `1766000000000` comes back as that number;
  - "has the same schema as SQLite": the tables, and for each its columns' names, nullability and primary key, from `information_schema` and from `PRAGMA table_info`, are equal once `bigint` and `integer` both read as `INTEGER`, and `text` as `TEXT`;
  - "says why in one line, without the password", for a wrong password, a database that does not exist, a closed port on `localhost`, a name that does not resolve and an `sslrootcert` that names no file (`new Client()` itself throws then): the message starts with `cannot open the PostgreSQL database on <host>:<port>: `, goes on with a reason that is not empty, and does not contain the password;
  - "survives a server that stops": `pg_terminate_backend` on every connection of the database. The process gets no uncaught error, `log` gets one line per connection lost, and the next `query` answers;
  - "says that another BBUI may be at work": the lock held by another connection and a wait of 200 ms: the message ends with `Another BBUI may be migrating it`.
- [ ] **Step 4: Add to `migrations.test.ts`** (it runs in `make check`): both lists have the same versions and names, and the `BEGIN`/`COMMIT` rule holds for both.
- [ ] **Step 5: Run** `make test-pg`. Expected: FAIL.
- [ ] **Step 6: Implement `openPostgres`.** One `Client` migrates, with `connectionTimeoutMillis: 3000`: `BEGIN`, `SET LOCAL lock_timeout` to `lockWaitMs`, `SELECT pg_advisory_xact_lock(<a constant of ours>)`, `migrate`, `COMMIT`. Then a `Pool` with `max: 5`, `connectionTimeoutMillis: 3000` and `query_timeout: 3000`, so that a silent server costs a reader 6 s at most, under the 10 s the page waits for `/me`. Both read type 20 (`int8`) as a number. The pool has an `error` listener that logs one line: without one, Node ends the process. The reason in a message is the error's `message`, or its `code` when the message is empty. The `try` that writes it covers `new Client()` too.

  `close()` calls `pool.end()`, then waits 1 s at most for the sockets to close and destroys the others. The pool gets its sockets from us through `pg`'s `stream` option, a function that makes a `net.Socket` and keeps it in a set, so nothing private of `pg` is read.
- [ ] **Step 7: Run** `make test-pg`, then `make check`. Expected: PASS.
- [ ] **Step 8: Add the CI job** `test-pg`, on the model of `e2e-image`: `make build-image install test-pg`, 10 minutes at most.
- [ ] **Step 9: Commit** `feat(server): open a PostgreSQL database`.

### Task 5: Live mode opens its database

**Files:**
- Create: `server/db/repository.ts`, `server/http/starting.ts`
- Modify: `server/main.ts`, `server/http/live.ts`
- Test: `server/db/repository.test.ts`, `server/http/live.test.ts`, `server/main.test.ts`

**Interfaces:**
- Consumes: `openDatabase`, `Database`, `DbError`, `APP_VERSION`, `LiveSettings.database`.
- Produces:

```ts
// server/db/repository.ts
export type Repository = {
  /** The user's last "Mark as read", ms, or null. */
  lastVisit(user: string): Promise<number | null>;
  /** Rejects when the database does not answer. */
  check(): Promise<void>;
};
/** `log` gets one line when the database stops answering, and one when it answers again. */
export function createRepository(db: Database, log: (line: string) => void): Repository;

// server/http/live.ts: Deps gains
repository: Repository;
status: { version: string; schema: number; engine: 'sqlite' | 'postgresql' };

// server/http/starting.ts: every path but /healthz and /metrics is a 503 "BBUI is starting\n"
export function createStartingHandler(deps: { metrics: Metrics }): RequestListener;
```

- [ ] **Step 1: Write the failing tests.** `repository.test.ts`, on a SQLite file: null for a name with no row, the number for one with a row, null for a row whose `last_visit` is null; `check()` resolves, and rejects once the database is closed. Over a stand-in database that fails three times then answers: two lines in all, `the database does not answer: <reason>` and `the database answers again`.

`live.test.ts` (its `start` gains a repository that answers null, and `status: { version: '0.5.0', schema: 1, engine: 'sqlite' }`):

| Case | Expected |
|---|---|
| `GET api/v1/me` | `{"user":"akim","role":"viewer","last_visit":null}` |
| the same, `lastVisit` gives `1766000000000` | `"last_visit":"2025-12-17T19:33:20.000Z"` |
| the same, `lastVisit` rejects | 200, `{"user":"akim","role":"viewer"}`. The log line is the repository's: every open page asks each minute |
| `GET api/v1/status` as a viewer | 200, `{"version":"0.5.0","schema":1,"engine":"sqlite"}` |
| `HEAD`, and `POST` as JSON, on `api/v1/status` | 200 with no body; 405 with `Allow: GET, HEAD` |
| `api/v1/status` without a login | 401 (add it to the list of `is asked for on %s`) |
| `/readyz`, `check()` rejects | 503, `the database does not answer\n` |
| `/readyz`, `users.yml` broken too | 503, `users.yml cannot be read\n` |

`main.test.ts`, whose `liveEnv` gains `BBUI_DATABASE_URL: sqlite:<appDir>/bbui.db`:
  - the start line ends with `, 3 WebUI user(s), new SQLite database at schema 1`; on a second start, `, SQLite database at schema 1`;
  - "refuses to start without its database", for a directory that does not exist: exit 1, one line (Task 3's), and the port is free again;
  - "does not touch the database when its port is taken": exit 1, and `bbui.db` does not exist;
  - `createStartingHandler`, served alone: 200 on `/healthz`, 503 on `/readyz`, `/` and `/api/v1/me`, with no `WWW-Authenticate`;
  - "leaves a closed database": after the stop, no `-wal` file.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run server`. Expected: the new cases fail.
- [ ] **Step 3: Implement.** In `serve`, live mode goes: users files, template, site, listen with the starting handler, `openDatabase`, swap the handler, start line, wait for the stop, `running.stop()`, then `database.close()`. When the database refuses, stop the server first, then throw. `DbError` joins the errors `main` tells in one line. The start line after a migration: `SQLite database moved from schema 1 to 2, copy in bbui.db.before-0.6.0`. For PostgreSQL, the same without the copy. `/me` and `/status` go through one table of the API's routes by path, so that S4 adds its own there.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(server): open the database in live mode and tell its status`.

### Task 6: `bbui hash-password`

**Files:**
- Create: `server/terminal.ts`
- Modify: `server/auth/hash.ts`, `server/main.ts` (`Io`), `server/bbui.ts`
- Test: `server/auth/hash.test.ts`, `server/main.test.ts`

**Interfaces:**
- Produces:
  - `hashPassword(password: string): Promise<string>`: `scrypt:32768:8:1$<salt>$<hex>`, 16 characters of `[A-Za-z0-9]` from `crypto.randomInt`, a key of 64 bytes
  - `Io` gains `input: { terminal: boolean; ask(prompt: string): Promise<string | null>; all(): Promise<string> }`; `ask` shows nothing of what is typed and gives null when the person gives up

- [ ] **Step 1: Write the failing tests.** `hash.test.ts`: the form above; two hashes of one password differ; `verifyPassword` accepts `pässword:$1` and refuses another. `main.test.ts`:

| Input | Exit | stdout | stderr |
|---|---|---|---|
| terminal, `a` twice | 0 | the hash, alone | nothing |
| terminal, `a` then `b` | 1 | nothing | `bbui: the two passwords differ` |
| terminal, gives up | 130 | nothing | nothing |
| pipe, `a\n` or `a\r\n` | 0 | the hash of `a` | nothing |
| pipe, `a\nb\n` | 1 | nothing | `bbui: the password must be one line` |
| empty, either way | 1 | nothing | `bbui: the password is empty` |

- [ ] **Step 2: Run, see them fail, implement.** The prompts are `Password: ` and `Again: `, on stderr, so that `> file` keeps the hash alone. `terminal.ts` uses `node:readline/promises` with an output that writes nothing and `terminal: true`, and an `AbortController` that its `SIGINT` and `close` events trip. I tried that form in a pseudo-terminal: Backspace works, Ctrl-C and Ctrl-D give null. The unknown command's message now lists `serve, healthcheck, hash-password and backup`: `backup` joins the list with Task 7.
- [ ] **Step 3: Check by hand** in a terminal: `docker run --rm -it <image> hash-password` shows nothing of the password, and Ctrl-C leaves the terminal usable.
- [ ] **Step 4: Commit** `feat(server): hash a password for the users files`.

### Task 7: `bbui backup <file>`

**Files:**
- Modify: `server/db/sqlite.ts`, `server/main.ts`
- Test: `server/db/sqlite.test.ts`, `server/main.test.ts`

**Interfaces:**
- Produces: `backupSqlite(path: string, to: string): Promise<void>`, which Task 3's copy also uses for its `.partial` file and its rename.

- [ ] **Step 1: Write the failing tests:**
  - a backup of an open database holds its last committed row, and `PRAGMA quick_check` says `ok`;
  - "ends while the server writes": a second connection inserts a row every millisecond during the copy of a database of 2,000 pages or more. The backup resolves within 5 s. With the default `rate` it does not;
  - a truncated `<file>.partial` does not prevent the backup;
  - a file that exists is refused and keeps its content: `bbui: <file> already exists`;
  - a directory that does not exist: `bbui: cannot write <file>: unable to open database file`, and nothing is left behind;
  - no database at the address: `bbui: cannot open <path>: …`, and no empty database is created;
  - on PostgreSQL: exit 1, `bbui: backup copies a SQLite database: use pg_dump for PostgreSQL`;
  - without a file name, or with two: exit 2, `bbui: usage: bbui backup <file>`.
- [ ] **Step 2: Run, see them fail, implement.** The command reads `readDatabase(env)` only, not the other live settings, so it works in a container whose tools are misconfigured. The source is opened `readOnly`. On success it prints `bbui: backup written to <file>`.
- [ ] **Step 3: Run again, commit** `feat(server): back up a SQLite database while it is used`.

### Task 8: The image

**Files:**
- Create: `docker/db-image.sh`
- Modify: `server/bbui.ts`, `Makefile` (`test-e2e-image`)

- [ ] **Step 1: Write `docker/db-image.sh <image>`,** with `tests/teardown.sh`, its label and a private network, as `docker/e2e-image.sh`. `make test-e2e-image` runs it after the other, under a take of the lock of its own. The containers run `--read-only --tmpfs /tmp`, in live mode, with `lab/users` mounted. The data directory is a `mktemp -d` opened to all, since the runner's uid in CI is not 1000. It checks:
  1. with no data directory, the container ends with status 1 and its log says `Mount a directory that uid 1000 can write at /var/lib/bluebanquise-ui`;
  2. with one, `/readyz` is 200, and `/api/v1/status` as `akim` gives schema 1 and `sqlite`;
  3. `bbui.db` has mode 600;
  4. `docker exec … node /app/dist-server/bbui.js backup /var/lib/bluebanquise-ui/b.db` succeeds, and a second time fails;
  5. two containers started together on one new directory both reach `/readyz` 200, and exactly one log says `new SQLite database`;
  6. after `docker restart`, `/readyz` is 200 and the log says `, SQLite database at schema 1`;
  7. `docker stop` ends with status 0 in under 5 s, on SQLite and, after `docker pause` of the server, on PostgreSQL;
  8. with a row `999` added to `schema_migrations` by the image's own Node, the start ends with status 1 and `run a newer image`;
  9. on PostgreSQL 18, with `BBUI_DATABASE_URL_FILE`: `/api/v1/status` says `postgresql`. This is what proves that `pg` survives the bundle;
  10. `printf 'pw\n' | docker run --rm -i <image> hash-password` prints a line that starts `scrypt:32768:8:1$`.
- [ ] **Step 2: Run** `make test-e2e-image`. Expected: FAIL on check 3, the mode is 644.
- [ ] **Step 3: Set `process.umask(0o077)`** first thing in `server/bbui.ts`, with the reason: the database and its copies hold people's notes, and the server writes no other file.
- [ ] **Step 4: Run again.** Expected: PASS. Commit `test(server): check the image with a database`.

### Task 9: The lab and the documents

**Files:**
- Modify: `lab/compose.yml` (its header), `lab/compose.demo.yml`, `lab/compose.test.yml`, `lab/tests/relay.test.ts`, `README.md`, `CLAUDE.md`

- [ ] **Step 1: Write the failing lab tests** in `relay.test.ts`: `/me` for `akim` is `{ user: 'akim', role: 'viewer', last_visit: null }`; `/api/v1/status` for `akim` matches `{ schema: 1, engine: 'sqlite' }` with a `version` string.
- [ ] **Step 2: Give the `bbui` service its data.** In `compose.test.yml`, `tmpfs: [/tmp, /var/lib/bluebanquise-ui:mode=1777]`, as the tools have theirs (a compose override adds to the list: check with `docker compose config` that `/tmp` is there once). In `compose.demo.yml`, a named volume `bbui`, which `make lab-down` keeps and `make lab-clean` drops. A named volume belongs to root when the image lacks the directory (decision 10), so a one-shot service `bbui-data` runs `chown 1000:1000 /var/lib/bluebanquise-ui` as root with BBUI's image, `network_mode: none`, and `bbui` waits for it with `condition: service_completed_successfully`.
- [ ] **Step 3: Run** `make lab-test`. Then, with the Tech Lead's word, `make lab-up`, `make lab-down`, `make lab-up`: the second start says `SQLite database at schema 1`, not `new`. Measure `memory.peak` of `bbui` as the header of `compose.yml` tells, and change `mem_limit` only if twice the peak no longer fits.
- [ ] **Step 4: Write the README,** section "Live mode":
  - the `docker run` gains `-v /var/lib/bluebanquise-ui:/var/lib/bluebanquise-ui`, after `install -d -o 1000 -g 1000 -m 0700 /var/lib/bluebanquise-ui`;
  - the two variables, and the refusals that join the list of those that stop the start;
  - a part "The database": the default; PostgreSQL 15 or later, with `sslmode=verify-full` for TLS and the `_FILE` form for the password; what `/readyz` and `/api/v1/status` say; that nothing writes to it yet;
  - backups: `docker exec <container> node /app/dist-server/bbui.js backup <file>`, the restore in five lines (stop, move `bbui.db`, its `-wal` and its `-shm` away, copy the backup as `bbui.db`, give it to uid 1000, start), `pg_dump` for PostgreSQL;
  - upgrades: the copy, the three kept, and that going back means restoring it;
  - `hash-password`.
- [ ] **Step 5: Write CLAUDE.md:** `make test-pg` under Commands, `server/db/` in the layout, and that a migration is a pair of files, never edited once merged.
- [ ] **Step 6: Commit** `feat(lab): keep BBUI's database` and `docs: the database of live mode`.

## Before the pull request

1. Merge `origin/main`.
2. `make check`, `make test-pg`, `make test-e2e`, `make test-e2e-image`, `make lab-test`. The `make` targets take turns on the machine lock.
3. Read the server's bundle: `dist-server/bbui.js` contains no `react`, and requires nothing that is not a Node built-in, `pg-native` in its lazy branch aside.
4. A review of the whole branch, then Base BBUI's.
5. The pull request says that a site already running live mode from `main` must mount a data directory before it upgrades. No release has live mode yet, so no published version breaks.
6. After the merge, rebuild the demo.

## What S3 leaves

| What | Where it comes |
|---|---|
| The writes, `PUT /me/last-visit`, the transactions, the `revision` table and `bbui_store_revision`; the contract suite over HTTP on both engines; `make test-pg` then runs it too | S4 |
| Foreign keys and migrations. Rebuilding a parent table inside the transaction (create, copy, `DROP`, rename) empties its children through `ON DELETE CASCADE`, with no error. Before the first foreign key, `openSqlite` migrates with `foreign_keys` off, runs `PRAGMA foreign_key_check` before `COMMIT`, then turns them on | S4, which brings `entry_hosts` and `claim_hosts` |
| "Write, restart, read again" in the lab | S4, the first write |
| `worker` in `/status`, the worker's part of `/readyz`, the leader lock | S5 |
| The preferences' columns of `users` | S6 |
| `bbui_db_size_bytes`, the purge, `PRAGMA optimize` | S7, the first table that grows without a person |
| The daily backup timer, the data directory made by Ansible, `hash-password` called by the role | S8 |
