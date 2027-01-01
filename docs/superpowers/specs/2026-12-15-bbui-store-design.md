# The BBUI store and its server (phase 2)

Status: approved by the maintainer (2026-12-15). Corrected on 2026-12-21 where the code differs, while planning S2: what the board is built from and where (section 14), the catch-up rule and the preferences and configuration validation, which nothing outside the UI calls before S5 and S6 (sections 9 and 14, "Tests", "Files", "Delivery"). Corrected on 2026-12-22 by the sources spec, `2026-12-22-real-sources-design.md`: where the UI reads the mode (section 2), the relay's paths (section 6), and what is left to S3 ("Delivery"). Corrected on 2026-12-23 while planning S3: how a migration takes its lock and makes its copy (section 11), the `users` table (section 5), what `/me` and `/status` answer before S4 and S5 (section 6), and `hash-password` without a terminal (section 2). Corrected again on 2026-12-23 while planning S4: the audit lines and a viewer's rights (section 3), the claims' tables and the known hosts before S5 (section 5), the calls and their statuses (section 6), the name of the copies (section 11), and S4 in five pull requests, with plans and silence links in S5 ("Delivery").

This spec designs the backend BBUI gets in phase 2: a small server with its own database, next to the BlueBanquise packs. It is designed now and coded in phase 2. Nothing here is built before its consumer exists.

It builds on two specs that already define part of the store's wire format, and does not change what they define except where section 15 says so:

- the host page spec, `docs/superpowers/specs/2026-12-15-host-page-v2-design.md` (PR #51), section 9: notes, "I'm on it" and the logbook;
- the Operations spec, `docs/superpowers/specs/2026-12-15-operations-page-design.md` (PR #52), section 11: the board, the journal, the thread, claims on several nodes, plans, silence links, first-seen times and the last visit.

The maintainer's decisions are in `.superpowers/sdd/2026-12-14-open-points-choices.md`, sections "BBUI STORE DECISIONS", "BBUI STORE DESIGN" and "BBUI STORE DESIGN, batch 2-3". Below, "(maintainer)" marks the maintainer's decisions and "(my call)" marks mine. My calls are listed at the end.

## Why

- BBUI's own data lives in the simulated world, in one browser tab: notes, claims, the logbook, the journal and plans. A team needs it shared and kept. No BlueBanquise pack has a place for it (maintainer): monitoring is Prometheus, Thanos and Grafana.
- Some work must happen while nobody has BBUI open. A planned drain runs at 04:00, a claim ends when its nodes come back, a silence tied to a maintenance expires, and the alert history keeps counting.
- The admin's configuration overrides and everyone's preferences live in one browser. The role is a demo switcher.

## Vocabulary

- **The packs.** These are the WebUI packs of the `bluebanquise.management` collection: Supervision (SSH probes, latched errors, maintenance), Operation (power and boot through the BMC, console logs), Slurm (drain and resume) and the federator (the cluster overview at `/webui/cluster/`). Each one is a daemon on the management host, listening on `127.0.0.1` and served by Apache under `/webui/<pack>/`.
- **The server.** BBUI's Node process in phase 2. It serves the UI, the store API and the worker.
- **The store.** The server's database and its API, under `<base>/api/v1/`.
- **The worker.** The part of the server that acts on time and on state, with nobody logged in.
- **The relay.** The server's routes to Alertmanager, Prometheus (or Thanos) and Loki. It is designed here and delivered with the phase-2 sources spec, which uses it.
- **Demo mode, live mode.** In demo mode, the simulator runs in the browser and no store or worker runs. This is today's behavior. In live mode, the server talks to a real cluster and keeps the store.

## Goals

1. **One server process, in TypeScript on Node** (maintainer). It runs in the existing image and serves the UI, the store API and the worker.
2. **SQLite by default, PostgreSQL as an option** (maintainer).
3. **The packs' accounts.** BBUI checks logins against the same users files as the packs, with the same roles (maintainer). One login works for BBUI and for every pack. The identity is read in one place, so a site directory can replace it later (maintainer).
4. **Served like the federator,** under `/webui/bbui/` by the Apache of the management host (maintainer). The container listens on `127.0.0.1`.
5. **Everything the decision lists,** with the wire of #51 and #52 kept: notes, claims, the logbook, the journal, plans, silence links, first-seen times, the last visit, shared saved filters, the team watch list, alert comments, following a node or a group, alert history and stats, preferences, the site configuration, and accounts and roles.
6. **A worker** that runs plans, ends claims, expires silences, records the alert and host history and purges old history. It catches up on missed plan steps by the maintainer's rule.
7. **Automatic migrations at start,** with a copy of the SQLite file first (maintainer).
8. **An Ansible role, `bluebanquise_ui`, with podman,** kept in this repository (maintainer).
9. **High availability follows the management node** (maintainer).
10. **The demo is unchanged.** `docker run -p 8080:8080 ghcr.io/sckyzo/bluebanquise-ui` still runs the simulator, with no database and no flag (my call).

## Out of scope

- **The lab** (maintainer: it comes next, with its own spec). It is a docker compose that plays a BlueBanquise site:
  - the simulator, run in Node, serves the packs' routes with Basic logins, the 488 hosts' metrics and their logs;
  - a real Prometheus, Alertmanager and Loki, fed by the alert rules of `docs/monitoring-requirements.md`;
  - Apache;
  - BBUI in live mode.

  Live mode is built and tested against it.
- **The client side of the real sources.** The `HttpSource` of the packs, Alertmanager, Prometheus and Loki, their normalizers and the inventory source belong to the phase-2 sources spec, which comes after the lab. This spec only gives the server they go through: the packs through Apache, and the other three through the relay (section 6).
- **Screens for features with no design yet:** the team watch list, following, alert history and stats, and sharing a saved filter. This spec defines their data and API. Each screen gets its own design, and its API lands with it (see "Delivery").
- **Logging in with the site directory** (LDAP, FreeIPA, AD or an OIDC provider such as Keycloak). Section 4 describes the next step. It needs the packs to accept it first (maintainer).
- **MariaDB** as a third engine (my call, see "Approaches").
- **Active/active replicas** (maintainer: high availability follows the management node).
- **Email, webhooks and chat notifications** (maintainer: following notifies inside BBUI only).
- **Several clusters in one BBUI.** It is one BBUI per cluster, on that cluster's management host (my call).
- **Editing a note.** A correction is a new note. An admin can redact the text of a note that holds a secret, for example a BMC password pasted by mistake (section 9, my call).

## Anti-goals

- A second set of accounts to manage, or an action that a person made but the packs record as `[bbui]`.
- A service secret in the browser.
- A store that loses data without anyone asking: an upgrade with no copy, a purge that reaches the logbook.
- A worker that acts twice, or that acts hours late without a person deciding it.
- A worker that ends a claim or returns a node to production from pack data older than three refresh periods. That would break the BlueBanquise rule "old data is unknown, never green".
- A UI that reads the server differently from the simulator. The wire, the normalizers and the store's rules stay the same.
- Free text served to a viewer (README: "A viewer gets the summaries only").
- Store rules written twice, once for the simulator and once for the server, free to drift apart.
- A demo that needs more than one `docker run`.

## Constraints

What I found and checked (the packs' sources in `bluebanquise/bluebanquise`, `collections/management/roles/*`):

- **The packs log users in with HTTP Basic and nothing else.** The code is `webui_auth.py`, the same file in all four packs. Users come from `/etc/bluebanquise/webui/users.yml`, which Ansible writes from `bluebanquise_webui_users`, then from `/etc/bluebanquise/webui/users.d/*.yml` in alphabetical order. `users.d` holds the service accounts, and each file is dropped by the role that owns the account. A user already defined in an earlier file is ignored. An entry needs a `password_hash` and a `role` among `viewer`, `operator` and `admin`, each level holding the rights of the one before.
- The hash is Werkzeug's: `scrypt:32768:8:1$<salt>$<hex>` by default, `pbkdf2:sha256:<iterations>$<salt>$<hex>` also accepted.
- The files are read again whenever one changes. They are readable by root and the `bluebanquise-webui` group only.
- The realm is `BlueBanquise` in every pack, so after one login the browser sends the same user and password to every pack at the same address.
- **Every request to a pack is checked,** even from `127.0.0.1`. A write that is not JSON gets 415. An unknown user takes as long to refuse as a wrong password.
- **Every write leaves an audit line** on stdout, in this format: `AUDIT user="jdoe" pack="…" action="…" hosts="…" result="ok|failed|refused" job="…" message="…"`. Slurm records a drain reason as `[<user>] <reason>`.
- **Where the packs listen.** The daemons listen on `127.0.0.1`: the federator on 8090, Supervision on 8091, Operation on 8092 and Slurm on 8095. Apache (the `http_server` role) serves them under `/webui/<pack>/`, without TLS. The haproxy role serves HTTPS outside the management network.
- **The summary contract.** `GET /webui/<pack>/api/summary` (viewer) gives the state of the cluster and of every host. `GET /webui/<pack>/api/hosts/<host>/summary` (operator) gives one host. Contract version 1 only grows.
- **The roles BlueBanquise offers** include `podman`, `pcs`, `drbd`, `keepalived`, `haproxy` and `mariadb`. It has no PostgreSQL role.
- **The image.** It runs unprivileged on port 8080 and works with a read-only root filesystem, with `/tmp` as the only writable path. The build stage is on `node:26-bookworm-slim`.
- **The repository's supply-chain rules** do not get weakened to approve a native build script. So:
  - SQLite comes through `node:sqlite`, which ships with Node. It is a release candidate (stability 1.2) since Node 25.7, and Node 26.11 deprecates `DatabaseSync` in the documentation in favor of `Database`.
  - PostgreSQL comes through `pg`, which is pure JavaScript. `pg-native`, a separate package, is not used.
- **The simulator stays deterministic,** and the data goes wire, then `normalize/`, then the model, as the repository's rules say.

## Approaches

**Accounts** (maintainer):

| Approach | Chosen? |
|---|---|
| The packs' users files now, the site directory later: BBUI reads the identity in one place | Chosen: one login and the same roles everywhere, and no change asked of BlueBanquise |
| The site directory from the start: Apache logs users in against LDAP or OIDC and passes the name and groups to BBUI and to the packs | Phase 2 would wait on a change to `webui_auth.py` that the BlueBanquise developers have to accept |
| BBUI's own accounts (OIDC or LDAP in BBUI alone) | The packs cannot see that login. Users would log in a second time for the packs, or BBUI would act as one service account and `sinfo -R` would show `[bbui]` for everyone |

**Placement** (maintainer):

| Approach | Chosen? |
|---|---|
| Like the federator: Apache serves BBUI under `/webui/bbui/`, and the container listens on `127.0.0.1` | Chosen: it is the packs' origin, so the browser sends the same login, with no relay to the packs and no cross-origin rules. TLS comes from haproxy, as for the packs |
| BBUI on its own port, relaying to the packs itself | A second door to secure, and BBUI would have to pass the login on |

**Language** (maintainer):

| Approach | Chosen? |
|---|---|
| TypeScript on Node | Chosen: it shares `wire.ts`, `nodeset.ts`, `validate.ts`, `rules.ts` and the store's rules with the simulator, so one contract suite runs against both |
| Go, as notificator | The types and rules would be rewritten and kept in line by hand |
| Python and Flask, as the packs | The rules would be rewritten, and the repository would carry two stacks |

**High availability** (maintainer):

| Approach | Chosen? |
|---|---|
| Follow the management node: one instance next to the packs. On a pcs and DRBD site, it is one more resource of their group | Chosen: BBUI is useless without the packs, which run on that node only |
| One instance, with high availability documented later | Not chosen |
| Active/active on PostgreSQL | It forces PostgreSQL and protects nothing more while the packs have one node |

**Engines** (my call, within the maintainer's SQLite and PostgreSQL):

| Approach | Chosen? |
|---|---|
| SQLite and PostgreSQL only | Chosen: SQLite on the DRBD volume covers high availability, and a site that already runs PostgreSQL (for Grafana, say) can use it |
| MariaDB as well, since BlueBanquise ships a role for slurmdbd | A third SQL dialect to test, for no case the other two miss |

**The process** (my call):

| Approach | Chosen? |
|---|---|
| One Node process serves the UI files, the API and the worker, and replaces nginx in the image | Chosen: one process for a read-only container, with no supervisor inside. Apache sits in front on a site |
| nginx and Node in one container | Two processes, and an init to start them |
| Two containers, the UI and the store | The demo would need compose |

**How a browser learns of changes** (my call):

| Approach | Chosen? |
|---|---|
| Polling with an ETag on the store's revision, as #52 designed for the board | Chosen: the UI already refreshes on a period, a 304 costs nothing, and Apache needs no long-lived connections |
| Server-sent events or WebSocket | Long connections through Apache, and fan-out code, for a gain of a second or two |

**Alert history** (my call):

| Approach | Chosen? |
|---|---|
| The worker reads Alertmanager's alerts every 30 s and records each firing period | Chosen: it changes nothing in `alertmanager.yml`, and a downtime shows as a gap |
| BBUI as an Alertmanager webhook receiver | It needs a route in every site's `alertmanager.yml`, and BBUI would see only what routing and grouping send |
| Read Prometheus' `ALERTS` series | History would be limited to the Prometheus retention, often weeks, where the maintainer asked for 13 months |

**Exploitation** (maintainer): keep everything except the alert and host history, which is kept 13 months and adjustable in Settings. Migrate automatically at start, after a copy. Install with the Ansible role and podman. On missed plan steps, the end always catches up and the drain and start catch up only within 15 minutes. Settings has the last word over Ansible. Following notifies inside BBUI only. An alert comment is a note linked to the alert. Preferences all live in the database, appearance included.

## Design

### 1. Where BBUI runs

```
browser ──HTTPS──> haproxy ──> Apache on the management host
                                ├─ /webui/cluster/      ─> federator  127.0.0.1:8090
                                ├─ /webui/supervision/  ─> daemon     127.0.0.1:8091
                                ├─ /webui/operation/    ─> daemon     127.0.0.1:8092
                                ├─ /webui/slurm/        ─> daemon     127.0.0.1:8095
                                └─ /webui/bbui/         ─> BBUI       127.0.0.1:8099
                                                             ├─ UI files
                                                             ├─ store API, under /webui/bbui/api/v1/
                                                             ├─ relay (with the sources spec)
                                                             └─ worker ─> packs as `bbui`, Alertmanager
                                                                 │
                                                       SQLite on /var/lib/bluebanquise-ui | PostgreSQL
users: /etc/bluebanquise/webui/users.yml + users.d/*.yml, mounted read-only into BBUI
```

- The browser calls the packs itself, through Apache, with the user's own login, as the federator does today. The host spec and #52 already rely on this: power batches and actions run in the browser.
- BBUI listens on port 8099 of the host (my call, outside the packs' 8090 to 8095).
- **Fixed in phase 2:** the server, the store and the worker. The relay is designed here and lands with the sources spec.

### 2. The server and the image

**Modes** (my call). `BBUI_MODE=demo` is the default, `live` is the site's.

| | Demo (default) | Live |
|---|---|---|
| UI | The simulator in the browser, as today | Real sources (sources spec) and the store over HTTP |
| `/api/` | 404 | The store |
| Database, worker | None | Open, running |
| Login | None, and the role switcher stays | Basic, from the users files |
| Base path | `/` | `/webui/bbui/` (set by the role) |

**The image.** A single runtime stage on Node, pinned by digest like the build stage. It runs as an unprivileged user with a read-only root filesystem, `/tmp` writable, and `/var/lib/bluebanquise-ui` as the data volume in live mode. The server:

- serves `dist/` with today's rules: hashed assets `immutable` for a year, `index.html` `no-cache`, the SPA fallback, and on every answer the headers of `docker/security-headers.conf` (CSP, `nosniff`, `no-referrer`, `DENY`). nginx leaves the image. The image's end-to-end tests prove the swap changes nothing (section "Tests");
- renders `config.json` from the `BBUI_*` variables at start, as the nginx template does today, with the same checks and fallbacks. The mode and the base path are in meta tags of `index.html`, not here: a template that a site mounts would not carry them, and a broken one would show the simulator on a live site.
  - **Templates sites already mount keep working** (two-phase rule, my call). The server reads a template mounted at `/etc/bluebanquise-ui/config.json.template`, or else at today's `/etc/nginx/templates/config.json.template` (the README's way to set `kpis`), or else its built-in one. It substitutes exactly what nginx's start script substitutes: the defined `BBUI_*` variables, nothing else (in live mode, a known variable that is not set becomes an empty string). A test renders the same templates both ways and compares. The old path logs a deprecation line, and goes two releases later.
- answers `GET /healthz` (the process is up) and `GET /readyz` (live: the database answers and `users.yml` can be read). It does not wait for the packs (corrected on 2026-12-28, with S5's plan): a pack that is down would take BBUI out of service while its pages work. `/status` and `/metrics` say how the worker is. Both are outside the base path, so Apache never serves them. The image's `HEALTHCHECK` calls `/healthz` through the server's own `healthcheck` command, because the image has no wget;
- answers `GET /metrics` in Prometheus format, outside the base path, for a Prometheus on the same host. It exposes `bbui_worker_last_tick_timestamp_seconds`, `bbui_worker_leader`, `bbui_store_revision`, `bbui_http_requests_total{route,code}` and `bbui_pack_read_errors_total{pack}`, then with the history (S7) `bbui_db_size_bytes` and `bbui_history_gaps_total` (my call). A site can alert when the worker stops.

**Commands** of the same entry point (my call):

| Command | Does |
|---|---|
| `bbui serve` | The default |
| `bbui hash-password` | Asks a password twice, or reads it once from stdin when there is no terminal, as the role does, and prints a Werkzeug-format scrypt hash, for `bluebanquise_webui_users` and for the role's service account |
| `bbui backup <file>` | A consistent hot copy of the SQLite database (`node:sqlite` `backup()`); refused on PostgreSQL |
| `bbui healthcheck` | Exit 0 when `/healthz` answers |

**Variables** (my call). The `BBUI_*` variables of the README stay. They give the deployed configuration, and the deep links stay links. Added:

| Variable | Default | Meaning |
|---|---|---|
| `BBUI_MODE` | `demo` | `demo` or `live` |
| `BBUI_LISTEN` | `0.0.0.0:8080` | Address and port; the role sets `127.0.0.1:8099` |
| `BBUI_BASE_PATH` | `/` | The role sets `/webui/bbui/` |
| `BBUI_DATABASE_URL`, or `_FILE` | `sqlite:/var/lib/bluebanquise-ui/bbui.db` | Or `postgresql://bbui@host/bbui`; the `_FILE` form reads it from a secret. Live mode does not start when it cannot open its database (maintainer, 2026-12-23): the line it prints says what to mount, and for which uid |
| `BBUI_USERS_DIR` | `/etc/bluebanquise/webui` | Holds `users.yml` and `users.d/` |
| `BBUI_PACKS_URL` | `http://127.0.0.1/webui` | Where BBUI reads the packs, through Apache: the host list from S4 on, the rest with the worker, which calls them there too |
| `BBUI_SERVICE_PASSWORD_FILE` | none | The password of the worker's account, as a secret. The account is always `bbui`: the packs sign with the login, and the plans know their nodes by that name (corrected on 2026-12-28). Without it live mode starts and says so (maintainer, 2026-12-28): no claim ends by itself, and a new plan is refused. A file that cannot be read, or a login that the packs refuse, does not stop it either: the worker says why and tries again |
| `BBUI_ALERTMANAGER_API` | `http://127.0.0.1:9093` | For the worker; the relay uses it too later |

The relay adds `BBUI_PROMETHEUS_API` and `BBUI_LOKI_API` with the sources spec. Live mode refuses to start, with one clear line, when one of its required variables is missing or invalid. Demo mode reads none of them.

### 3. Logins and roles

**One login for BBUI and every pack** (maintainer):

- In live mode every path under the base path asks for Basic credentials, with `WWW-Authenticate: Basic realm="BlueBanquise"`, the packs' realm. The browser shows its own login window once, then sends the same user and password to BBUI and to every pack.
- **Pages are protected too,** not only the API, as in the packs: the login window comes before the UI (my call).
- **The users files.** BBUI reads `users.yml`, then `users.d/*.yml`, by the rules of `webui_auth.py`: the same order, the same "first definition wins", the same required fields, the same levels. A user valid for the packs is valid for BBUI, and the reverse. The files are read again as soon as one of them changes.
- **Hashes.** `scrypt` and `pbkdf2:sha256` in Werkzeug's format, checked with Node's `crypto`. A hash that does not parse refuses the login and logs one line. An unknown user gets a check against a dummy hash, so the answer takes as long as for a known user.
- **The cost of a check** (my call). A scrypt check takes about 80 ms, and the UI calls the store on every refresh. The server keeps the users it has checked in memory, keyed by a SHA-256 of the user, the password and the stored hash. An entry lives until it has not been used for 5 minutes (each use renews it since 2026-12-24), and the cache empties when a users file changes. Changing a password or a role therefore takes effect at once, as in the packs.
- **Writes are JSON or nothing:** 415 otherwise, as in the packs. That is their defense against a form posted from another site. No CORS headers are ever sent.
- **Audit lines.** Every write that reached the store prints one line in the packs' format, with `result="failed"` when the database lost it. A first-seen report prints none, since every open page sends them, and neither does a write that a check refused, since it wrote nothing and its message may quote what was typed. A line carries `pack="bbui"`, for example `AUDIT user="jdoe" pack="bbui" action="note.add" hosts="c017" result="ok" job="" message="n-412, 84 characters"`. The same escaping and 8000-character cut apply (my call). journald and Loki then hold BBUI's writes next to the packs'.
- **No free text in audit lines** (my call). For a note, a logbook entry, a watch-list reason or a plan's reason, the message gives the entry's id and its length, not the text. The store is where the text lives. A secret pasted into a note by mistake therefore never reaches journald or Loki, and redacting the note removes it (section 9).

**Roles.** The role comes from the users file. The rights are the README's and #52's:

| | Viewer | Operator | Admin |
|---|---|---|---|
| Board, host record, status, own preferences, own follows, last visit | Yes, filtered (#52: no free text; the entries stay, their `text`, `part`, `serial` and `ticket` null) | Yes | Yes |
| Journal, thread, alert history with its notes | 403 | Yes | Yes |
| Notes, logbook, claims, the record of an action, plans, silence links, first-seen | 403 | Yes | Yes |
| Team watch list | Names only | Read, write | Read, write |
| Shared saved filters | Read | Read, add, delete own | Delete any |
| Site configuration and retention | Effective values only | Effective values only | Read and write |
| Redact a note | No | No | Yes |
| Alert counts and durations (stats) | Yes, no text | Yes | Yes |

**The worker's account** (my call). `users.d/bbui.yml`, written by the role, has the `operator` level: it drains, starts and ends maintenance, probes and resumes for plans. It never changes power. Its password reaches the container as a podman secret (`BBUI_SERVICE_PASSWORD_FILE`). The worker signs its drain reasons `[bbui] <reason> (plan p-3, alice)`, as #52 decided.

**In the UI, in live mode:**

- The user menu says "Signed in as jdoe (operator)", and the role switcher is gone. Basic has no logout of its own: Log out sends the request of the packs' button (maintainer, 2026-12-27, #349; the sources spec, section 7). It first waits for a write under way, 5 s at most, and its page says when the last change may not have been saved.
- The role comes from `GET <base>/api/v1/me`. A role changed in the users file applies on the next request, and the UI reads `/me` again every minute.
- The "Demo" badges of the host spec and #52 do not show.

### 4. The site directory, later

This is the next step (maintainer). It is written down so that phase 2 leaves room for it, not built.

- **Apache logs the user in once,** against LDAP, FreeIPA or AD (`mod_authnz_ldap`) or an OIDC provider such as Keycloak (`mod_auth_openidc`). It passes the user and their groups to BBUI and to the packs.
- **Groups map to roles** in the inventory, for example `bluebanquise_webui_groups: { operator: [hpc-ops], admin: [hpc-admins] }`. Disabling someone in the directory removes their access everywhere.
- **In BBUI,** a second identity provider takes the place of the users files behind the same function: `identify(request) → { user, role } | null`. Nothing else in the server reads a header or a file to know who is calling.
- **What the packs must accept first.** `check_request` in `webui_auth.py` refuses any request without Basic credentials, even from `127.0.0.1`. Trusting a name from Apache must not let any local account act under someone else's name by calling `127.0.0.1:809x` with a header. The channel (a Unix socket only Apache can reach, or a secret Apache adds and the daemons check) is to be chosen with the BlueBanquise developers, because the packs need the same one.
- **The users files stay** the default and the fallback while sites move to the directory, by the two-phase rule.

### 5. The database

**Engines.**
- **SQLite**, through `node:sqlite`: one file, `/var/lib/bluebanquise-ui/bbui.db`, in WAL mode, with foreign keys on and a busy timeout.
- **PostgreSQL**, through `pg`: one database, `bbui`, with a small pool (5 connections).

The SQL stays in the subset both engines share (`ON CONFLICT`, `RETURNING`). The few differences (the types, how a write is locked) sit in one module per engine (my call).

**Times and ids** (my call):
- Times are integer milliseconds in UTC (`BIGINT` in PostgreSQL). The wire keeps ISO 8601 in UTC, as #51 and #52 say.
- Ids keep the simulator's form, `<prefix>-<number>`, taken from the row's key: `n-` notes, `l-` logbook, `j-` journal, `c-` claims, `p-` plans, `f-` filters, `w-` watch list. The client treats them as opaque.

**One table of entries** (my call). Notes, logbook entries, the records of actions, and the claim, plan and watch-list events are all journal entries. #52 already says they write their own entries. The host record's `notes` and `logbook` are queries on that table, so no text is stored twice.

**Tables:**

| Table | Holds |
|---|---|
| `schema_migrations` | `version`, `name`, `applied_at`, `app_version` |
| `entries` | `id`, `kind` (`note`, `logbook`, `action`, `claim`, `plan`, `watch`, `removal`), `hosts` (node set), `action`, `text`, `part`, `serial`, `ticket`, `out_since`, `batches`, `plan_id`, `alert_fingerprint`, `alert_name`, `author`, `created_at`, `redacted_by`, `redacted_at`, `redacted_reason` |
| `entry_hosts` | `entry_id`, `host`: the expanded node set, indexed by host, for "entries on c017" |
| `claims`, `claim_hosts` | The claims held now, and the claim of each host, with the host as the key: one claim at most. A claim that ends is deleted, and its history is in the journal |
| `plans`, `plan_hosts` | #52's plan, plus `state` with `waiting` (section 7), the steps done and when each ran, and `freed_at`, when another plan that shares a node was last over. Per node: what the plan did to it (drained, put in maintenance, or nothing), the step that failed on it, and whether it came back |
| `silence_links` | `silence_id`, `hosts`, `created_at`, `expired_at`. With the silences of a live site (#265) |
| `first_seen` | `key`, `at`, `last_sent_at` |
| `users` | `name` (`user` is a reserved word in PostgreSQL), `last_visit`, `preferences` (JSON), `preferences_updated_at`: a row appears with a user's first write |
| `follows` | `user`, `kind` (`hosts` or `group`), `target` |
| `shared_filters` | `id`, `page`, `name`, `query`, `author`, `created_at` |
| `watch` | `id`, `hosts`, `reason`, `author`, `created_at`, `removed_by`, `removed_at` |
| `config_overrides` | One row: the overrides as JSON, `updated_by`, `updated_at` |
| `known_hosts` | `host`, `first_seen`, `last_seen`: the union of the hosts the packs' summaries name. With the history (S7) |
| `alert_occurrences` | `fingerprint`, `alertname`, `labels` (JSON), `hosts`, `severity`, `starts_at`, `ends_at`, `last_seen_at`, `silenced`, `inhibited` |
| `host_transitions` | `host`, `at`, `state` (the federated state), `in_production` |
| `gaps` | `from`, `to`: when the worker did not run |
| `worker` | One row: `holder`, `heartbeat_at` (the lease, section 7), `slurm_seen_at` (when Slurm's pack last answered, written once an hour at most) |
| `revision` | One row: `value`, which goes up with every write, the worker's included (#52's board ETag) |

**Hosts** (my call). A write naming a host that is not in `known_hosts`, as seen in the last summary read, gets 404. History on a host that has left the inventory stays readable. That table comes with S7. Until then, the worker's arrival included (corrected on 2026-12-28), the server reads the federator's `GET /cluster/api/hosts` with the login of whoever writes, keeps the list for 10 minutes, and reads it again for a name it lacks. With no list yet, writes get 503, and a host's record is still served. A host that somebody still holds can always be released.

### 6. The API

**Conventions.**
- Paths are under `<base>/api/v1/`; the `/api/v1/…` paths in #51 and #52 are relative to it. The format is JSON.
- Times are ISO 8601 in UTC, and node sets are strings (`c[001-004]`). An error answers `{ "error": "<message>" }` with 400, 403, 404, 405, 409, 413 (a body over 1 MiB), 415, 429 (too many failed logins, #348), 500 or 503. A 401 is plain text, and so is the 503 of a BBUI that is starting. A 503 with `unconfirmed: true` follows a write that may have been saved (added on 2026-12-27, with S4d's plan).
- Lists are paged with `offset` and `limit` (200 at most).
- **v1 only grows, for scripts** (my call, narrowed on 2026-12-27): new fields, new kinds of entry and new routes. This holds for the calls scripts use, the ones the README shows: `POST /notes`, `PUT /claims`, `POST /claims/release`, `POST /hosts/<host>/logbook`, `GET /journal`, `GET /hosts/<host>` and `GET /status`. An incompatible change to one of them would serve `/api/v2/` next to v1 for one release, by the two-phase rule. The other calls, `POST /journal` and the searches among them, are for BBUI's own pages and may change with the pages, which ship in the same image.
- **Scripts use it as they use the packs** (my call). The README shows `curl -u jdoe -H 'Content-Type: application/json' -d '{"hosts":"c017","text":"…"}' https://<mgmt>/webui/bbui/api/v1/notes`.
- The author always comes from the login, never from the body (#51).

**From #51 and #52, unchanged:**
- `GET /hosts/<host>`, with the board behind its ETag and the journal;
- the claim, note, logbook and journal writes, last visit, plans, cancel and end, silence links, and first-seen. Plans come with S5, silence links with #265 (maintainer, 2026-12-28). `POST /hosts/<host>/notes`, `PUT` and `DELETE /hosts/<host>/claim` are not opened: the calls that take a node set do the same, and nothing used them.

**Added** (section 15 lists what this changes in their wire):

| Call | Body | Answer | Who |
|---|---|---|---|
| `GET /me` | | `{ user, role, last_visit }`; `last_visit` is null until S4 brings its write, and absent while the database does not answer | Everyone |
| `POST /journal/search` | `{ q, chip, hosts, by, plan, since, offset, limit }` | 200, a page of the journal, as `GET /journal`: a node set of any size does not fit in an address | Operator |
| `POST /thread/search` | `{ hosts, since }` | 200, the thread. It replaces `GET /thread` | Operator |
| `POST /records/search` | `{ hosts }` | 200, the newest note or logbook entry of each node | Operator |
| `GET /me/preferences` | | `{ preferences, updated_at }`; `preferences` is null before the first save | Everyone |
| `PUT /me/preferences` | The whole document | 200; 400 when it does not validate | Everyone |
| `GET /me/follows`, `PUT /me/follows` | `{ targets: [{ kind, target }] }`, the whole list | 200 | Everyone |
| `GET /status` | | `{ version, schema, engine, worker: { leader, last_tick, gaps_7d, fault } }`; `worker` comes with the worker, in S5: null without a service account. `fault` says in one line why the account cannot be used, else null | Everyone |
| `GET /config` | | `{ deployed, overrides, effective, updated_by, updated_at }`; viewers and operators get `effective` only | Everyone |
| `PUT /config/overrides` | The overrides | 200; 400 when `validateConfig` refuses them | Admin |
| `DELETE /config/overrides` | | 204, "Back to the deployed config" | Admin |
| `GET /filters` | | Shared saved filters | Everyone |
| `POST /filters` | `{ page, name, query }` | 201 | Operator |
| `DELETE /filters/<id>` | | 204; 403 unless it is yours or you are admin | Operator |
| `GET /watch` | | The team watch list; `reason` null for a viewer | Everyone |
| `POST /watch` | `{ hosts, reason }` | 201, with a journal entry | Operator |
| `POST /watch/<id>/remove` | `{ reason }` | 200, with a journal entry | Operator |
| `GET /alerts/<fingerprint>/notes` | | The notes linked to that alert, all occurrences, newest first | Operator |
| `GET /alert-history?alertname=&hosts=&since=&until=&offset=&limit=` | | Occurrences, newest first, and the `gaps` in the window | Operator |
| `GET /alert-stats?since=&until=&by=alertname\|host\|rack\|group` | | Counts, total and mean firing time, flapping counts, the gaps | Everyone, no text |
| `GET /hosts/<host>/history?since=&until=` | | Its transitions and alert occurrences, and the gaps | Operator |
| `POST /entries/<id>/redact` | `{ reason }` | 200: the note (`n-`) or logbook entry (`l-`) with `text` null and `redacted`; the entry stays. 400 for another kind, 409 when already removed | Admin |
| `POST /plans/<id>/start` | none | 200: a waiting plan runs its late steps now; 409 unless waiting | Operator |

- `POST /notes` also accepts `alert: { fingerprint, alertname }` (section 9).
- **Cancel and End now** (#52) change their 409 rules (section 7): Cancel is accepted while `scheduled` or `waiting`, and End now while `running` and not already ending. Once its end runs, a plan stays `running` until its return has finished, and End now is refused.
- **Every body-less write** still needs `Content-Type: application/json`, as in the packs.

**The packs' summary contract** (maintainer). BBUI answers contract v1, so it can be listed in `bluebanquise_webui_packs` and appear in the federator's menu, tiles and packs page. These two routes sit at `<base>/api/`, where the federator looks, outside v1:

| Call | Answer | Who |
|---|---|---|
| `GET /api/summary` | `{"contract": 1, "pack": "bbui", "version": "<app>", "as_of": <worker's last tick, s>, "refresh": 30, "cluster": {"state": …, "text": …}, "hosts": {}}` | Viewer |
| `GET /api/hosts/<host>/summary` | 404 as JSON: BBUI judges no host | Operator |

- **`hosts` is empty.** BBUI says nothing about a host, so it does not count on the federator's map, by the rule "a pack with nothing to say about a host does not count".
- **The cluster state** is BBUI's own (my call):
  - `ok`, "Worker up to date, 3 plans scheduled", when this instance leads and has read the packs and Alertmanager;
  - `error`, with the reason ("Cannot read Alertmanager", "No worker running"), when it cannot.
- **When the worker stops,** `as_of` stops moving, and the federator turns BBUI gray after three refresh periods, by its own rule.

**The relay,** delivered with the sources spec:

- Paths: `<base>/relay/alertmanager/…`, `<base>/relay/prometheus/…` and `<base>/relay/loki/…`, toward the `BBUI_*_API` addresses.
- **An allow-list per tool:**
  - Alertmanager: `GET api/v2/alerts`, `GET api/v2/silences`, `POST api/v2/silences` and `DELETE api/v2/silence/<id>`;
  - Prometheus: `GET` on `api/v1/query`, `query_range` and `alerts`;
  - Loki: `GET` on `loki/api/v1/query_range` and `label/<name>/values`. Live tail goes through polling, so no WebSocket;
  - slurmrestd: `GET` on its jobs, with a token that the server holds.

  Anything else gets 404. Prometheus' admin API can never be reached.
- **Role checks:** a viewer reads alerts and runs Prometheus queries (the Overview), but gets no Loki and no silence writes, as the README says.
- **Silences.** BBUI sets `createdBy` to the login on every silence it creates, whatever the body says.

### 7. The worker

**One leader** (my call). The worker runs inside the server, and only while it holds the lease: the `worker` row, on both engines (corrected on 2026-12-28: PostgreSQL was to have an advisory lock on a connection of its own, which can be lost during a call to a pack with nothing to tell the call).
- A server takes the row when it is empty, or when its heartbeat is older than 60 s, and refreshes it every 10 s. A clean stop empties it, so the next server starts at once. A server that has not refreshed the row for 30 s, frozen for instance, changes nothing on the packs until it has.
- Every write of the worker checks in its own transaction that the row is still its own. A second container started on the same database by mistake serves the API, but its worker waits.

`/metrics` and `/status` say which instance leads.

**The tick** runs every 10 s. The packs, Alertmanager and Prometheus are read every 30 s (my call). In order:

1. **Read.**
   - It reads the federator's host list, the summaries and the host lists of Supervision and Slurm as `bbui` (Operation's summary with S7, for the federated state), Alertmanager's alerts (`active`, `silenced` and `inhibited` included) and Prometheus's, firing or pending (added on 2026-12-29): when Prometheus stops, its alerts leave Alertmanager as if they were over.
   - With S7, it updates `known_hosts`, records a transition when a host's production state changes (the shared `productionOf`, host spec, section 7), and records each alert's firing periods (section 8).
   - A pack whose `as_of` is older than three of its refresh periods counts as unknown for every host it names.
   - A plan waits for Slurm and Supervision, and for nothing else (corrected on 2026-12-30): its steps run at every tick, whether the last round got all its answers or not, and read the nodes themselves just before they act. A Slurm pack that says "Slurm not read" does not answer there either.
   - Each round also asks one operator route of each installed pack, so that `/status` says that the account lacks the level before a drain is due (added on 2026-12-30). What it answers changes nothing else in the round.
2. **Claims** (#52): it ends a claim whose nodes are all clear (in production, with no alert firing), with its journal entry by `bbui`.
   - A node whose data is unknown is not clear.
   - A node no pack names is not clear either: a pack that stops answering never ends a claim. Neither does a round in which one of the reads got no answer (the federator, Supervision, Slurm, Alertmanager or Prometheus): the 2 minutes start again. A pack that has answered since the start and then gives 404s is one that does not answer; only a pack that never answered counts as not installed. A Slurm pack that says "Slurm not read" does not answer either: it goes on with the states it read last (added on 2026-12-29).
   - The nodes must have been clear in every round for 2 minutes, on data at least 2 minutes later than the claim (added on 2026-12-28). For a Slurm node, that is the pack's `as_of`: a node someone takes and then drains reads as in production until the pack has read Slurm again, which it does not do during a job. For every host, it is also the time of Supervision's last probe (added on 2026-12-30): a node that failed between two passes, and was repaired, still reads `ok` from the pass before. That makes a claim last up to one `loop_interval` more, 30 minutes by default, unless someone uses Probe now. An Alertmanager that has just restarted has no alert until Prometheus sends them again, a minute later by default. The 2 minutes start again too when another server had the lease in between, when the claims could not be read in a round, and after a machine that slept (added on 2026-12-29).
3. **Silence links** (#52), with #265: it expires, through Alertmanager, a linked silence once the last of its nodes has left maintenance, with its journal entry.
4. **Plans** (#52, section 9): it runs the steps that are due. The catch-up rule follows.
5. **Purge,** once a day (section 10), with S7.

**What a plan takes out, it brings back** (maintainer). For each node, the plan records what it did itself: drained it, put it in maintenance, or nothing, because the node was already drained or in maintenance before the plan (#52 leaves those alone). Every way a plan can finish runs **the return** on the nodes it took out, and only on them:

- a node the plan drained only gets Resume;
- a node the plan put in maintenance gets Probe now, then End maintenance if its checks pass with no latched error, then Resume once that job ends. A probe that could not check does not pass by itself: the rule of the host's page (#122) says whether it holds the node.

A node whose probe fails stays in maintenance and drained, and shows in Now, as #52 decided.

A node someone changed after the plan took it out is no longer the plan's (maintainer, 2026-12-21). A node a person brought back, drained again or put in maintenance is theirs: the return leaves it, and it counts as back. A node the plan drained that Supervision's on_fail drained again, under its own name, failed: the return leaves it drained, and the plan names it in `held`, unless a person has put it in maintenance since. So is a node the plan drained that Slurm refused since, as `inval` (added on 2026-12-30): a repair may leave it with less memory than its configuration says, and Slurm writes its own reason over the plan's. Once this is corrected, the node stays drained with that reason, and it is still in `held`. A node a person put back in service before the start, while the drain still waited for its jobs or after it, is theirs from then on (added on 2026-12-30): the start puts it in no maintenance, and its entry names it, "Already back in service, left as it was". The entry of the drain does not. When what others changed since the drain leaves the start no node, its entry is `not started`. Only a read of Slurm later than the end of the drain tells such a node: until there is one, the start waits. One that was resumed and does not answer is "Already resumed".

A node that is `down` in Slurm for another reason than its silence is left alone, with its reason (maintainer, 2026-12-30): no drain, no maintenance, no resume, and the entries say "Already down, left as it was". One that is `down` as it does not answer is drained like the others.

| How it finishes | When | What runs | Final state |
|---|---|---|---|
| Its end comes | `running`, at `ends_at` | The return, however late (below) | `ended`, or `held` naming the nodes that did not come back and those a step failed on |
| End now | `running`, before its end has run | The return, at once | The same |
| Cancel | `scheduled`, before or after its drain | The return on the nodes already drained; nothing when there are none. During the drain or the start, the calls that are left are not sent, and the return waits for those under way | `cancelled` |
| Cancel | `waiting` | The same | `cancelled` |
| Its end passes before its start | `waiting` or `scheduled`, at `ends_at`, but for a Drain only plan that has drained | The same, by the worker, with the reason "Not started before its end". A step that is open closes first | `cancelled` |

- **Terminal states.** `ended`, `held` and `cancelled` are final. A cancelled plan whose return leaves nodes out has one more entry, `held`, which names them and says why (added on 2026-12-30). A held plan needs no closing: its held nodes that are still out are ordinary maintenance items in Now, and the host page's Back to production brings each one back. A node may be back and still be held: one that the plan drained, and whose start of maintenance failed, was resumed without a probe.
- **Who signs.** Every return is signed by `bbui`, naming the plan and its author, like the plan's other steps.

**Missed plan steps** (maintainer):
- **The end always runs, however late:** the return above. Its journal entry says how late it began, up to the first answer of the packs, when that is more than two ticks.
- **The drain and the start run when they are at most 15 minutes late.** The start counts from the end of the drain when that comes after its time. Beyond that, when no node took the step, the plan goes to `waiting`, with a journal entry by `bbui`: "Not started: due at 2026-12-28 04:00 UTC, BBUI was down from 2026-12-28 03:58 to 2026-12-28 05:12 UTC", or "…, Slurm did not answer". The times are in UTC: the server knows no reader's zone. The entry gives what is known (added on 2026-12-30): of the times without BBUI of a minute or more, the one that took the most of the 15 minutes, then what last kept the step from running, in the words of the pack when it refused. With neither, as after a short restart, it says only when the step was due. A pack that BBUI does not know the site to have is not named.
- **The start of a Drain only plan is never late** (added on 2026-12-30): its nodes are out since its drain, and the start changes nothing on them. It runs as soon as BBUI is back, past its end too, and the end follows, late.
- **A waiting plan** shows in Planned and in Now. An operator chooses "Start now" (`POST /plans/<id>/start`), which runs the late steps at once and keeps the planned end, or Cancel. It holds its nodes until then: no other plan can take them.
- **A plan whose drain ran but whose start of maintenance was missed** is waiting too, with its nodes drained. Cancel brings them back.

**Two plans that touch** (added on 2026-12-30). One plan may end at 10:00 and another drain the same nodes at 10:00. The second would leave the nodes that the first still holds, and the first would then bring them back.
- A plan opens neither its drain nor its start while another one that shares a node with it returns, or has its end due. That holds after an outage too, and for a plan that was waiting when its end passed.
- Meanwhile it is not late. When the other plan has given its nodes back, the same write says so on every live plan that shares one, and their 15 minutes start there.
- An end waits for nobody. A plan whose own end passes while it waits is cancelled, "Not started before its end".

**A step's result.** Slurm takes a node set and gives one job; Supervision takes one node per call. The worker writes that a step begins, calls the packs outside any transaction, records the job ids, follows the jobs, then writes the result. A stop in the middle, or an answer that is lost, is picked up from what the packs say: the pack's jobs, and the plan's signed reason on the node. A resume has no reason: its job is the one that `bbui` started on the node since the step began (added on 2026-12-30; it holds while the clocks of BBUI and of the pack agree within a minute), and a node that it failed on is not asked for again.
- **A pack that does not answer** has refused nothing (added on 2026-12-28): a timeout, a 5xx or a refused login leaves the step due, and the worker tries again at each read, for the 15 minutes above. A pack that is not installed is no such pack: it has no node, and holds no step. One that goes once the plan has drained nodes in it, or put them in maintenance, is: the plan waits for it, or it would forget them. If some nodes took the step by then, the plan goes on with them and the others have failed; if none did, it is `waiting`. The return is tried for as long as it takes.
- **A node with no answer, while Supervision answers for others** (added on 2026-12-30), does not hold the whole plan. After 15 minutes it has failed, "Supervision did not answer for the node", and the others go on. Time during which Supervision answers for nobody does not count, and a restart starts the 15 minutes again, as do 5 minutes with nothing asked. A start that is open does the same: the node counts as taken out, so the return looks at it. The probe and the End maintenance of a return have one more rule, since Supervision may answer what is read and take no call. Such a call fails its node when its first try is 15 minutes old, Supervision has answered a call of the plan's return since, for any node, and it has just had no answer once more. A node of the plan whose maintenance the return has ended, or that the plan never put in one, may be probed to tell whether Supervision takes calls. While Supervision answers none, the plan waits.
- **A Slurm pack that was there a few days ago** (added on 2026-12-30). When its address is gone and BBUI has restarted, the pack looks as one that was never installed, and a maintenance would start without its drain. So for a drain and a start, a pack that is not found but answered less than 7 days ago does not answer. The plan is `waiting` after its 15 minutes, and the reason gives the date of the last answer and what to do: put the pack back, or wait for the end of the 7 days when the site no longer has Slurm. Start now before that date makes the plan wait again. A drain or a start already under way and the claims do not follow this rule, and a site that never had Slurm sees nothing of it. While BBUI runs, a pack that has answered it is one that does not answer, however long: after Slurm is removed from a site, BBUI is restarted, as for any pack.
- **A return whose Slurm pack is gone** waits for it, or the drained nodes would be forgotten. Once the pack has not answered for 7 days, the return ends without the resume, so that no plan returns for ever: the nodes it had drained are in `held`, and its last entry gives the date of the last answer. A pack for which BBUI has no such date is waited for. A drain that is open by then closes, and the nodes whose outcome nobody knows count as drained. A return with nothing drained does not wait for Slurm: when it does not answer, a node with a probe that could not check stays in maintenance, since only Slurm could say why the node was drained.
- **A running job of Slurm's pack whose node set BBUI cannot read** may hold any node (added on 2026-12-30). A drain and a resume wait for the end of that job, as for a pack that does not answer.
- **A node that fails.** When the pack refuses the call or the job fails for a node, the worker records the failure on that node and goes no further with it. A 409 of Slurm is for the whole call: the busy nodes have failed, and the others are sent again. The other nodes go on. The plan names the node in `held` when it finishes (my call). The worker does not try again on its own. A node that the plan put in maintenance and that Supervision does not have any more has failed too: it is not resumed. A drain or a start that no node took and that failed on some has an entry `failed`, with the reasons (added on 2026-12-30).
- **What proves a node.** At the return, only the pass of the plan's own probe counts, or a later one. A probe that has not ended after 15 minutes failed. A pass that ended more than 15 minutes before the End maintenance is made again, and so is one that another server saw. Each group of nodes is read again just before its End maintenance or its Resume.
- **A node that Slurm lost, or that rebooted.** slurmctld adds " : Not responding" or " : reboot complete" after the reason of the drain. The node is still the plan's. So is one that reboots with the reason of the plan (added on 2026-12-30): Slurm then says "reboot" and hides the drain. With another reason, a node the plan had drained is left as it was, "Already rebooting": nothing says whether it is back in service.

**Gaps.** When the worker takes the lock and the last heartbeat is older than three ticks, it records a gap from that heartbeat to now. With S7, the history and stats answers include the gaps of their window, so a screen can say "BBUI was not running from 03:58 to 05:12" instead of showing a hole as calm.

### 8. Alert history, host history and stats

- **An occurrence** is one firing period of one alert: a fingerprint and its `startsAt`. A new `startsAt` on the same fingerprint starts a new occurrence.
- **Its end** is the last read that still saw it (`last_seen_at`), so it is known to within 30 s. If Alertmanager gives an `endsAt` in the past, that is used instead.
- An occurrence that is still firing has `ends_at` null.
- **Flags.** `silenced` and `inhibited` record whether the alert was ever silenced or inhibited during the occurrence.
- **Hosts.** The `host` label, or the node set of the `hosts` label where an alert carries one. An alert with neither has no host.
- **Host transitions** record the federated state and the production state. They give the time to repair: from leaving production to coming back.
- **Stats** (my call, the definitions for the screen to come):
  - **flapping:** three occurrences or more of one fingerprint within an hour;
  - **recurring nodes:** the hosts with the most occurrences in the window;
  - **time to repair:** the mean and the median of the hosts' times out of production that ended in the window.
- **The first consumer** (my call). Recording starts as early as possible, because history only exists from the day recording begins. To keep it from being code no screen uses, it lands with a small use on existing screens:
  - the alert's detail panel says "Fired 4 times in the last 30 days, last on 12 Dec";
  - the host page's Events tab gains "4 alert periods in the last 30 days".

  The full stats page comes with its own design.

### 9. Preferences, configuration, filters, watch list, following, comments

**Preferences: all in the database, appearance included** (maintainer).
- **The document** holds today's `Preferences`, the Customizer's appearance (`bbui.appearance`) and the Slurm partitions layout of the user (`bbui.slurm.partitionsLayout`). `Preferences` includes the user's own node map style (`nodeMapStyle`, null to follow the site's), which viewers can set too.
- **Validation.** The server checks it with the same validation as the UI, which moves to shared code with S6 (section 14).
- **Node map style, site and personal.** The server reads a style through `validateNodeMapStyle` (`src/components/nodeMapStyle.ts`), which fills a missing or unknown part from the preset and never throws. It refuses with 400 a style where two states of one layer look the same (`blocksSave`), the rule that turns Save off in Settings. Two states that differ only by color are accepted. `useNodeMapStyle` resolves the personal style, else the site's: it and its two providers are the readers that move from `localStorage` to the server.
- **What stays in the browser.** The memory of the alerts already notified (`bbui.notified`) is about this device's notifications, not a preference.
- **First login.** When the server has no document yet and the browser holds `bbui.preferences` or `bbui.appearance`, the UI asks once: "Use the settings saved in this browser?", with "Use them" and "Start from the defaults". Either way the server then holds a document, and the browser keys are left alone, for demo mode (my call).
- **Painting with no flash** (my call). The UI keeps a copy of the last appearance it got from the server in `localStorage` and paints with it first, then takes the server's.

**The site configuration: Settings over Ansible** (maintainer).
- **What is what.** The `BBUI_*` variables give the deployed configuration. An admin's overrides go to `config_overrides`, shared by everyone, in place of today's per-browser `bbui.config`. "Back to the deployed config" deletes them, after asking.
- **What an override holds:** today's `ConfigOverrides` (cluster name, links, Slurm layout, tile expressions, the site's node map style `nodeMapStyle`), the Operations thresholds of #52, and the history retention (section 10). An admin's node map style replaces the deployed one whole, as it does today.
- **Drift stays visible.** Rerunning Ansible with a new value changes the deployed value but not an override. Settings therefore shows, under each overridden field, "Deployed: atlas", so the admin sees the difference (my call). Today's README already warns about this, per browser.
- **Demo mode** keeps today's overrides in the browser.

**Shared saved filters.** Personal filters stay inside the preferences document, as today, and so follow the user. Shared ones live in `shared_filters`. The Saved menu of Alerts, Hosts and Logs lists both, with the shared ones marked. Sharing gets a small design of its own, and the API lands with it.

**The team watch list.** It is a list of node sets with a reason, kept by the team: flaky nodes, nodes under observation. It is not the sidebar's "Watch list", which the UI computes from the states of the hosts.
- **Proposal for its screen spec** (my call): the team's nodes join that sidebar section, marked "Watched by the team", even while they are OK.
- **Writes** leave a journal entry of kind `watch`.

**Following a node or a group: notified inside BBUI only** (maintainer).
- **What follows hold.** `follows` holds the user's node sets and groups.
- **While BBUI is open,** the UI notices a transition on a followed host from the snapshots, as it does today for new alerts, and uses the existing bell and browser notification.
- **Since the last visit,** the board gains `me.followed_changes`: the transitions on followed hosts since then, at most 50.
- **The worker** sends nothing anywhere.

**Alert comments: a note linked to the alert** (maintainer).
- **Where it is written.** A comment is a note on the alert's nodes, with `alert: { fingerprint, alertname }`. It shows on the host page, in the Operations thread and in the alert's panel.
- **"Last time".** When the same fingerprint fires again, the panel shows the comments of its earlier occurrences.
- **An alert with no host** carries the note with an empty node set and its alert name. Such a note shows only in that alert's panel and in the journal.

**Redacting a note or a logbook entry** (my call). It is for a secret pasted by mistake. Its design is `2026-12-27-store-s4e-remove-text-design.md`.
- **In the UI,** an admin uses "Remove text…" on the entry (a host's Journal, the Journal tab and the thread of Operations) and gives a reason.
- **What changes.** The line says who removed the text, when and why, in place of the text. The entry, its author and its time stay, and the redaction is itself a journal entry.
- **How far it reaches.** The text never went into an audit line (section 3). The daily backups keep it until they rotate (seven days), and the copies made before a migration until three newer ones replace them. PostgreSQL's own files keep it for a time too. The README says so.

### 10. Retention and purge

**Kept with no limit** (maintainer): notes, the logbook, the journal (actions, claims, plans, watch list), plans, shared filters, preferences and the configuration. These are the cluster's history: a few thousand rows a year.

**History: 13 months by default** (maintainer). This covers alert occurrences, host transitions and gaps. The admin sets it in Settings, Configuration: `history.retentionDays`, from 30 to 3650, default 395.
- Host transitions go with the alert history (my call): both are history, both feed the stats, and both grow with time.

**Technical data purges itself** (my call):
- first-seen keys that neither a page nor the worker has sent for a day (one whose failure is over goes at once, with the report that says so);
- expired silence links older than 7 days;
- SQLite copies from section 11 beyond the last three.

**The purge** runs once a day, at the first tick after 03:00 in the server's zone, in batches of 5000 rows so a write never waits long. On SQLite it runs `PRAGMA optimize` afterward (my call).

### 11. Migrations and upgrades

**Automatic at start** (maintainer):

1. The server listens, answering 503 to everything but `/healthz` and `/metrics`, then takes the migration lock: a `BEGIN IMMEDIATE` transaction on SQLite, a transaction with an advisory lock on PostgreSQL. Everything below happens in that transaction. A server whose port is taken stops before it.
2. If the database holds a migration this version does not know, it refuses to start: "The database is at schema 12, this BBUI knows up to 10: run a newer image, or restore bbui.db.schema-10.before-0.5.0". The copy it names is the most recent one this version can read: after a rollback, a copy at a higher schema may belong to the history that was left, without what was written since. Copies are ordered by the time of their file, so a clock set back between two upgrades can make it name an older one. With none, it names none.
3. If migrations are pending on SQLite, it first copies the database with `backup()` to `bbui.db.schema-<schema>.before-<app version>`, next to it: the schema the copy holds, then the version that is about to migrate. Two builds of one version therefore keep a copy each. The copy is made in one step from a second connection, as the one that holds the lock cannot. The last three copies are kept.
4. It applies each migration and records it, then commits them all at once. If one fails, the database stays as it was, and the version before still runs on it. It writes to the database at every start, migration or not, so that a read-only file is refused there and not at the first note.

**On PostgreSQL** the site makes its own copy with `pg_dump`. The release notes of a version that migrates say so first (my call).

**Rules for us** (my call):
- **Forward only:** going back is restoring the copy.
- **One numbered pair per migration:** `NNNN_name.sqlite.sql` and `NNNN_name.pg.sql`, as plain SQL a sysadmin can read.
- **CI checks both engines:** each one migrates from empty to the latest version, and their schemas match by introspection.

### 12. Backups and restore

- **SQLite.** The role installs a systemd timer that runs `bbui backup` daily inside the container and keeps seven copies in `/var/lib/bluebanquise-ui/backups/` (my call).
- **To restore:** stop the service, copy the backup over `bbui.db`, then start the service again. The README says so in five lines.
- **PostgreSQL** is the site's own business.

### 13. Installing on a site: the Ansible role

`bluebanquise_ui`, in this repository (maintainer). It runs on the management host after the `http_server` and `podman` roles, as the packs' roles run after `http_server`.

- **Operating systems.** It supports those the packs support: RedHat family, Debian, Ubuntu and Suse.
- **A plain systemd unit, not Quadlet** (my call). Quadlet needs podman 4.4, which Debian 12 (4.3) and Ubuntu 22.04 (3.4) do not have. The role writes a unit that runs `podman run --replace`, which works with the podman of every one of them.
- **Like the pack roles,** it has a `start_services` switch, so a pcs site can leave starting to the cluster (my call).

| Task | Detail |
|---|---|
| Image | Pulls `bluebanquise_ui_image`, a tag, never `latest` (my call) |
| Data | Creates `bluebanquise_ui_data_dir` (default `/var/lib/bluebanquise-ui`), owned by the container's user |
| Service account | Generates a password once and keeps it root-only in `/etc/bluebanquise/bluebanquise-ui/service-password`. Writes `users.d/bbui.yml` (`operator`, hashed with the image's `bbui hash-password`), owned by root and readable by the group `bluebanquise-webui`, like `users.yml`, and creates the podman secret |
| Service | `bluebanquise-ui.service`, running `podman run --replace --name bluebanquise-ui --network host --read-only --tmpfs /tmp` with the data volume, `/etc/bluebanquise/webui` read-only, `--group-add` the group `bluebanquise-webui`, the secret, `BBUI_MODE=live` and the role's `BBUI_*` |
| Apache | Drops `bluebanquise-webui-bbui.conf`: `/webui/bbui/` to `127.0.0.1:8099/webui/bbui/`, as the packs' files do. Checks the configuration, then reloads Apache |
| Start | Starts and enables the service, then waits for `/readyz` |

- **The packs menu.** BBUI answers the summary contract (section 6), so a site adds `{ name: bbui, label: BBUI }` to `bluebanquise_webui_packs`. BBUI then shows in the federator's menu, tiles and packs page. The variable is the site's inventory, so the README tells the site to add it, and the role does not edit the inventory (my call).
- **SELinux.** The users files are the packs' files. The mount must not relabel them privately (no `:Z`), or the packs could lose them. The builder checks the read on an enforcing EL9 host.
- **Variables:** `bluebanquise_ui_image`, `bluebanquise_ui_port` (8099), `bluebanquise_ui_data_dir`, `bluebanquise_ui_database_url` (in a vault; SQLite by default), and `bluebanquise_ui_env` for the `BBUI_*` defaults.
- **Upgrading.** Change `bluebanquise_ui_image` and run the role again. The service restarts, the copy is made, the migrations run.
- **Distribution.** The role installs with one `ansible-galaxy` command from a release tag. Whether it ships as a collection or as a role is left to the builder. It is offered to BlueBanquise later (maintainer).

**High availability with pcs** (maintainer: follow the management node):
- On a site whose management services fail over with pcs, `bluebanquise-ui` joins the same group as the packs: the systemd unit as a resource, ordered after the filesystem, with `start_services: false`.
- With SQLite, the data directory sits on the DRBD filesystem the group mounts. With PostgreSQL, it points at the site's server.
- The README gives the `pcs resource` commands. The role creates no cluster resources, because they are the site's (my call).
- After a failover, the worker's lock and its gap record (section 7) cover the time the service was down.

### 14. Code shared with the simulator

Phase 2 changes the transport, not the rules.

**`src/store/`** (my call): plain TypeScript with no DOM and no Node API, imported by the simulator and by the server. It holds:
- the checks of the writes: texts with `validateReason` (a note with `validateNote`, which takes several lines since #347), node sets, plan windows, overlaps, the release of a claim that is not yours;
- the claim rules: take, take over, release, end;
- the plan state machine: which step is due, what a step acts on and what the return brings back, and, with S5, what the catch-up rule decides. The simulator runs each step on a world timer, at its time, so nothing calls the catch-up rule before S5's worker, the first to run a step late (corrected while planning S2);
- the board's construction from entries, claims, plans, the last visits and the first-seen times;
- the role filter of #52.

The checks of texts, node sets and plan windows stay in `src/data/validate.ts`, which the UI, the simulated packs and the lab's site already share: the store's checks call it. The preferences and configuration validation (`src/app/preferences.ts`, `src/config.ts`, `src/components/nodeMapStyle.ts`) checks what the browser reads from `localStorage` and `config.json`, and nothing else calls it before S6: it moves to shared code with S6, its first server caller (corrected while planning S2).

It takes `now` as an argument and never reads a clock, by the simulator's rule.

**The simulator** (`src/sim/bbui.ts`, `src/sim/planner.ts` from 9.x and 10.x, and `src/sim/serialize/bbui.ts`, which builds the board) keeps its world state and calls these rules. **The server** (`server/`) keeps its tables and calls the same rules.

**One contract suite,** `src/store/contract.ts`, describes the store's behavior through its operations (writes, reads, errors, role filter). It runs three ways:
- against the simulated store;
- against the server over HTTP with SQLite;
- in CI, against PostgreSQL.

The suites of the plans and of the silence links are apart: a server has the first from S5 on, the second with #265.

A rule changed in one place fails the other until both agree.

**Layout:**
- `server/` with its own `tsconfig.json` (Node types), bundled by esbuild into `dist-server/`, with lint and typecheck as today. Vitest runs its tests in the Node environment.
- The UI's store transport (`src/data/storeHttp.ts`, my call) implements the store's operations over `fetch`. It reuses `normalize/bbui.ts` as it is.

### 15. What this spec changes in the host and Operations specs

All additive:

1. `BbuiPlan.state` gains `waiting`, and the writes gain `POST /plans/<id>/start`. `waiting` reads "Not started" on the screens, whose mockup comes before their code (maintainer, 2026-12-28). Cancel is accepted while `waiting` as well as `scheduled`. Every way a plan finishes brings back the nodes it took out, a cancelled plan included (section 7). This replaces #52's "A cancelled plan's timers do nothing when they fire" for a plan that already drained.
2. `BbuiNote` gains `alert: { fingerprint, alertname } | null`. `BbuiNote` and `BbuiLogbookEntry` gain `redacted: { by, at, reason } | null`, and their `text` is null when redacted (sections 6 and 9).
3. Journal kinds gain `watch` and `removal` (section 9).
4. The board's `me` gains `role`, `follows` and `followed_changes` (sections 3 and 9).
5. The `/api/v1/…` paths of #51 and #52 sit under the base path, at `/webui/bbui/api/v1/…` on a site.
6. The "Demo" badges show in demo mode only.

The simulator implements each addition when its screen lands, so the contract suite keeps both sides equal.

## Tests

- **Shared rules** (`src/store/`):
  - unit tests of each check and of the claim rules;
  - the catch-up rule, with S5: 14 and 16 minutes late, the end at any lateness, a waiting plan whose end passes;
  - the return of every row of section 7's table, the rows of `waiting` with S5: a node already drained before the plan left alone, a node that fails its probe left in maintenance, a node whose step failed named in `held`;
  - the board and the role filter.
- **The contract suite,** on the simulated store, on the server with SQLite in `make check`, and on PostgreSQL in a CI job with a PostgreSQL service container (my call).
- **Logins:**
  - Hashes made once with Werkzeug, scrypt and pbkdf2, are committed as fixtures with their passwords.
  - Users files follow `webui_auth.py`: order, duplicates, a missing field, an unknown role, an unreadable file, re-reading after a change.
  - The answers: 401 with the realm, 403 by role, 415 for a write that is not JSON.
  - The cache empties when a file changes. An audit line is printed for each write, with its escaping.
- **Migrations:**
  - from empty to the latest on both engines, with the same schema;
  - the SQLite copy before a migration, and only three kept;
  - a refused start on a newer schema;
  - two servers starting at once migrate once.
- **The worker,** with an injected clock and HTTP stand-ins for the packs and Alertmanager that serve the wire fixtures of `src/data/fixtures/`:
  - claim end, plan steps with their journal entries, and silence expiry with #265;
  - stale data holding a claim, and a pack that does not answer holding the end of a plan;
  - a stop between a call and its answer, for each step;
  - a refused step putting the plan in `held`;
  - gaps;
  - the lease: two workers on one database, one of them acts, and the one that lost the lease writes nothing;
  - the purge, with S7.
- **History:** occurrences (a new `startsAt`, an end from `endsAt` or from the last read), transitions, and the stats definitions.
- **The image:**
  - `make test-e2e-image` passes unchanged in demo mode, which proves the nginx swap. A check compares the headers, cache rules and SPA fallback with today's.
  - A template mounted at `/etc/nginx/templates/config.json.template` renders as it does today.
  - **In live mode, on both engines:** 401 without login. Then a note is written, the container restarted, and the note is still there (`docker/db-image.sh`; the lab's test database is in memory).
  - A run with a schema from the future refuses to start.
  - The federator's summary contract is checked against the fixture of its README.
- **The role:**
  - `ansible-lint` and a check-mode run in CI;
  - a full install on an EL9 VM and on a Debian 12 VM is a release checklist item;
  - a molecule scenario only if it runs on GitHub's runners in reasonable time (left to the builder).

## Files

| File | Content |
|---|---|
| `src/store/*.ts` | The shared rules, the board, the role filter, `contract.ts`; the preferences and configuration validation from S6 |
| `src/data/storeHttp.ts` | The store over HTTP for the UI |
| `server/main.ts` | Commands, modes, start |
| `server/http/` | Static files, headers, `config.json` and its templates, routes, errors, `/healthz`, `/readyz`, `/metrics`, the summary contract |
| `server/auth/` | Users files, hashes, cache, `identify`, roles, audit lines |
| `server/db/` | Engines, the repository, the lock, `migrations/NNNN_*.{sqlite,pg}.sql` |
| `server/worker/` | Tick, reads, claims, silence links, plans, history, purge, gaps |
| `server/relay/` | With the sources spec |
| `ansible/roles/bluebanquise_ui/` | The role, its templates (systemd unit, Apache), its README |
| `Dockerfile` | A Node runtime stage, no nginx |
| `docker/nginx.conf`, `docker/bbui.conf`, `docker/security-headers.conf` | Removed. Their rules move to `server/http/`. `docker/config.json.template` stays: it is the built-in template |
| `Makefile`, `docker-compose.yml` | `make test-pg`. The live-mode targets come with the lab |

## The README

- **Quick start:** unchanged. A note that `BBUI_MODE=live` exists, with a link to the new section.
- **A section "Running BBUI on a cluster":**
  - the role and its variables;
  - adding BBUI to `bluebanquise_webui_packs`;
  - the database choice;
  - backups and restore;
  - upgrades, with the copy;
  - high availability with pcs;
  - `/metrics` and `/readyz`;
  - the API for scripts, with `curl`.
- **Roles:** the table gains the rights of section 3.
- **Configuration:** the new variables. In live mode, the admin's overrides are shared and kept by the store, and Settings shows the deployed value of an overridden field.
- **Known limitations:**
  - Basic has no sign-out;
  - the site directory waits on the packs;
  - plan steps missed by more than 15 minutes wait for a person.
- **Phase 2:** points to this spec.

## Delivery

The order of phase 2 (maintainer):

1. **S1 and S2 of this spec.** They need nothing from the rest of phase 2, and they are the only part to plan now.
2. **The lab,** with its own spec (see "Out of scope").
3. **The sources,** with their own spec, built and tested against the lab. Live mode in the UI comes from them.
4. **S3 to S8 of this spec,** built and tested against the lab. S3 can start after the first pull request of the sources, which brings the live mode and the logins.

Each pull request leaves a working app and adds no code without a user.

| PR | Title | Content | Needs |
|---|---|---|---|
| S1 | `feat(server): serve the UI from a Node server` | `server/http/` for static files, headers, `config.json` with today's template paths, health and metrics; the base path; the Node runtime image without nginx; demo mode only | Nothing |
| S2 | `refactor(store): share the store rules between the simulator and the server` | `src/store/`, the contract suite on the simulated store; no behavior change. The catch-up rule comes with S5, the preferences and configuration validation with S6 | 10.5 (all of the store's simulated rules exist) |
| S3 | `feat(server): the database in live mode` | The database in live mode: both engines, migrations with the copy, `last_visit` in `/me`, `/status`, `hash-password`, `backup`. The live mode, the logins, `/me` and the user menu come with the sources' first pull request | S1, the lab, the sources' first pull request |
| S4 | Five pull requests, in `docs/superpowers/plans/2026-12-23-store-s4-api.md` | The name of the copies; the endpoints of #51 and #52 but plans and silence links, `storeHttp.ts`, the contract suite on SQLite and PostgreSQL; the store's writes as promises in the UI; the store on a live site; redaction with "Remove text…" | S2, S3; the pages of the packs (#262) for the last two |
| S5 | Four pull requests, in `docs/superpowers/plans/2026-12-28-store-s5-worker.md` | The service account, the lease, the tick, the reads, claim ends and gaps; the calls for plans, their steps, the return of what a plan took out, the catch-up rule, `waiting` and Start now; the plans' screens on a live site, after a mockup; the first-seen times kept by the worker. Not the silence links, which come with #265. It does not wait for #264 (maintainer, 2026-12-28) | S4 |
| S6 | `feat(store): preferences and site configuration in the store` | The preferences and configuration validation in shared code; preferences with the one-time import, appearance painting, overrides with the deployed values, retention setting | S3 |
| S7 | `feat(history): record alert and host history` | Occurrences, transitions, purge, the reads; the alert panel's and Events tab's counts | S5 |
| S8 | `feat(ansible): install BBUI with the bluebanquise_ui role` | The summary contract; the role, the systemd unit, Apache, service account, backup timer; README section | S5 |
| later | With their own designs | The team watch list, following, sharing filters, alert comments in the alert panel, the stats page, and the relay with the sources | S4 to S7 |

S6 and S7 can be built alongside each other, and S8 alongside S6 and S7.

## Left to the builder

- The HTTP layer, among maintained libraries with no native build step, or Node's own `http`.
- How the SQL repository is written, within the shared subset and one module per engine.
- The exact column types and indexes, within section 5.
- The role's packaging, collection or role, within one `ansible-galaxy` command.
- Molecule for the role, if it runs in reasonable time on GitHub's runners.
- The copy of the messages not fixed above, in the UI's tone.

## My calls

1. Demo mode is the default, and live mode is set by `BBUI_MODE=live`. The demo's `docker run` does not change.
2. One Node process serves the UI, the API and the worker, and nginx leaves the image.
3. BBUI listens on port 8099 of the host, with the host's network.
4. Pages are protected as well as the API in live mode. Logging out is "close the browser".
5. A checked login is kept in memory until it has not been used for 5 minutes, and the cache empties when a users file changes.
6. BBUI prints audit lines in the packs' format, with `pack="bbui"`.
7. The worker's account is `bbui` at the `operator` level, never used for power, with its password in a podman secret.
8. No MariaDB, no server-sent events, no WebSocket.
9. Alert history comes from reading Alertmanager every 30 s, not from a webhook or from `ALERTS`.
10. One table of entries holds notes, logbook entries and every journal kind.
11. Times are stored as UTC milliseconds, and ids keep the simulator's `<prefix>-<number>`.
12. A write on a host the packs do not name gets 404. Until the federator's list has been read once, writes get 503.
13. API v1 only grows, for the calls the README shows to scripts (narrowed on 2026-12-27, section 6). An incompatible change to them would get v2, side by side for one release.
14. The relay allow-lists its paths and sets a silence's `createdBy` from the login.
15. The tick runs every 10 s and reads every 30 s.
16. A failed or refused plan step stops at that node, the others go on, and the node is named in `held`. There is no automatic retry. A waiting plan whose end passes is cancelled, and its return runs.
17. A downtime is recorded as a gap and shown, never guessed.
18. Host transitions follow the alert history's retention. Technical data purges itself.
19. The purge runs once a day after 03:00, in batches.
20. Migrations are plain SQL, one file per engine, forward only, checked for parity in CI.
21. A daily backup timer keeps seven copies.
22. The role pins an image tag, leaves `bluebanquise_webui_packs` and the pcs resources to the site, and must not relabel the users files.
23. Preferences are imported from the browser once, with the user's agreement. The appearance is cached locally to paint without a flash. The notified-alerts memory stays per browser.
24. Settings shows the deployed value under an overridden field.
25. Personal filters stay in the preferences document; shared ones get a table.
26. The team watch list is apart from the computed sidebar "Watch list". I propose that its nodes join that section.
27. An admin can redact the text of a note or a logbook entry, and the entry stays. It lands in S4 with "Remove text…".
28. History lands with two small consumers, so it starts recording early without code no screen uses.
29. The store rules move to `src/store/`, with one contract suite run on the simulator, SQLite and PostgreSQL.
30. One BBUI per cluster.
31. The role writes a plain systemd unit running `podman run`, not Quadlet, so it works on every OS the packs support. It has a `start_services` switch.
32. BBUI's audit lines carry an entry's id and length, never its free text.
33. The server keeps reading a `config.json` template mounted where nginx read it, for two releases.
34. BBUI's summary state is its worker's: `ok` while it leads and reads, `error` with the reason otherwise.

## The maintainer's answers (2026-12-15)

1. Backend in TypeScript on Node.
2. High availability follows the management node.
3. Logins: the packs' users files now, the site directory later, read in one place.
4. Placement: like the federator, under `/webui/bbui/`.
5. Retention: keep everything; alert history 13 months, adjustable in Settings.
6. Migrations: automatic at start, with a copy first.
7. Installation: an Ansible role with podman.
8. Missed plan steps: the end always catches up; the drain and the start within 15 minutes, else the plan waits for a person.
9. Site configuration: Settings over Ansible.
10. Following: notified inside BBUI only.
11. Alert comments: a note linked to the alert.
12. Preferences: all in the database, appearance included.

After the builder check:

13. What a plan takes out, it brings back: cancelling a plan, or a waiting plan's end passing, runs the return on the nodes the plan drained or put in maintenance itself (section 7).
14. BBUI answers the packs' summary contract v1, so it can be listed in `bluebanquise_webui_packs` (sections 6 and 13).
15. The order of phase 2: S1 and S2 now, then the lab (a simulated BlueBanquise site with a real Prometheus, Alertmanager and Loki), then the sources, then S3 to S8 (section "Delivery").
