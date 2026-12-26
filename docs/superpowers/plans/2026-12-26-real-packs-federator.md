# The real packs beside the lab, PR 4: the federator

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `make lab-packs` also compares the real federator with the lab, and checks the rule that colors a host, which BBUI copies from the federator's page.

**Architecture:** The packs' image gains the role `bluebanquise_federator` and its daemon. The federator only reads: its cases set no fault and wait for nothing. One more check takes the rule out of the page that the daemon serves, runs it, and compares it with BBUI's.

**Tech Stack:** As in PR 3, plus `node:vm` for the rule.

**Spec:** `docs/superpowers/specs/2026-12-23-real-packs-design.md`, "the spec" below. PR 2's plan, `2026-12-24-real-packs-operation.md`, explains the comparison this one extends. Issue #272.

## One pull request

`feat(lab): compare the lab with the real federator`, branch `feat/lab-real-federator`. It waits on #262's 3b, which edits `lab/site/http/federator.ts` with its test, and `README.md`. The simulator does not change.

## Decisions

The first three are for the maintainer to confirm.

1. **`make lab-packs` checks the rule of the general state.** `fedState` and `isStale` (`src/data/rules.ts`) copy two functions of the federator's page. Today the copy is exact. Nothing would say so if upstream changed it, and every host of the map takes its color from there. The other way is a line in the README: read the page again when the pinned commit moves.
2. **A host that no pack knows gets an issue of its own.** The list holds the whole inventory, and BlueBanquise's data model puts switches in it, in groups such as `fn_eth_switch`. No pack says anything of them. The federator's map draws them gray, and so does BBUI, which also counts them under Unknown: on such a site that count never comes back to zero. The issue asks for a count apart. Nothing changes here.
3. **This pull request closes #272.** What is left has a place of its own: see "What is left after this".
4. **The order of the groups stays BBUI's.** The federator sorts the names character by character. BBUI puts the groups of more than 32 hosts first, and reads a number in a name as a number (#312). For the groups of the lab, the names come in the same order within each size. No check: the gap is on purpose.
5. **The lab gains the two things it lacks,** both small: the `AUDIT` line of a write that the federator refuses, which the comparison needs to mark its cases, and the redirect from `/webui/` to `/webui/cluster/`.

## What the trial settled

Run on 2026-12-26 with the real role at the pinned commit, thrown away since. Its files are in the maintainer's `.superpowers/sdd/2026-12-26-real-packs-federator-trial/`.

| Question | Answer |
|---|---|
| Does the role install without systemd? | Yes, with `--skip-tags service`. It needs Apache, which the image has |
| Its user and port | `bluebanquise-federator`, 8090 on 127.0.0.1 |
| Does its host list depend on more than our inventory? | No. See below |
| Does it need Supervision's inventory to change? | No. The interfaces carry `skip: true`, which Supervision's drift check leaves out and the federator does not. Supervision keeps its 292 differences and 66 exceptions |
| Does the lab answer as it does? | Yes, for all that BBUI reads: the list, the record of a host, the levels, the refusals |
| Does proposal 7 (`groups` in the list) work as written? | Yes, on the real daemon, with that one line changed |

**Memory of the packs' container,** whose limit is 640 MiB: 235 MiB at most during a run, 318 MiB after 200 logins to the federator, 8 at a time, and 548 MiB with three packs under such a burst. With the four at once it reaches the limit, and nothing is killed. No run does that. Task 4 raises the limit all the same.

**The host list:**

- Every host of the inventory, `mg1` included, sorted by name. `--limit` changes nothing.
- `group` is the first `fn_` group by name, or `none`. A host in no group at all has `groups: ["ungrouped"]`.
- An interface with no name is left out. One with no address has `ip4: ""`, and so has `network`. #262's 3b already reads an empty address.
- The daemon reads it once, when it starts, and never asks a pack. A host added to the inventory appears when the role runs again. Each pack renders a list of its own, so they can differ in between.

**The rule of the general state.** I ran the page's own functions against BBUI's, then in a full run as Task 3 says, where a changed line makes the report fail. They give the same answer for the 85 lists of up to three states, and the same limit, past three refresh periods. Read, not run: a pack that does not answer is left out of the map, and a host that only a pack knows is not drawn. BBUI does the same, but for Supervision: without it, BBUI turns its hosts gray, by an earlier decision.

**The differences found,** 44 of them, none in what BBUI reads:

| Subject | Real federator | Lab | What to do |
|---|---|---|---|
| `AUDIT` line of a refused write | `pack="cluster"` | A line of the site's log | Fix, decision 5 |
| `/webui` and `/webui/` | 302 to `/webui/cluster/` | 404 | Fix, decision 5 |
| The pages (`/`, `/packs`, `/hosts/<host>`) and the style sheet | Served | A page of the lab's own at the root, 404 for the others | Exception, as for the others |
| 404 and 405, `HEAD` and `OPTIONS` | Flask's | JSON, 405 | Exception, as for the others |

With `LAB_PROPOSED=0` the lab leaves `groups` out of the list, so proposal 7 needs no exception.

## Global Constraints

- Those of PR 2's plan.
- Nothing changes in `src/`.
- In the code the pack is `cluster`, as in its address and its `AUDIT` lines. In the texts it is the federator.
- No text of the federator's page enters the repository. The recorded run holds the first 200 characters of a page, as for the other packs, and what the rule answered.

## Review Focus

1. **Upstream renames `hostState`, or writes it otherwise.** The run fails and names what it did not find. It does not pass in silence. Test: Task 3.
2. **Upstream stops sorting the list, or gives `none` for the group.** Both sides would still be a string: `group` and `sorted` are compared by value. Test: Task 2.
3. **Someone drops `skip: true` from the interfaces.** Every drift check of Supervision fails. The inventory says why it is there, and the counts of Supervision stay 292 and 66. Test: Task 1, step 5.
4. **A login that holds a quote or a new line, in a refused write.** The lab still prints one `AUDIT` line. Test: Task 1.
5. **A request before the daemon listens.** Apache would answer 503 for a while: `start.sh` starts it after the four ports. Test: Task 1, step 5.

---

### Task 1: The real federator, and what the lab lacks

**Files:**
- Modify: `lab/packs/image/{playbook.yml,inventory.yml,start.sh}`, `lab/packs/compose.yml`, `lab/packs/packs.sh`
- Modify: `lab/site/http/pack.ts`, `lab/site/http/testing.ts`, `lab/site/site.ts`, `lab/site/main.ts`, `lab/config/apache/packs.conf`
- Test: `tests/make/lab-packs.sh`, `lab/site/http/federator.test.ts`, `lab/site/site.test.ts`, `lab/tests/federator.test.ts`

**Interfaces — produces:**

```ts
// lab/site/http/pack.ts, PackDeps; also SiteDeps of lab/site/site.ts
/** Prints a line of the packs' journal as it is, on stdout. */
print(line: string): void;
```

- **`recordRefusal`** prints `auditLine({ user, pack: 'cluster', action, hosts: '', result: 'refused', job, message })` (`server/auth/audit.ts`) for the federator, in place of its line in the log. Nothing goes to Loki: BBUI's query for the audit lines reads the units `bluebanquise-*-api`, and the federator's is `bluebanquise-federator`. `main.ts` gives the same function to the journal's printer.
- **`packs.conf`** gains the first line of the federator's own template: `RedirectMatch "^/webui/?$" "/webui/cluster/"`.
- **Playbook.** `bluebanquise.management.bluebanquise_federator`, before Supervision.
- **Inventory.** `bluebanquise_webui_packs`, with `cluster`, `supervision`, `operation` and `slurm` and their labels, in this order. The three hosts that a case asks for take the groups and the addresses that the lab gives the hosts of the same name, so that both can be compared by value:

  | Host | Groups added | `network_interfaces`, each with `skip: true` |
  |---|---|---|
  | `mg1` | `hw_dell_r660`, `os_rocky9`, `rack_r00` | `eno1` 10.10.0.1 `net-admin` |
  | `c001` | `os_rocky9`, `rack_r01` | `eno1` 10.10.4.1 `net-admin`, `ib0` 10.20.4.1 `net-ib` |
  | `g001` | `os_rocky9`, `rack_g01` | `eno1` 10.10.8.1 `net-admin`, `ib0` 10.20.8.1 `net-ib` |

- **`start.sh`** runs `/usr/sbin/bluebanquise-federator` as `bluebanquise-federator`, with the other APIs. Apache waits for port 8090 too.
- **`compose.yml`.** The health check also wants a 401 from `/webui/cluster/api/hosts`: the federator has no `api/summary`.
- **`packs.sh up`** prints `Federator: http://127.0.0.1:18180/webui/cluster/` first.

- [ ] **Step 1: Write the failing tests.**
  - `federator.test.ts` of the site: the 415 of a form prints `AUDIT user="jdoe" pack="cluster" action="POST /api/hosts" hosts="" result="refused" job="" message="POST, PUT, PATCH and DELETE requests must be sent as JSON (Content-Type: application/json)"`, and logs nothing. With `X-BlueBanquise-Job: a"b` it is one line, with `job="a\"b"`. The journal stays as it was.
  - `lab/tests/federator.test.ts`: `/webui` and `/webui/` give 302 to `/webui/cluster/`, and `/webui/bbui/` still answers BBUI.
  - `tests/make/lab-packs.sh`: `up` prints the federator's address.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run lab/site/http/federator.test.ts` and `tests/make/lab-packs.sh`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Run** `make lab-packs-up`. As `akim`, `/webui/cluster/api/hosts` lists `c001`, `c002`, `g001` and `mg1`, and `api/hosts/c001` is a 403. As `jdoe`, it gives four groups and two interfaces. Then `make lab-packs-down`, and `make lab-packs`: the three reports pass with the counts of `main`.
- [ ] **Step 6: Commit** `feat(lab): run the real federator`.

### Task 2: The federator's cases

**Files:**
- Create: `lab/packs/cases/federator.ts`, `lab/packs/cases/federator.test.ts`
- Modify: `lab/packs/{seen,registry,exceptions,compare}.ts`, `lab/packs/compare.test.ts`

**Interfaces — produces:**

```ts
// seen.ts
export type Pack = 'cluster' | 'supervision' | 'operation' | 'slurm';
// exceptions.ts
export const FEDERATOR: Exception[];
// cases/federator.ts
/** Keeps the case's host of the list, and says whether the names came sorted: `sorted`. */
export const onlyOwnHost: (body: unknown, host: string) => unknown;
export const SITUATIONS: Situation<Client>[];
```

- **`compare.ts`** compares `group`, `groups`, `interface`, `ip4`, `network` and `sorted` by value. This touches two exceptions of other packs, on `body.group` of `*/host`. Operation's becomes `"fn_compute"`. Slurm's becomes `"fn_compute"` for `*/host` and `"fn_gpu"` for `draining/host`: 107 exceptions in place of 106.
- **The registry** asks the federator first: 3 s. The run stays at about four minutes.
- **No `prepare` on the real side,** and `reset` on the lab's.

| Situation | Host, both sides | Cases |
|---|---|---|
| `compute` | c001 | `hosts` as `akim`, `listed`; `host` |
| `gpu` | g001 | The same |
| `management` | mg1 | The same: no InfiniBand |
| `protocol` | c001 | The list as `jdoe`, as `alice` and with `?x=1`; the host as `alice`; the list with no login and with a wrong password; the host with no login; as `akim`, the host and an unknown one (403 for both). Unknown hosts: `nope`, `C001`, `n%C3%A9`, `c001-bmc`, `c001%2Fx`. `c%3001` (200). `host-slash`, `hosts-slash`, `host-summary`, `summary`, an unknown path with a login, without one and in a `POST` (404, 401, 404). A form on `api/hosts` as `jdoe` and as `akim` (415). `POST`, `PUT` and `DELETE` in JSON, the last as `akim` too (405). `HEAD` and `OPTIONS`. The root as `jdoe` and as `akim`, `/packs`, `/hosts/<host>`, the same as `akim` (403), the style sheet. `no-slash`; `webui` and `webui-no-slash`, whose paths are `/..` and `/../../webui` |

- **Exceptions:** those of the last two rows of the table of differences, under the reasons that the packs share (`NOT_SERVED`, `PAGES`, `LAB_ROOT`, `FLASK_PAGE`, `FLASK_METHODS`). The trial needed 16 for its 44 differences.

- [ ] **Step 1: Write the failing tests.** In `federator.test.ts`: the names are unique, and each write expects its `audit` part, as in `slurm.test.ts`; `onlyOwnHost` on `[{host:'b'},{host:'a'}]` for `a` gives `{ hosts: [{ host: 'a' }], sorted: false }`, and `sorted: true` once in order. In `compare.test.ts`: `fn_compute` against `none` in `group` is a difference, and so is a missing name in `groups`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run lab/packs`. Expected: FAIL.
- [ ] **Step 3: Implement,** then run `make lab-packs`. A difference in no row of the table above goes in the pull request's text.
- [ ] **Step 4: Record the run** in `lab/packs/recorded/`, `cluster.{real,lab}.json` with the others, as the README says. Run step 2's command again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(lab): compare the real federator with the lab`.

### Task 3: The rule of the general state

**Files:**
- Create: `lab/packs/rule.ts`, `lab/packs/rule.test.ts`
- Modify: `lab/packs/registry.ts`, `lab/packs/recorded.test.ts`; record `lab/packs/recorded/cluster.*.json` again

**Interfaces — produces:**

```ts
export interface Rule {
  /** The state of a host, from those that the packs give it. */
  hostState(states: string[]): string;
  /** In seconds. */
  isStale(age: number, refresh: number): boolean;
}
/** The rule of the federator's page and of its script. Throws with the name of what it does not find. */
export function ruleOf(page: string, script: string): Rule;
/** The rule as BBUI has it: src/data/rules.ts, which the runner does not have. */
export const BBUI_RULE: Rule;
/** What a rule answers: a line for each of the 16 sets of states, and one for 0, 90 and 91 s at a refresh of 30 s. */
export function answersOf(rule: Rule): string[];
```

- **`ruleOf`** takes `const HOST_STATES`, `function hostState` and `function isStale` out of the text, each from the start of its line to its end, and runs them in a `node:vm` context whose `Date.now` is fixed, with a limit of 1 s. The page is `/`, the script `/static/bluebanquise-webui.js`. `node:vm` does not confine hostile code. The runner's container does: it publishes nothing and mounts `lab/packs/` read-only, the results and the faults.
- **The registry** records it as the case `compute/rule`, with the body `{ state: answersOf(…) }`, which `compare.ts` takes by value. The real side gives the page's rule, the lab's side `BBUI_RULE`. The pack's `expected` names the case, or a run that skips it on both sides would pass.
- **`BBUI_RULE`** is a second copy, since `lab/packs/` runs in Node without `src/`. `rule.test.ts` holds it to the first.

- [ ] **Step 1: Write the failing tests** in `rule.test.ts`:
  - `answersOf(BBUI_RULE)` equals the same lines made with `fedState` and `isStale` of `src/data/rules.ts`, whose times are in milliseconds.
  - `ruleOf` on a small page and script of the test's own, with the order `ok`, `error`, gives that order: the rule comes from the text.
  - `ruleOf` on a page without `hostState` throws `the federator's page has no hostState any more`.
  - In `recorded.test.ts`: with one line of the real side's rule changed, the report fails. It fails too with `compute/rule` taken out of both sides.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run lab/packs/rule.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `make lab-packs` twice. Expected: PASS, with the same counts. Record the run, then run `./devctl run pnpm vitest run lab/packs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(lab): check the rule of the general state against the federator's page`.

### Task 4: Memory, docs, checks

**Files:** `lab/packs/compose.yml`, `README.md`, `CLAUDE.md`

- [ ] **Step 1: Measure** the memory over two runs, then under bursts of logins, as `compose.yml` tells, the four packs at once included. Set the packs' limit to 768m: the password checks of four packs hold 512 MiB at most, and the daemons use about 160 MiB at rest. The limits then add up to 1.88 GiB.
- [ ] **Step 2: Docs.** README, "The real packs": the federator is compared, so "The federator is not compared yet" goes; the case file; `cluster` among the recorded files; the rule check, and what to do when it fails (`src/data/rules.ts`, then `BBUI_RULE`); the memory. "The packs' addresses are APIs" gains the redirect of `/webui/`. CLAUDE.md: `lab/packs/` compares the four packs, and nothing is left.
- [ ] **Step 3: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-test` and `make lab-packs`. Expected: PASS.
- [ ] **Step 4: Commit** `docs(lab): say that the federator is compared`.

## What is left after this

| Subject | Where |
|---|---|
| The texts of the jobs the demo starts with (`src/sim/baseline.ts`), the difference that no request of the comparison meets | A small pull request of its own, with #310 |
| `on_fail` requeues the jobs in the demo | #310 |
| A node just resumed, and a drained node that stops answering | #311, #315 |
| Hosts that no pack knows, such as switches | An issue to open, decision 2 |
| A larger lab on the real packs, BBUI on top | The maintainer's decision, which the spec puts after this pull request. My advice: not now. Four packs have been compared, and what they showed is fixed or written down. An issue of its own if a real site shows more |

None of them is needed to check the imitation, which is what #272 asks for.

## Not compared, or not known

- **The rest of the page's script.** What it does with a pack that does not answer, or with a host that the inventory does not have, is read, not run.
- **A site whose lists differ.** Every pack of the trial was installed from the same inventory, at the same time.
- **Another pack in `bluebanquise_webui_packs`.** The federator's map would use it. BBUI knows three.
- **The order of the groups,** decision 4.
