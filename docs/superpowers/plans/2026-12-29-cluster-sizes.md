# From 20 hosts to 20,000: the plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every view follows the size of the cluster, one pull request at a time, starting with a whole rack in a row of its own.

**Architecture:** The rows of Now are the items of `itemsOf`. A group of nodes whose racks name it becomes two items there, so that every screen that reads the items follows. A long node set is said by one shared component, which reads the racks of the snapshot.

**Tech Stack:** React 19, TypeScript, Tailwind, `@sckyzo/cosmos-react`, Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-29-cluster-sizes-design.md`. Issue #438. Where this plan and `main` differ, `main` is right: it was written on `e9d3b05e`, with S1a in review.

## The pull requests

| | Title | Waits on | Its tasks |
|---|---|---|---|
| S1a | The racks and islands of the inventory | Nothing | Under way, with no plan here |
| S2 | `feat(operations): give a whole rack its own row` | S1a | Below |
| O1 | `feat(overview): name what needs someone first` | S2 | `2026-12-27-overview.md` |
| S1b, S1c, S3 to S8 | Section 12 of the spec | Section 12 of the spec | To be written here, in a pull request that follows this one |

Each one writes "Refs #438" and leaves the issue open. The last one ends it.

## Global Constraints

- `make check` before every commit; `make test-e2e` and `make test-e2e-image` before each pull request, and `make lab-test` when it changes `lab/`, `server/`, `src/sim/`, `src/live/` or `src/app/`. Bare, never inside another `flock`.
- At 488 hosts only what section 9 of the spec lists may change. `make test-screens` proves it.
- "Whole" is one rule: more than `operations.stormRackPercent` of all the hosts the inventory has in the rack, whatever their type. A rack of one host is never whole.
- A viewer reads no text that someone typed.
- No fixed sleep in a browser test. Pictures use `reducedMotion: 'reduce'`.
- English everywhere in the repository. No dead code.
- A pull request that changes a screen runs `make docs-pictures` and corrects the page of the wiki that describes it.
- Compare with the pictures of the mockup before the merge, at the same width. They are in `.superpowers/sdd/2026-12-28-438-sizes/ideas/` of the `../bluebanquise-ui-batch` worktree.

## Review Focus of S2

1. **Two people on the two parts:** one takes the rack, the other the nodes elsewhere. Each row has its own stage and holder. Task 1.
2. **The nodes elsewhere fell first:** each part keeps its own age, and the rack is not as old as they are. Task 1.
3. **A link to `/operations?issue=<node>` made before the split** opens the row that holds this node now. Task 1.
4. **A set past 2,048 characters:** the count is plain text, with no link that Hosts would refuse. Task 2.
5. **A site that gives no rack, or a node of the set that has none:** "58 nodes", never "in 0 racks". Task 2.

---

## S2: a whole rack in its own row

| File | Change |
|---|---|
| `src/pages/operations/issues.ts`, `types.ts` | two items for one group; `Item.outside` goes |
| `src/data/rackWords.ts` (new) | "in rack r05", "in 53 racks" |
| `src/components/table/cells.tsx` | `CountedSet`, "58 nodes in 53 racks" |
| `src/pages/operations/ItemsTable.tsx` | its Nodes cell and its phone card |

The issue panel and the text of a note or a notice keep the whole set. The Slurm page and the Alerts page use `CountedSet` in their own pull requests.

### Task 1: two items for a rack and the nodes elsewhere

**Files:**
- Modify: `src/pages/operations/issues.ts` (`itemOf`, and `itemsOf` where it calls it), `src/pages/operations/types.ts`, `src/pages/operations/ItemsTable.tsx` (`countOf`), `src/pages/operations/fixtures/ops.ts` (`makeItem`)
- Test: `src/pages/operations/{issues,stages,facts}.test.ts`, `src/pages/operations/ItemsTable.test.tsx`

**Interfaces:**
- Consumes: `Host.rack`, which S1a leaves as the name shown for the rack, the same for two hosts only when their groups are
- Produces: `Item` without `outside`. `Item.racks` is not empty only when every host of the item is in one of them

- [ ] **Step 1: Write the failing tests.** In `issues.test.ts`, "the rack rule": the helper `named` no longer gives `i.outside`. These cases replace 'two racks read "Racks r05, r06 are down", with "+ 3 nodes" outside' and 'hosts with no rack … count outside the rack that names the others':

| Given | The items: title, racks, number of hosts |
|---|---|
| r05, r06 and r07 of 32 hosts, c[129-195] down | "Racks r05, r06 are down", r05 and r06, 64; then "Node down", none, 3 |
| The same with `ssh_check_dmesg_errors` failing on them | "Kernel errors (dmesg) in racks r05, r06", 64; then "Kernel errors (dmesg)", none, 3 |
| r05, and c[161-163] with no rack, all down | "Rack r05 is down", 32; "Node down", none, 3 |
| r05 down 8 min ago, c[161-163] of r06 10 min ago | The rack starts at `NOW - 8 min`, the three at `NOW - 10 min`; the three come first, as the older |
| r05 and c[161-163] down, the three silenced | `silencedUntil` is null on the rack and set on the other |
| r05 and c[161-163] in maintenance, by one person, for one reason | One item of 35, with no rack |
| r06 down 11 min ago, r05 10 min ago | "Racks r05, r06 are down": the order of the inventory, not of the times |
| Two racks of one host each, r01 and r02, both down | "Node down", no rack, 2: today "Racks r01, r02 are down" |

  - On the third case, `itemOfHost(items, 'c161')` is the second item, `itemOfHost(items, 'c129')` the first.
  - In `stages.test.ts`, with a claim of jdoe on c[161-163]: the rack is Detected, with nobody on it, and the other row is Taken, by jdoe. With a claim on c[129-160] by alice too: two rows Taken, one holder each.
  - In `facts.test.ts`: the rack's facts have "Node down also on c[161-163], for 10 min, nobody on it", and theirs "Node down also on c[129-160], …".
  - In `ItemsTable.test.tsx`, the row with `outside: 1` goes from 'gives the count of a set, then the racks that name it'.
  - 'keeps a node with no rack among others in a last row' (`NowTab.test.tsx`) and 'two nodes with no hardware share none, and one with no rack is in none' (`facts.test.ts`) pass unchanged: their racks have one host.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/operations`. Expected: these FAIL.
- [ ] **Step 3: Implement.** A group closes in `itemsOf` through `itemsOfGroup(group: Node[], rackSize: Map<string, number>, config: OperationsConfig, held: readonly Plan[]): Item[]`. It asks `namingRacks` once, on the nodes in inventory order, unless the group is in maintenance. `namingRacks` leaves out a rack of one host. With no rack, or with every node in one of them, it gives one item; otherwise the nodes of these racks, then the others, each through `itemOf`, which now receives the racks. Both parts keep the order of the group, so the first node of each still starts it. Racks that fall together stay one item. The comments that explain `outside` go with it.
- [ ] **Step 4: Run** the same, then `./devctl run pnpm vitest run src/pages src/app`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): split a whole rack from the nodes that fail elsewhere`.

### Task 2: a long set says how many and where

**Files:**
- Create: `src/data/rackWords.ts`
- Modify: `src/components/table/cells.tsx`, `src/pages/operations/ItemsTable.tsx`
- Test: `src/data/rackWords.test.ts`, `src/components/table/cells.test.tsx`, `src/pages/operations/ItemsTable.test.tsx`

**Interfaces:**
- Consumes: `fold`, `pageOf` of `cells.tsx`, `useSnapshot`
- Produces:
  - `rackOf(hosts: readonly Host[]): ReadonlyMap<string, string | null>`, the rack by host name, built once for one array of hosts (a `WeakMap` on the array): a table of 25 rows does not walk 10,000 hosts 25 times
  - `rackWords(names: readonly string[], racks: ReadonlyMap<string, string | null>): string | null`
  - `CountedSet({ hosts, link = true }: { hosts: readonly string[]; link?: boolean })`: the count, a link where `pageOf` gives one and `link` allows it, then the words of the racks in the secondary color. The set is the title of the whole. It reads the snapshot with a selector that returns the words, a string, so a tick that changes nothing draws nothing
  - `isLongSet(set: string, max: number): boolean`: more than `max` characters, for the callers that choose between `NodeSet` and `CountedSet`

- [ ] **Step 1: Write the failing tests.**

| `rackWords` of | Expected |
|---|---|
| 24 hosts of r05 | "in rack r05" |
| 58 hosts of 53 racks | "in 53 racks" |
| 3 hosts, one with no rack | null |
| Hosts of a site with no rack | null |
| A name the inventory does not have | null |

  - `CountedSet` on 24 hosts of three racks: "24 nodes in 3 racks", the link is "24 nodes" alone, to `/hosts?nodes=` and the encoded set, and the title of the line is the set. With no rack: "24 nodes". Past `NODESET_TEXT_MAX` characters: the same words, and no link. A viewer reads and opens the same.
  - In Now's table:

| Set | At 1920 px | At 1919 px and under |
|---|---|---|
| `node[101-105]`, 13 characters | The set, then "(5)" | The set, then "(5)" |
| `nodes[101-105]`, 14 | The set, then "(5)" | "5 nodes", with its racks |
| `cpu[101-102,105]`, 16 | The set, then "(3)" | "3 nodes", with its racks |
| `node[101-102,105]`, 17 | "3 nodes", with its racks | The same |
| One host of 30 characters | Its name, cut, with no count | The same |

  - `c[129-160] (32, r05)` stays as it is at every width. A row of "Group by rack" on a long part of r07 reads "24 nodes in rack r07".
  - A click on the count opens Hosts and not the panel.
  - On a phone, the second line of a card has "58 nodes in 53 racks" in place of a set over 16 characters, as text (`link={false}`, since the card opens the panel), and its title keeps the whole set. Under that, the line of today.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/rackWords.test.ts src/components/table src/pages/operations`. Expected: these FAIL.
- [ ] **Step 3: Implement.** The two limits are constants beside the widths of the column, 16 characters in its 12rem and 13 in its 9rem, with a comment that says so. Under 1920 px the words of the racks go under the count when they do not fit beside it, as the count of a short set does today. The sort by the number of nodes and the keys of the rows do not change.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(operations): say how many nodes a long set has, and in how many racks`.

### Task 3: the browser, the wiki, the pull request

**Files:**
- Modify: `tests/e2e/{operations,long-sets}.spec.ts`, `src/pages/settings/labels.ts`, `src/pages/Settings{,.live}.test.tsx`, `wiki/configure/tiles.md`, `wiki/use/index.md`

- [ ] **Step 1: Write the browser tests.**
  - `operations.spec.ts`: drain c[161-194] from the Slurm page with the reason "PDU swap", as `long-sets.spec.ts` drains its 24 nodes. Now has "Slurm: drained, PDU swap in rack r06" on `c[161-192] (32, r06)` and "Slurm: drained, PDU swap" on `c[193-194] (2)`. "Take it" on the first leaves the second in Detected.
  - `long-sets.spec.ts`, "the oldest issue, on 24 nodes that do not fold": the row's link is now "24 nodes", its line reads "24 nodes in 3 racks", with the set as title, and `Enter` on it still opens Hosts with the whole set in the Nodes field. `pastItsCell` is 0 at 1280, 1440 and 1920 px.
- [ ] **Step 2: Run** `make test-e2e`. Expected: PASS. To see that the first one proves something, run it on `main` before: it must FAIL there.
- [ ] **Step 3: Correct the words.** In Settings, "Name a group by its rack past" becomes "A rack counts as whole past", in its two tests first. In `configure/tiles.md`, `stormRackPercent` is the share of a rack, in percent, above which the rack gets a row of its own, under its name. In `use/index.md`, the paragraph on Operations says that a rack that falls has its own row.
- [ ] **Step 4: Run** `make check`, `make docs`, `make docs-pictures`, `make test-e2e-image`. Expected: PASS. `make test-screens` finds no pixel that differs: the demo starts with no whole rack and no long set in Now.
- [ ] **Step 5: Compare** the table at 1440 px with `op-big` for the words and the wrapping of the Nodes column.
- [ ] **Step 6: Commit** `test(operations): follow a rack and a long set in a browser`, then open the pull request, "Refs #438". It says what changes at 488 hosts: one more issue counted when a row splits, on Now, in the line of the visit and on the Overview's first tile. It also says that a rack of one host no longer gives its name to a row.

---

## S1b: 20,000 hosts

| File | Change |
|---|---|
| `src/data/nodeset.ts` | 30,000 hosts, 400,000 characters |
| `server/db/repository.ts` | parts of 1,000, with `entriesOn` and the claims that end in parts too |
| `wiki/scripts/api.md`, `wiki/run/upgrade.md` | the limits, and the way back |

Review Focus of S1b:

1. **An entry on hosts of several parts** comes back once, with all its hosts. Task 5.
2. **Two entries of the same millisecond** keep one order, by `id`, whatever the part that found them. Task 5.
3. **A write on 20,000 hosts** is one transaction still: a host held by someone else in the last part leaves no row. Task 5.
4. **A short text that would build a great many names** is refused before the names are built. Task 4.
5. **An older image on a newer database:** the schema does not change, so nothing stops it. The upgrade page says it. Task 5.

### Task 4: a node set of 30,000

**Files:**
- Modify: `src/data/nodeset.ts` (`MAX_HOSTS`, `MAX_NAME_CHARS`, the comments that speak of 10,000 and of this cluster's 488), `src/components/table/cells.tsx` (the comment on "(10000)"), `wiki/scripts/api.md` (the table of the limits and the sentence under it)
- Test: `src/data/nodeset.test.ts`, `server/http/api.test.ts` (its two messages say 30000)

**Interfaces:**
- Produces: `expand` takes up to 30,000 hosts, and 400,000 characters for the names of one element. `NODESET_TEXT_MAX` stays at 2,048, and `MAX_NAMES_CHARS` of the API at 1,000,000

- [ ] **Step 1: Write the failing tests.**

| Text | Expected |
|---|---|
| `c[00001-20000]` | 20,000 names, and `fold` gives the text back |
| `compute-[00001-20000]`, 260,000 characters of names | 20,000 names |
| `c[00001-30000]` | 30,000 names |
| `c[00001-30001]` | "The range 00001-30001 has more than 30000 hosts" |
| `c[00001-15000],d[00001-15001]` | "The node set has more than 30000 hosts" |
| `node-of-rack-[00001-30000]`, 540,000 characters of names | "The node set has names that are too long" |

- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/nodeset.test.ts server/http/api.test.ts`. Expected: the sets above 10,000 and the messages FAIL.
- [ ] **Step 3: Change the two constants,** the comments and the wiki.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/data src/pages server`. Expected: PASS. The tests that use `[1-10000]` as a set that is allowed stay as they are.
- [ ] **Step 5: Commit** `feat(data): take node sets of 30,000 hosts`.

### Task 5: the database in parts

**Files:**
- Modify: `server/db/repository.ts` (`MAX_ROWS`, `inParts`, `entriesOn`, `leaveClaims`), `wiki/run/upgrade.md`
- Test: `server/db/testing.ts` (a case both engines run, as `testRemovedText`), `server/db/repository.test.ts`, `server/db/pg/repository.pg.ts`

**Interfaces:**
- Produces: `inParts<V extends string | number, T>(values: readonly V[], statement: (part: V[]) => Promise<T>): Promise<T[]>`, one result per part. The writes ignore it. `entriesOn` keeps its signature
- `testManyHosts(repository: Repository): Promise<void>` in `testing.ts`

- [ ] **Step 1: Write the failing test** `testManyHosts`. In one `write`, three entries: A on `c[00001-20000]`; B, of the same millisecond, on one host out of 500 of them; C, one second older, on `c20000` alone. Then:
  - `entriesOn` of the 20,000 names gives B, A, C, each once, with all its hosts: B has the greater `id`.
  - The same with the names in the reverse order gives the same answer.
  - `entriesOn` of the same names, from A's time, gives B and A.
  - A name with a null character among the 20,000 changes nothing.
  - A claim on the 20,000, then a claim of someone else on 1,500 free hosts and `c20000`, named last so that it falls in the second part: it rejects with `/unique/i`, and `claims()` has the first one alone.
- [ ] **Step 2: Write a second test,** on SQLite only: with a `Database` that counts, no statement has more than 1,002 parameters, in `entriesOn`, `addEntry`, `addClaim`, `leaveClaims`, `sendFirstSeen` and `dropFirstSeen`. `leaveClaims` gets 1,500 claims that end, of one host each: it deletes them in one statement today, outside `inParts`.
- [ ] **Step 3: Run** `./devctl run pnpm vitest run server/db`, then `make test-pg`. Expected: the second one FAILS, on `entriesOn` first, which sends its hosts in one query. The first passes on `main`: it guards the order that the parts could break.
- [ ] **Step 4: Implement.** `entriesOn` merges the rows of the parts by `id` before `toEntry`, so that no entry has its hosts read twice, then sorts by `created_at` and `id`, both descending. `leaveClaims` deletes the claims that end through `inParts`, by their numbers. The comment on `MAX_ROWS` gives the times of the spec: 1.4 s for the threads of 20,000 hosts in one query, 0.12 s in parts of 1,000.
- [ ] **Step 5: Run** the same. Expected: PASS, on SQLite and on both PostgreSQL.
- [ ] **Step 6: Correct** `wiki/run/upgrade.md`, "Go back". Its first paragraph says that a database whose schema did not move takes the old image as it is. Add the one exception: once an entry on more than 10,000 hosts is written, an image older than this one fails to read the board, and the copy made before the upgrade has to come back. `CHANGELOG.md` waits for the release, whose pull request writes its part: `make test-docs` refuses a first part that is not the version of `package.json`.
- [ ] **Step 7: Run** `make check`, `make docs`, `make test-pg`, `make test-e2e-image`, `make lab-test`. Expected: PASS.
- [ ] **Step 8: Commit** `perf(server): read and write the entries of many hosts in parts`, then open the pull request, "Refs #438".

---

## S1c: the demo at three sizes

| File | Change |
|---|---|
| `src/sim/site.ts` (new) | what a size is made of: its groups, its hosts, its partitions, its load, its first state |
| `src/sim/inventory.ts` | the three inventories |
| `src/sim/baselineLarge.ts`, `baselineSmall.ts` (new) | their first state |
| `src/sim/baselineParts.ts` (new) | `latch`, `drain`, `maintenance`, `doneJob` and `staticAlert`, out of `baseline.ts` |
| `src/sim/{world,slurm,checks,logs,index,director}.ts`, `src/sim/serialize/{exporters,slurm}.ts` | read the site of the world |
| `src/app/Director.tsx` | the three buttons |

The prototype of the mockups has the two states, written fast: `src/sim/baseline{Big,Small}.ts` in the `../bluebanquise-ui-438` worktree. They are the source of the names, the causes and the counts below. That worktree is read only. Two things differ from it. The rack that is down is `r202`, `c[0033-0064]`: the prototype put `c[1313-1344]` there, which is `r302`. Its plan on `c[0033-0064]`, "rack r02 firmware", becomes "rack r302 firmware" on `c[1313-1344]`.

Review Focus of S1c:

1. **The medium cluster draws the same numbers as today:** every picture, every test and the lab stay as they are. Task 6.
2. **A host page open on `c300` when the cluster becomes small:** the page says that the host is not in the inventory, and nothing throws, its console and its charts included. `readOn` in `src/sim/index.ts` takes the host for granted today. Task 8.
3. **A size changed during autoplay, or on a world with something done by hand:** the script stops, the world is new. Task 8.
4. **Previous after a change of size** cannot go back to the other cluster: there is no step to go back to. Task 8.
5. **A viewer who changes the size** stays a viewer. Task 8.

### Task 6: one inventory per world

**Files:**
- Create: `src/sim/site.ts`
- Modify: `src/sim/inventory.ts`, `src/sim/world.ts`, `src/sim/slurm.ts`, `src/sim/logs.ts`, `src/sim/index.ts`, `src/sim/serialize/{exporters,slurm}.ts`
- Test: `src/sim/inventory.test.ts`, `src/sim/world.test.ts`, `src/sim/index.test.ts`

**Interfaces:**
- Consumes: `InventoryHost.island`, the name shown, and `rackGroup`, as S1a leaves them
- Produces:
  - `type ClusterSize = 'small' | 'medium' | 'large'`
  - `interface Site { size: ClusterSize; groups: readonly Group[]; inventory: readonly InventoryHost[]; byName: ReadonlyMap<string, InventoryHost>; partitionsOf(name: string, group: Group): string[]; load: SlurmLoad; baseline(w: World, now: number): void }`
  - `interface SlurmLoad { end: number; backlog: { cpu: number; gpu: number }; pending: number; cpuNodes: readonly number[]; gpuNodes: readonly number[]; fillTries: number }`
  - `siteOf(size: ClusterSize): Site`, built once for each size, when it is first asked: a page that stays on 488 hosts never builds the 10,000
  - `createWorld(now: number, seed = DEFAULT_SEED, size: ClusterSize = 'medium'): World`, and `World.site: Site`
  - `GROUPS`, `INVENTORY` and `partitionsOf` stay, for the medium site. `lab/render/` and the tests read them; in `src/sim/`, only `site.ts` does

- [ ] **Step 1: Write the failing tests.**
  - `createWorld(NOW).site.size` is `'medium'`, and `createWorld(NOW)` equals `createWorld(NOW, DEFAULT_SEED, 'medium')`, their `rand` left apart.
  - The guard, written first and run on `main` before anything else: `JSON.stringify` of `serialize(w, w.now)` at the start and after 300 ticks, hashed, for the medium world. The two hashes go in the test as they come out of `main`.
  - `source.getSnapshot().hosts` of `createSimulatorSource(createWorld(NOW, DEFAULT_SEED, 'small'))` has the names of the small inventory (Task 7 gives them), and `hostDetail('c001')` is null there.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/world.test.ts src/sim/index.test.ts`. Expected: the hashes PASS, the rest FAILS.
- [ ] **Step 3: Implement.** The constants `END`, `BACKLOG`, `INITIAL_PENDING`, the two lists of node counts in `request` and the 900 tries of `fillCluster` become the medium `load`, read from `w.site.load`. In `index.ts`, `BY_NAME` goes: the normalizers of the alerts, `hostDetail` and `tailConsole` read `world.site.byName`, the inventory's hosts, where `world.byName` has the simulated ones. In `logs.ts`, the line of slurmctld that names a node draws `c` or `g` and a number from 1 to 64: it takes the Slurm nodes of the site instead, with the same draws on the medium one, or the hashes change.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/sim lab`. Expected: PASS, with no value changed in a test that exists.
- [ ] **Step 5: Commit** `refactor(sim): give each world its own inventory`.

### Task 7: the small and the large clusters

**Files:**
- Create: `src/sim/baselineParts.ts`, `src/sim/baselineLarge.ts`, `src/sim/baselineSmall.ts`
- Modify: `src/sim/inventory.ts`, `src/sim/checks.ts` (`fn_bigmem` in `GROUP_CHECKS`), `src/sim/baseline.ts`, `src/sim/metrics.ts` (the comment on the memory its rings take, which counts about 450 hosts)
- Test: `src/sim/sizes.test.ts` (new)

**Interfaces:**
- Consumes: Task 6
- Produces: `siteOf('small')` and `siteOf('large')`

The two inventories. A rack holds 32 hosts at most, one of GPU nodes 16. `r101` and `r105` hold 24.

| Large | Hosts | Racks | Group of the island | Slurm |
|---|---|---|---|---|
| `fn_management` | `mg[1-8]` | `r101` | `iceberg1` | No |
| `fn_login` | `login[1-16]` | `r101` | `iceberg1` | No |
| `fn_storage` | `mds[1-8]`, `io[01-88]` | `r102` to `r104` | `iceberg1` | No |
| `fn_service` | `svc[1-24]` | `r105` | `iceberg1` | No |
| `fn_compute` | `c[0001-8960]` | `r201` to `r240`, then `r301`…, to `r840` | `iceberg2` to `iceberg8`, 1,280 hosts each | 128 CPUs |
| `fn_bigmem` | `l[001-256]` | `l01` to `l08` | None | 128 CPUs |
| `fn_gpu` | `g[001-640]` | `g01` to `g40` | None | 96 CPUs, 4 GPUs |

| Small | Hosts | Racks | Slurm |
|---|---|---|---|
| `fn_compute` | `c[01-12]` | `r01` | 128 CPUs |
| `fn_gpu` | `g[01-04]` | `r01` | 96 CPUs, 4 GPUs |
| `fn_management`, `fn_login` | `mg1`, `login1` | `r01` | No |
| `fn_storage` | `io[1-2]` | `r01` | No |

The small one has no island. The loads:

| | end | backlog, cpu and gpu | pending | CPU jobs, nodes | GPU jobs, nodes | tries |
|---|---|---|---|---|---|---|
| Small | 0.004 | 4 and 1 | 5 | 1, 1, 2, 4 | 1, 1, 2 | 900 |
| Medium | 0.004 | 24 and 6 | 46 | As today | As today | 900 |
| Large | 0.0004 | 24 and 6 | 2,400 | 1, 1, 1, 1, 1, 1, 2, 2, 4, 8, 16, 32 | 1, 1, 1, 2, 2, 4 | 6,000 |

The partitions of the large one overlap and pass 20, so that their search shows: `cpu`, one per iceberg, `debug`, `interactive`, `cpu_long`, 14 projects of 256 nodes, `bigmem`, `viz`, `gpu`, `gpu_debug`, `gpu_long`, `preempt`: 31 in all. `cpu` has the large-memory nodes too, since its jobs run on them. The small one has `cpu` and `gpu`.

- [ ] **Step 1: Write the failing tests.** Two worlds are made once for the file, with a timeout of their own.
  - Small has 20 hosts, 16 of them in Slurm; large 10,000, 9,856 in Slurm.
  - In small and in large, no address is given twice, over `ip`, `ibIp` and `bmcIp` together, and each byte is under 256. They number a host by its place in its group. The medium one numbers it by the digits of its name, so `mds1` and `io01` share their addresses today, `mds2` and `io02` too: it stays as it is here, with its hashes.
  - Large: `c0033` is in rack `r202` and in "Iceberg 2", `c1313` in `r302` and in "Iceberg 3"; `mg1` in "Iceberg 1"; `g001` and `l001` in none, so that the map has racks with no island too. No host of Iceberg 1 is in Slurm.
  - Large at the start: 91 nodes down and 318 drained, 32 of the 91 being `r202`, all of it, `c[0033-0064]`; two whole racks in maintenance, `r701` and `r702`, `c[6401-6464]`; `c[8929-8960]` never probed; 31 partitions; more than 2,000 jobs pending; 78 to 82 % of the CPUs of Slurm allocated.
  - Small at the start: `c03` drained by a failed probe, `c07` drained by mlefevre, `g02` in maintenance, a plan on `c[09-12]`, one job running at least, and the alert LustreOSTSpaceLow on `io2`.
  - 60 ticks of each: no throw, and the caps of `world.caps` hold.
  - The same size and the same seed give the same world twice.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/sizes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The helpers that the three states share move to `baselineParts.ts` first, with the hashes of Task 6 still passing. The numbers of the network of each group are far enough apart: 0 management, 1 login, 2 service, 3 storage, 4 large memory, 8 GPU, 16 compute, for a third byte of twice that and one more every 250 hosts. The nodes out of production in the large state come from the hash of the prototype and not from `w.rand`.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/sim`. Expected: PASS. On two CPUs, `sizes.test.ts` takes under 30 s; it is the only file that makes the large world.
- [ ] **Step 5: Commit** `feat(sim): simulate a cluster of 20 hosts and one of 10,000`.

### Task 8: the Director changes the size

**Files:**
- Modify: `src/sim/director.ts`, `src/sim/index.ts`, `src/app/Director.tsx`, `tests/e2e/helpers.ts`, `wiki/use/demo.md`
- Test: `src/sim/director.test.ts`, `src/sim/index.test.ts`, `src/app/DirectorHost.test.tsx`, `tests/e2e/scenario.spec.ts`

**Interfaces:**
- Consumes: Tasks 6 and 7
- Produces:
  - `DirectorState.size: ClusterSize`, and `Director.setSize(size: ClusterSize): void`
  - `DirectorEnv.resize?(size: ClusterSize): void`, absent in the lab as `replay` is: there `setSize` throws "This demo keeps its size."
  - `openAtSize(page: Page, size: 'Small' | 'Medium' | 'Large', path = '/'): Promise<void>` in `tests/e2e/helpers.ts`: it opens the page with `?director=1`, presses the button, waits for its `aria-pressed`, then closes the Director

- [ ] **Step 1: Write the failing tests.**
  - `setSize('small')`: 20 hosts, no scenario, step -1, autoplay off, the Operation data not frozen, Prometheus started, `follow` as it was. `reset()` after it: still 20 hosts. The same size again does nothing.
  - During autoplay: no step runs after it. `previous()` after it does nothing.
  - `select('gpu')` on the small cluster does nothing: the scenarios are for the medium one.
  - `setIdentity` of a viewer, then `setSize`: the board is still the viewer's.
  - A console of `c300` followed, then `setSize('small')`: no throw, no more call; back to medium, the console starts again from its first line.
  - A chart of `c300` asked on the small cluster rejects, as for a host that Prometheus does not know.
  - In the panel: a group of buttons "Cluster" with Small, Medium and Large, the current one pressed. Under them: "Small has 20 hosts, Medium 488, Large 10,000. Large stops the page for about 2 seconds. What you did by hand is lost." Out of Medium, the scenarios and the steps are disabled, and the panel says "The scenarios play on the medium cluster."
  - The focus stays on the button pressed.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/director.test.ts src/sim/index.test.ts src/app/DirectorHost.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** `renew` keeps the size of the world it replaces. The button pressed takes `loading` first, and the world is made in the next frame, so that something shows during the 2 s. `aria-pressed` moves only once the world is there: it is what `openAtSize` waits for. `readOn` follows no console of a host the world does not have.
- [ ] **Step 4: Write the browser test.** `openAtSize(page, 'Small')`: the Hosts page counts 20 hosts; Reset cluster keeps them; a reload gives 488. At `/hosts/c300`, Small shows "It is not in the inventory.", and no error is logged. One test opens Large and reads "10000 hosts" in the header of Hosts; the count is written there as today.
- [ ] **Step 5: Correct** `wiki/use/demo.md`: its first line, "a simulated cluster of 488 hosts", and a paragraph on the three sizes, beside the one on Reset cluster.
- [ ] **Step 6: Run** `make check`, `make docs`, `make test-e2e`, `make test-e2e-image`, `make lab-test`, `make test-screens`. Expected: PASS, and no pixel that differs.
- [ ] **Step 7: Commit** `feat(app): choose the size of the demo's cluster in the Director`, then open the pull request, "Refs #438".
