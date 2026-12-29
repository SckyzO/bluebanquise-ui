# From 20 hosts to 20,000: the plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every view follows the size of the cluster, one pull request at a time, starting with a whole rack in a row of its own.

**Architecture:** The rows of Now are the items of `itemsOf`. A group of nodes whose racks name it becomes two items there, so that every screen that reads the items follows. A long node set is said by one shared component, which reads the racks of the snapshot.

**Tech Stack:** React 19, TypeScript, Tailwind, `@sckyzo/cosmos-react`, Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-29-cluster-sizes-design.md`. Issue #438. Where this plan and `main` differ, `main` is right: S2 was written on `e9d3b05e`, the rest on `77793ed4`, which has S1a (#464) and #463.

## The pull requests

| | Title | Waits on | Its tasks |
|---|---|---|---|
| S1a | The racks and islands of the inventory | Nothing | Merged as #464, with no plan here |
| S1b | `feat(data): take node sets of 30,000 hosts` | Nothing | 4 and 5 |
| S1c | `feat(app): choose the size of the demo's cluster in the Director` | S1a | 6 to 8 |
| S2 | `feat(operations): give a whole rack its own row` | S1a | 1 to 3 |
| O1 | `feat(overview): name what needs someone first` | S2 | `2026-12-27-overview.md` |
| S3 | `feat(app): let the map follow the size of the cluster` | O1, S1c | 9 to 15 |
| O2, O3 | The charts, then what happened | O1; beside S4 to S7 | `2026-12-27-overview.md` |
| S4 | `feat(slurm): show the page of a large cluster` | S3 | 16 and 17 |
| S5 | `feat(slurm): give a small cluster one table` | S4 | 18 and 19 |
| S6 | `feat(alerts): fold a storm, and group the alerts by cause` | S2, S3 | 20 and 21 |
| S7 | `feat(app): find a rack in Hosts, in the logs and in the search` | O1, S1c | 22 and 23 |
| S8 | `feat(app): offer a dot per node above 1,000 hosts` | S3 to S7; the last one | 24 and 25 |

S6 waits on S3 for the kept choice and its keys, S7 on O1 for the island of a host and the size: the spec has them wait on less.

Each one writes "Refs #438" and leaves the issue open. The last one ends it.

## Global Constraints

- `make check` before every commit; `make test-e2e` and `make test-e2e-image` before each pull request, and `make lab-test` when it changes `lab/`, `server/`, `src/sim/`, `src/live/` or `src/app/`. Bare, never inside another `flock`.
- At 488 hosts only what section 9 of the spec lists may change. `make test-screens` proves it.
- "Whole" is one rule: more than `operations.stormRackPercent` of all the hosts the inventory has in the rack, whatever their type. A rack of one host is never whole.
- A viewer reads no text that someone typed. The Slurm page is for operators (`src/app/pages.ts`), so no viewer opens it. Who reads it and cannot act is the operator of a live site, where `can.actions` and `can.silences` are false: the tests of the page have that reader.
- No fixed sleep in a browser test. Pictures use `reducedMotion: 'reduce'`.
- English everywhere in the repository. No dead code.
- A pull request that changes a screen runs `make docs-pictures` and corrects the page of the wiki that describes it.
- Base BBUI reviews what changes in `src/sim/`, `server/` and `src/store/` before the merge: S1b and S1c.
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
- Modify: `src/data/nodeset.ts` (`MAX_HOSTS`, `MAX_NAME_CHARS`, the comments that speak of 10,000 and of this cluster's 488), `src/components/table/cells.tsx` and `lab/site/http/nodeset.ts` (their comments on 10,000), `wiki/scripts/api.md` (the table of the limits and the sentence under it)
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
- [ ] **Step 5: Measure** what a body of 1 MiB full of ranges makes the API hold before it refuses it: `expandBody` counts the names once `expand` has built them, about 110 MB by calculation where it is 45 today. The writer is logged in. If the measure confirms it, `expandBody` counts before it builds. **Measured: it does not.** V8 only links the parts of a long name until something reads it, so the body holds 30 MB at most when it is refused, and the process peaks 5 to 20 MB above `main`. `expandBody` stays as it is.
- [ ] **Step 6: Commit** `feat(data): take node sets of 30,000 hosts`.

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
- [ ] **Step 3: Run** `./devctl run pnpm vitest run server/db`, then `make test-pg`. Expected: the second one FAILS, on `entriesOn` first, which sends its hosts in one query. The first passes once Task 4 is in, in about 7 s on SQLite with the code of `main`, so it has a timeout of its own: it guards the order that the parts could break.
- [ ] **Step 4: Implement.** `entriesOn` merges the rows of the parts by `id` before `toEntry`, so that no entry has its hosts read twice, then sorts by `created_at` and by the number of the row, not by the text "n-12", both descending. An entry that comes back in two parts keeps the row read last: its text can have been removed between the two. `leaveClaims` deletes the claims that end through `inParts`, by their numbers. The comment on `MAX_ROWS` gives the times of the spec: 1.4 s for the threads of 20,000 hosts in one query, 0.12 s in parts of 1,000.
- [ ] **Step 5: Run** the same. Expected: PASS, on SQLite and on both PostgreSQL.
- [ ] **Step 6: Correct** `wiki/run/upgrade.md`, "Go back". Its first paragraph says that a database whose schema did not move takes the old image as it is. Add the one exception. Once an entry on more than 10,000 hosts is written, an older image starts without a word, then fails to read that entry: the board, the journal, and the page of each of its hosts. BBUI made no copy, since it copies the database only before a migration: what comes back is the site's own backup (link to `backup.md`, "Restore"), and what was written since is lost. `CHANGELOG.md` waits for the release, whose pull request writes its part: `make test-docs` refuses a first part that is not the version of `package.json`.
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

1. **The medium cluster draws the same numbers as today:** every picture, every test and the lab stay as they are, but for the addresses of `io[01-24]`, which Task 7 corrects. Task 6.
2. **A host page open on `c300` when the cluster becomes small:** the page says that the host is not in the inventory, and nothing throws, its console and its charts included. `readOn` in `src/sim/index.ts` takes the host for granted today. Task 8.
3. **A size changed during autoplay, or on a world with something done by hand:** the script stops, the world is new. Task 8.
4. **Previous after a change of size** cannot go back to the other cluster: there is no step to go back to. Task 8.
5. **A viewer who changes the size** stays a viewer. Task 8.

### Task 6: one inventory per world

**Files:**
- Create: `src/sim/site.ts`
- Modify: `src/sim/inventory.ts`, `src/sim/world.ts`, `src/sim/slurm.ts`, `src/sim/logs.ts`, `src/sim/index.ts`, `src/sim/serialize/{exporters,slurm,supervision}.ts`
- Test: `src/sim/inventory.test.ts`, `src/sim/world.test.ts`, `src/sim/index.test.ts`

**Interfaces:**
- Consumes: `InventoryHost.island`, the name shown, and `rackGroup`, as S1a leaves them
- Produces:
  - `type ClusterSize = 'small' | 'medium' | 'large'`
  - `interface Site { size: ClusterSize; groups: readonly Group[]; inventory: readonly InventoryHost[]; byName: ReadonlyMap<string, InventoryHost>; partitionsOf(name: string, group: Group): string[]; checks: ReadonlyMap<string, GroupChecks>; load: SlurmLoad; baseline(w: World, now: number): void }`
  - `interface SlurmLoad { end: number; backlog: { cpu: number; gpu: number }; pending: number; cpuNodes: readonly number[]; gpuNodes: readonly number[]; fillTries: number }`
  - `siteOf(size: ClusterSize): Site`, built once for each size, when it is first asked: a page that stays on 488 hosts never builds the 10,000
  - `createWorld(now: number, seed = DEFAULT_SEED, size: ClusterSize = 'medium'): World`, and `World.site: Site`
  - `GROUPS`, `INVENTORY` and `partitionsOf` stay, for the medium site. `lab/render/` and the tests read them; in `src/sim/`, only `site.ts` does

- [ ] **Step 1: Write the failing tests.**
  - `createWorld(NOW).site.size` is `'medium'`, and `createWorld(NOW)` equals `createWorld(NOW, DEFAULT_SEED, 'medium')`, their `rand` and their `timers`, which hold functions, left apart.
  - The guard, written first and run on `main` with S1a merged, before anything else: at the start and after 300 ticks of the medium world, the hash of one text. It has `serialize(w, w.now)`, and what that leaves out and the lab or a page reads: `w.logs`, `supervisionGroups(w)`, and each exporter of `serialize/exporters.ts` on every host. A draw too many would move `serialize` alone; a text or a partition changed with the same draws would not. The two hashes go in the test as they come out of `main`.
  - `source.getSnapshot().hosts` of `createSimulatorSource(createWorld(NOW, DEFAULT_SEED, 'small'))` has the names of the small inventory (Task 7 gives them), and `hostDetail('c001')` is null there.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/world.test.ts src/sim/index.test.ts`. Expected: the hashes PASS, the rest FAILS.
- [ ] **Step 3: Implement.** The constants `END`, `BACKLOG`, `INITIAL_PENDING`, the two lists of node counts in `request` and the 900 tries of `fillCluster` become the medium `load`, read from `w.site.load`. In `index.ts`, `BY_NAME` goes: the normalizers of the alerts, `hostDetail` and `tailConsole` read `world.site.byName`, the inventory's hosts, where `world.byName` has the simulated ones. In `logs.ts`, the line of slurmctld that names a node draws `c` or `g`, then a number from 1 to 64: both draws stay, and the second is brought back to the number of CPU or GPU nodes of the site, 12 and 4 in the small one. `world.ts` and `supervisionGroups` read `w.site.checks` in place of `GROUP_CHECKS`, which stays for the medium site.
- [ ] **Step 4: Run** `./devctl run pnpm vitest run src/sim lab`. Expected: PASS, with no value changed in a test that exists.
- [ ] **Step 5: Commit** `refactor(sim): give each world its own inventory`.

### Task 7: the small and the large clusters

**Files:**
- Create: `src/sim/baselineParts.ts`, `src/sim/baselineLarge.ts`, `src/sim/baselineSmall.ts`
- Modify: `src/sim/inventory.ts`, `src/sim/checks.ts` (the checks of each site), `src/sim/baseline.ts`, `src/sim/metrics.ts` (the comment on the memory its rings take, which counts about 450 hosts)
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

The small one has no island. The checks of a site are the groups of `GROUP_CHECKS` that it has. The large one adds `fn_bigmem`, with those of `fn_compute`, in its own map: in the constant, an empty group would come into the medium cluster and into the lab's `GET api/groups`.

The loads:

| | end | backlog, cpu and gpu | arrival | pending | CPU jobs, nodes | GPU jobs, nodes | tries |
|---|---|---|---|---|---|---|---|
| Small | 0.004 | 4 and 1 | 0.01 | 5 | 1, 1, 2, 4 | 1, 1, 2 | 900 |
| Medium | 0.004 | 24 and 6 | 0.1 | 46 | As today | As today | 900 |
| Large | 0.0004 | 1,680 and 720 | 0.1 | 2,400 | 1, 1, 1, 1, 1, 1, 2, 2, 4, 8, 16, 32 | 1, 1, 1, 2, 2, 4 | 6,000 |

The arrival is the probability, at each tick, that one more job is submitted when the backlog of both partitions waits. At 0.1 the queue of the small one would grow without end, since few of its jobs end: 443 jobs after two hours. The backlog of the large one is its 2,400 waiting jobs, 70 % of them for the CPU nodes, or the queue would melt to 256 in an hour.

The partitions of the large one overlap and pass 20, so that their search shows: `cpu`, one per iceberg, `debug`, `interactive`, `cpu_long`, 14 projects of 256 nodes, `bigmem`, `viz`, `gpu`, `gpu_debug`, `gpu_long`, `preempt`: 31 in all. `cpu` has the large-memory nodes too, since its jobs run on them. The small one has `cpu` and `gpu`.

- [ ] **Step 1: Write the failing tests.** Two worlds are made once for the file, with a timeout of their own.
  - Small has 20 hosts, 16 of them in Slurm; large 10,000, 9,856 in Slurm.
  - In each of the three, no address is given twice, over `ip`, `ibIp` and `bmcIp` together, and each byte is under 256. On the medium one this FAILS today: a host is numbered by the digits of its name, so `mds1` and `io01` share their three addresses, and so do `mds2` and `io02`.
  - The hosts of the medium one whose addresses change are `io[01-24]` exactly, each two further: `io01` goes from 10.10.10.1 to 10.10.10.3, and its InfiniBand and BMC addresses with it. The test has the old rule written out, and compares the 488 hosts with it: everywhere else the place in the group is the number in the name.
  - Large: `c0033` is in rack `r202` and in "Iceberg 2", `c1313` in `r302` and in "Iceberg 3"; `mg1` in "Iceberg 1"; `g001` and `l001` in none, so that the map has racks with no island too. No host of Iceberg 1 is in Slurm.
  - Large at the start: 91 nodes down and 318 drained, 32 of the 91 being `r202`, all of it, `c[0033-0064]`; two whole racks in maintenance, `r701` and `r702`, `c[6401-6464]`; `c[8929-8960]` never probed; 31 partitions; more than 2,000 jobs pending; 78 to 82 % of the CPUs of Slurm allocated.
  - Small at the start: `c03` drained by a failed probe, `c07` drained by mlefevre, `g02` in maintenance, a plan on `c[09-12]`, one job running at least, and the alert LustreOSTSpaceLow on `io2`.
  - `supervisionGroups` of small and of large gives no group without a host, and that of large gives `fn_bigmem`. The medium one keeps its 12 groups.
  - 60 ticks of each: no throw, and the caps of `world.caps` hold.
  - The same size and the same seed give the same world twice.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/sizes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Give each host its own address,** in a commit of its own, `fix(sim): give each storage host its own address`: one rule for the three sizes, the place of the host in its group in place of the digits of its name. The rack keeps its own rule. No text of the repository has an address of a storage host, neither a test of the lab nor a page that is pictured. What shows the change is the Identity card and the Inventory section of `io01` to `io24`, the same hosts in the list of the lab's federator, and the line of `check_bmc` when the BMC of one of them is silent. So `make lab-test`, `make test-screens` and `make docs-pictures` pass with no value and no pixel changed. If a hash of Task 6 moves, compare the two texts first: these addresses alone may differ, and the hash is then taken again in this commit.
- [ ] **Step 4: Implement the two clusters.** The helpers that the three states share move to `baselineParts.ts` first, with the hashes of Task 6 still passing. The numbers of the network of each group are far enough apart: 0 management, 1 login, 2 service, 3 storage, 4 large memory, 8 GPU, 16 compute, for a third byte of twice that and one more every 250 hosts. The nodes out of production in the large state come from the hash of the prototype and not from `w.rand`.
- [ ] **Step 5: Run** `./devctl run pnpm vitest run src/sim`. Expected: PASS. On two CPUs, `sizes.test.ts` takes under 30 s; it is the only file that makes the large world.
- [ ] **Step 6: Commit** `feat(sim): simulate a cluster of 20 hosts and one of 10,000`.

### Task 8: the Director changes the size

**Files:**
- Modify: `src/sim/director.ts`, `src/sim/index.ts`, `src/app/Director.tsx`, `tests/e2e/helpers.ts`, `wiki/use/demo.md`
- Test: `src/sim/director.test.ts`, `src/sim/index.test.ts`, `src/app/DirectorHost.test.tsx`, `lab/site/director.test.ts` (the lab's site answers "This demo keeps its size."), `tests/e2e/scenario.spec.ts`

**Interfaces:**
- Consumes: Tasks 6 and 7
- Produces:
  - `DirectorState.size: ClusterSize`, set from `env.world().site.size` when the Director is made, in `setSize` and in `reset`, which starts again from `INITIAL`. It is kept in the state: `useSyncExternalStore` wants the same object from `getState` while nothing has changed; and `Director.setSize(size: ClusterSize): void`
  - `DirectorEnv.resize?(size: ClusterSize): void`, absent in the lab as `replay` is: there `setSize` throws "This demo keeps its size."
  - `openAtSize(page: Page, size: 'Small' | 'Medium' | 'Large', path = '/'): Promise<void>` in `tests/e2e/helpers.ts`: it opens the page with `?director=1`, presses the button, waits for its `aria-pressed`, then closes the Director

- [ ] **Step 1: Write the failing tests.**
  - `setSize('small')`: 20 hosts, no scenario, step -1, autoplay off, the Operation data not frozen, Prometheus started, `follow` as it was. `reset()` after it: still 20 hosts, and `getState().size` is still `'small'`. Two calls of `getState()` in a row give the same object. The same size again does nothing.
  - During autoplay: no step runs after it. `previous()` after it does nothing.
  - `select('gpu')` on the small cluster does nothing: the scenarios are for the medium one.
  - `setIdentity` of a viewer, then `setSize`: the board is still the viewer's.
  - A console of `c300` followed, then `setSize('small')`: no throw, no more call; back to medium, the console starts again from its first line.
  - The new lines followed with the group `fn_compute`, then `setSize('small')`: the lines of `c01` to `c12` come. `tailLogs` compiles its filter once today, with the hosts of that moment.
  - A chart of `c300` asked on the small cluster rejects, as for a host that Prometheus does not know.
  - In the panel: a group of buttons "Cluster" with Small, Medium and Large, the current one pressed. Under them: "Small has 20 hosts, Medium 488, Large 10,000. Large stops the page for about 2 seconds. What you did by hand is lost." Out of Medium, the scenarios and the steps are disabled, and the panel says "The scenarios play on the medium cluster."
  - The focus stays on the button pressed.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/director.test.ts src/sim/index.test.ts src/app/DirectorHost.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** `renew` keeps the size of the world it replaces. The panel first says "Making the cluster…" in a line with `role="status"`, and the world is made in a `setTimeout` that the next `requestAnimationFrame` starts: in the frame itself, the 2 s would come before anything is drawn. The buttons are not disabled meanwhile, nor `loading`, which disables a Cosmos button and drops its focus: a press during that time is ignored. `aria-pressed` moves only once the world is there: it is what `openAtSize` waits for. `readOn` follows no console of a host the world does not have, and a change of size compiles the filter of each `tailLogs` again.
- [ ] **Step 4: Write the browser test.** `openAtSize(page, 'Small')`: the Hosts page counts 20 hosts; Reset cluster keeps them; a reload gives 488. At `/hosts/c300`, Small shows "It is not in the inventory.", and no error is logged. One test opens Large, finds the focus still on the button, and reads "10000 hosts" in the header of Hosts; the count is written there as today. That "Making the cluster…" was drawn is noted by the page itself, since Playwright may look only once it is gone: before the press, a `MutationObserver` keeps the text and the time of the next frame, and the test checks afterwards that this frame came before `aria-pressed` changed.
- [ ] **Step 5: Correct** `wiki/use/demo.md`: its first line, "a simulated cluster of 488 hosts", and a paragraph on the three sizes, beside the one on Reset cluster.
- [ ] **Step 6: Run** `make check`, `make docs-pictures` (`shots/director` shows the panel), `make docs`, `make test-e2e`, `make test-e2e-image`, `make lab-test`, `make test-screens`. Expected: PASS, and no pixel that differs.
- [ ] **Step 7: Commit** `feat(app): choose the size of the demo's cluster in the Director`, then open the pull request, "Refs #438".

---

## S3: the map, its modes and its button

| File | Change |
|---|---|
| `src/config.ts`, `src/pages/settings/`, `src/app/configOverrides.ts` | `maps.layout`, `maps.hostsMax`, `maps.marksMax` |
| `src/data/clusterSize.ts` | the two thresholds of the site in place of `MARKS_MAX` |
| `src/app/keptChoice.ts` (new) | a choice kept in the browser, out of `partitionsLayout.ts` |
| `src/components/maps/mapModes.ts` (new) | which modes a size offers, and which one it starts with |
| `src/components/maps/zones.ts` (new) | the lines of the map |
| `src/components/maps/unitLook.ts` (new) | the look of a tile |
| `src/components/maps/{RackMap,RackBars,HostTiles,RackPanel,MapView,MapModes}.tsx` (new) | the views, the panel, the switch and its button |
| `src/pages/overview/MapCard.tsx`, `src/pages/Slurm.tsx` | they draw `MapView` |

Review Focus of S3:

1. **An operator on a tablet or a phone:** a tile is a button with a name that says all of it, and twelve fit a line. Task 12.
2. **A source that has never answered:** no green tile, since green would say that all is well. Task 11.
3. **A rack opened while it recovers, or while its hosts leave the inventory:** the panel follows the snapshot, and closes when no host is left. Task 14.
4. **Slurm answers after the inventory:** the storage and login hosts leave their lines for the marks below once, and no tile of another line moves. Task 11.
5. **Two tabs of one browser with two choices, or a storage that is blocked:** each page keeps its own view until a reload, and the button works. Task 10.

### Task 9: the keys of the site

**Files:**
- Modify: `src/config.ts`, `src/app/configOverrides.ts`, `src/data/clusterSize.ts` and its callers, `src/pages/settings/{useConfigDraft,labels,settingsTabs}.ts`, `src/pages/settings/{ReadOnlySettings,ConfigFileCard}.tsx`, `src/pages/settings/tabs/PagesTab.tsx`, `wiki/configure/look.md`
- Test: `src/config.test.ts`, `src/app/configOverrides.test.ts`, `src/data/clusterSize.test.ts`, `src/pages/settings/useConfigDraft.test.ts`, `src/pages/Settings{,.live}.test.tsx`

**Interfaces:**
- Consumes: `toIntInRange`; `Config.overview` of O1 as the model for a new object
- Produces:
  - `MAP_LAYOUTS = ['auto', 'hosts', 'marks', 'racks', 'bars'] as const`; S8 adds `dots`
  - `Config.maps: { layout: (typeof MAP_LAYOUTS)[number]; hostsMax: number; marksMax: number }`, `DEFAULT_MAPS = { layout: 'auto', hostsMax: 60, marksMax: 1000 }`, `MAPS_RANGES = { hostsMax: { min: 0, max: 200 }, marksMax: { min: 100, max: 20000 } }`
  - `type SizeClass = 'small' | 'medium' | 'large'`, `sizeClass(hosts: number, maps: Config['maps']): SizeClass`: small up to `hostsMax`, else large above `marksMax`, else medium. `useSizeClass(): SizeClass`, on the number of hosts of the snapshot. `isLarge` and `MARKS_MAX` go, and what O1 wrote with them reads these

- [ ] **Step 1: Write the failing tests.**

| `config.json` | Value | Warning |
|---|---|---|
| No `maps` | the three defaults | none |
| `{"maps":{"layout":"bars"}}` | `bars` | none |
| `"layout"` of `"dots"`, `"Racks"`, 3 or null | `auto` | "maps.layout must be auto, hosts, marks, racks or bars" |
| `hostsMax` of 0, 200, `"60"` | 0, 200, 60 | none |
| `hostsMax` of 201, -1, 2.5 | 60 | "maps.hostsMax must be a whole number from 0 to 200" |
| `marksMax` of 100, 20000 | the same | none |
| `marksMax` of 99, 20001 | 1000 | "maps.marksMax must be a whole number from 100 to 20000" |
| `{"maps":[]}` | the defaults | "maps must be an object" |
| `{"maps":{"max":5}}` | the defaults | "config.json has unknown keys (maps.max): they are ignored." |

| Hosts | `hostsMax`, `marksMax` | Size |
|---|---|---|
| 60, 61, 1000, 1001 | the defaults | small, medium, medium, large |
| 1 | 0, 1000 | medium |
| 150 | 200, 100 | small |
| 201 | 200, 100 | large |

  - The demo's admin has a section "Cluster map" in Settings, Pages: "Layout", and "A tile per host up to", "A mark per host up to", with their ranges. Saved, reset and refused as the other fields. A live site shows the three lines with no control. `ConfigFileCard` holds `maps`.
  - What a site sets moves the whole page: with `marksMax` 100, the tiles of the Overview at 488 hosts are three in a row between 640 and 1879 px, and its list puts the whole racks first.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/config.test.ts src/app src/data/clusterSize.test.ts src/pages/settings src/pages/Settings`. Expected: FAIL.
- [ ] **Step 3: Implement.** `maps.` goes to the Pages tab in `settingsTabs.ts`, beside `slurm.partitionsLayout`, whose way through the draft, `configOverrides.ts` and the read-only page it follows. No `BBUI_*` variable.
- [ ] **Step 4: Run** the same, then `./devctl run pnpm vitest run src/pages/overview`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(config): let a site say how its cluster map starts`.

### Task 10: the modes, and the choice that is kept

**Files:**
- Create: `src/app/keptChoice.ts`, `src/components/maps/mapModes.ts`, `src/components/maps/MapModes.tsx`
- Modify: `src/pages/slurm/partitionsLayout.ts` (it calls `keptChoice`; its key and what it stores do not change), `src/pages/profile/BrowserDataTab.tsx`
- Test: `src/app/keptChoice.test.ts`, `src/components/maps/mapModes.test.ts`, `src/components/maps/MapModes.test.tsx`, `src/pages/Profile.test.tsx`; `partitionsLayout.test.ts` passes unchanged

**Interfaces:**
- Consumes: Task 9, `knownFacts(hosts).has('rack')`
- Produces:
  - `readChoice(key: string, site: string): string | null`, `keepChoice(key: string, layout: string, site: string): void`, `dropChoice(key: string): void`. It stores `{ layout, site }`, as today; a storage that throws costs the choice and nothing else
  - `useKeptChoice<T extends string>(input: { key: string; site: string; offered: readonly T[]; start: T }): [T, (next: T) => void]`. The choice kept wins when `offered` has it. Choosing `start` drops it
  - `CHOICE_KEYS`, every key of the browser that Profile clears: `bbui.map.overview` and `bbui.map.slurm` here, those of S4, S5 and S6 with them, and `PARTITIONS_LAYOUT_KEY`. That constant moves to `keptChoice.ts` and `partitionsLayout.ts` exports it again: read from there, it would make a cycle of imports that throws
  - `type MapMode = 'hosts' | 'marks' | 'racks' | 'bars'`, `MODE_LABELS: Record<MapMode, string>`: Hosts, Marks, Racks, Bars
  - `offeredModes(hosts: number, hasRacks: boolean, maps: Config['maps'], place: 'overview' | 'slurm'): MapMode[]`, in the order above
  - `startMode(hosts: number, hasRacks: boolean, maps: Config['maps'], place: 'overview' | 'slurm'): MapMode`
  - `MapModes({ modes, value, onChange })`, a `SegmentedControl` named "Map view", nothing with a single mode

- [ ] **Step 1: Write the failing tests.** With the defaults:

| Hosts | Racks | Offered on the Overview | Start |
|---|---|---|---|
| 20, 60 | Yes | Hosts, Marks | Hosts |
| 61, 200 | Yes | Hosts, Marks, Racks, Bars | Marks |
| 61, 200 | No | Hosts, Marks, Bars | Marks |
| 201, 1000 | Yes | Marks, Racks, Bars | Marks |
| 201, 1000 | No | Marks, Bars | Marks |
| 1001 | Yes or no | Marks, Racks, Bars | Racks |

  On Slurm, Hosts is never offered, and 60 hosts start with Marks: a single mode, so no button.

| The site and the browser | The view at 488 hosts |
|---|---|
| `layout` of `bars` | Bars |
| `layout` of `hosts` | Marks: not offered here, so as `auto` |
| `layout` of `bars`, Marks chosen | Marks, after a reload too |
| Then the site writes `racks` | Racks |
| Racks chosen, then Marks, with `auto` | Marks, and the browser has no key any more |
| Racks chosen, then the cluster shrinks to 40 hosts, then grows back | Hosts, then Racks |
| `{"layout":"dots","site":…}` in the browser | Marks |
| `localStorage` that throws on write | The view changes; a reload gives Marks |

  - "Clear browser data" in Profile removes each key of `CHOICE_KEYS`, and still the alerts already notified. Its two sentences, which name "the Slurm partitions layout" today, say "the views chosen for the maps and the lists".
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/app/keptChoice.test.ts src/components/maps src/pages/slurm src/pages/Profile.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** `site` is the text of the three values, as `siteKey` writes its two.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): keep the view chosen for a map in the browser`.

### Task 11: the lines and the looks

**Files:**
- Create: `src/components/maps/zones.ts`, `src/components/maps/unitLook.ts`
- Modify: `src/components/mapLayers.ts` (`OUT_STATES`)
- Test: `src/components/maps/zones.test.ts`, `src/components/maps/unitLook.test.ts`

**Interfaces:**
- Consumes: `unitsOf`, `Unit` and `isWhole` of O1, `Host.island`, `cellState`, `unansweredState`, `STATE_STATUS`
- Produces:
  - `interface Zone { key: string; label: string; units: (Unit & { size: number })[]; hosts: number }`. `size` is all the hosts the inventory has in the rack, those the map leaves out too; for a slice, the number of its hosts
  - `zonesOf(hosts: readonly Host[], groups?: readonly string[]): { zones: Zone[]; marks: string[] }`. It takes every host, and `groups` narrows what it gives, not the sizes. `marks` are the function groups that keep one mark a host, in the order of `mapGroups`
  - `OUT_STATES: Record<Layer, readonly StateKey[]>`: `error` for `fed` and `sup`; `drain`, `down` for `slurm`; `off`, `error` for `power`; `error`, `warning` for `alerts`
  - `interface UnitLook { kind: 'whole' | 'some' | 'fine' | 'waiting'; state: StateKey | null; out: number; counts: Partial<Record<StateKey, number>> }`, `unitLook(unit: { hosts: readonly Host[]; size: number }, layer: Layer, snapshot: Snapshot, whole: number): UnitLook`. Whole and the 10 % are both counted against `size`
  - `unitWords(name: string, look: UnitLook, layer: Layer, nodes: number): string`, `nodes` being those the tile holds: "r202, 32 nodes, 32 error"; with no state to say, "r203, 32 nodes, all OK", or the word of the layer: "no alert", "all on", "none out"

- [ ] **Step 1: Write the failing tests** of `zonesOf`:

| Hosts | Lines, and what each holds |
|---|---|
| Racks r201 and r202 in Iceberg 2, r301 in Iceberg 3 | "Iceberg 2": r201, r202; "Iceberg 3": r301 |
| Racks and no island, `fn_compute` | "fn_compute" |
| Iceberg 2 with c[001-100], Iceberg 3 with c[101-200], no rack | "Iceberg 2": …, `c[097-100]`; "Iceberg 3": `c[101-132]`, … |
| Iceberg 10 and Iceberg 9 | Iceberg 9 first |
| r05 with 20 hosts in Iceberg 3 and 12 in Iceberg 2 | r05 whole in "Iceberg 2", with 32 nodes |
| Iceberg 2 with r201, and c[400-410] with no rack | r201, then `c[400-410]` |
| g[001-028] with no rack and no island, beside the islands | A line "fn_gpu" after them |
| Iceberg 1 with `mg[1-8]` and `io[01-88]`, which Slurm does not know | No line; `fn_storage` and `fn_management` in `marks` |
| Iceberg 2 with r201 and `mg2`, which Slurm does not know | "Iceberg 2" counts 32 nodes; `fn_management` in `marks` |
| `fn_storage` of 200 hosts, then of 201, out of Slurm | In `marks`; then on a line |
| No host known to Slurm, 488 hosts | `fn_compute` on a line; the groups of 200 or fewer in `marks` |
| `fn_bigmem` of 64 Slurm nodes | On a line, whatever its size |

  Then of `unitLook`, at 75 %, on a rack of 100 hosts unless it says so:

| Hosts of the rack | Layer | Look |
|---|---|---|
| 76 in error | fed | whole, error |
| 75 in error | fed | some, 75 out |
| 40 drained and 36 down | slurm | whole, drain |
| 38 drained and 38 down | slurm | whole, down: the worst of two that tie |
| 2 Slurm nodes, both down, in a rack of 32 hosts: `size` is 32 | slurm | fine, 2 out: 6 %, and not whole, as in the list, which gives it no row of a rack |
| 76 in maintenance | fed | whole, maintenance, 0 out |
| 60 in maintenance | fed | fine, 0 out |
| 10 in error | fed | some, 10 out |
| 9 in error | fed | fine, 9 out |
| 10 hosts, one in error | fed | fine, 1 out |
| 10 hosts, two in error | fed | some, 2 out |
| 1 host, in error | fed | fine, 1 out: a rack of one host is never whole |
| 32 hosts, 1 down and 31 drained by on_fail and silent | slurm | whole, down: `isNodeDown` of O1 decides, not the state alone |
| The same 32, in maintenance | slurm | whole, drain |
| 80 resuming | slurm | whole, resuming, 0 out |
| Supervision never answered | sup | waiting |
| Alertmanager never answered | alerts | waiting |
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/maps`. Expected: FAIL.
- [ ] **Step 3: Implement.** `zonesOf` keeps the sizes and the zones of every group by the array of hosts, in a `WeakMap`, and under it what `groups` narrows, by the array of the groups, as `alertState` does. An error under maintenance counts as maintenance, as on the marks.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): cut the cluster map in racks and islands`.

### Task 12: Racks and Bars

**Files:**
- Create: `src/components/maps/RackMap.tsx`, `src/components/maps/RackBars.tsx`
- Test: beside them, and `tests/e2e/axe.spec.ts` in Task 15

**Interfaces:**
- Consumes: Task 11, `ClusterMap` with its `groups` for `marks`, `StateMark`, `lookOf`, `NodeStateBar`, `countText`
- Produces: `RackMap({ layer, groups?, picked?, onUnit })` and `RackBars({ layer, groups?, onUnit })`, with `onUnit(unit: Unit): void`, `picked: ReadonlySet<string>` of host names, `groups` as `ClusterMap` takes it

- [ ] **Step 1: Write the failing tests.**
  - A line is a group named by its label, "Iceberg 2", and under it "1 280 nodes, 40 out"; "1 280 nodes" when none is out.
  - A tile is a button named "r202, 32 nodes, 32 error", with the same text on hover and on focus.
  - The looks: a whole rack has the `StateMark` of its state; a rack at 10 % its number on the `warning` color; the others the color of the layer's good state, with their number when it is not 0; a layer that waits a gray disc and "No data yet".
  - The legend: "Rack with no node out", "nodes out", "10 % out or more", then "Whole rack:" and each state that is not a good one, in the layer's words. With no rack at all it says "Slice of 32 names".
  - Tab enters a line on its first tile, or on the one left last; Left and Right move inside, Home and End go to its ends, Tab leaves it. Down goes to the tile under it when the line wraps.
  - `picked` with every host of a rack: its tile is pressed. With a part of them: it is not.
  - Under the lines, the marks of `marks`, with their own legend.
  - Bars: a line per zone and one per function group of `marks`; the counts in words, "40 error, 26 maintenance", or "all OK"; its whole racks as buttons, "rack r202, whole"; a slice reads "c[1313-1344], whole".
  - A tick that changes no state draws no tile again.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/maps`. Expected: FAIL.
- [ ] **Step 3: Implement.** One selector gives the zones, the looks and the words, through `unchanged`. The grid of a line has 40 columns from 1880 px of the window (`split`) or with the card alone on its row, 12 on a phone, and between them as many of 24 px as fit. The number is `text-xs` on every tile, and reads on each preset: `Shapes only` has the number and no color.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): draw a tile per rack, and a bar per island`.

### Task 13: a tile per host

**Files:**
- Create: `src/components/maps/HostTiles.tsx`, `src/data/hostNow.ts`
- Modify: `src/data/jobsOnHosts.ts` (`jobsByHost`, beside `jobsOnHosts`), `src/data/checks.ts` (`checkTitle`, moved from `src/pages/operations/issues.ts` as it is, and `checksOfReason`), `src/data/production.ts`
- Test: `src/components/maps/HostTiles.test.tsx`, `src/data/{hostNow,jobsOnHosts,checks}.test.ts`; `production.test.ts` passes unchanged

**Interfaces:**
- Consumes: `knownJobs`, `expand`, `slurmReasonParts` of `src/data/production.ts`, `Host.failed`, `cellState`, `stateLabel`
- Produces:
  - `jobsByHost(running: readonly SlurmJob[]): ReadonlyMap<string, SlurmJob[]>`, the newest start first as `createJobsOn` of the host page; a node set that does not read is skipped. One walk of the jobs, where `createJobsOn` would walk them once a host
  - `hostNow(host: Host, jobs: readonly SlurmJob[] | null): string`: why it is out, else what it does
  - `HostTiles({ layer, groups?, picked?, onHostClick? })`

- [ ] **Step 1: Write the failing tests** of `hostNow`:

| Host | Text |
|---|---|
| Drained, "[jdoe] DIMM B2 swap" | "DIMM B2 swap" |
| Down, no reason | "Not responding" when `notResponding`, else "" |
| In error on `ssh_check_dmesg_errors`, not drained | "Kernel errors (dmesg)": `checkTitle` of the first of `failed` |
| Drained, "supervision: ssh_check_dmesg_errors" | The same words: `checksOfReason` of `src/data/checks.ts`, new here, splits "a, b" as `checksOfError` splits "Failed: a, b". `src/data/production.ts`, which does it by hand, calls it |
| In maintenance, with a reason from Slurm | that reason |
| In production, one job `train_llm` | "train_llm" |
| Three jobs | "3 jobs" |
| None | "no job" |
| Jobs not known, or a host out of Slurm that is fine | "" |

  Of the tiles, at 20 hosts:
  - Each has the name, the mark and the word of its state on the layer, and the text of `hostNow`, cut, with the whole as title. Its accessible name says the three.
  - They are links to the page of the host for who may read, by function group, "fn_compute, 12 hosts".
  - A viewer: the name and the state alone, and a click says that host pages need the operator level, as on the marks.
  - With `onHostClick`, they are buttons, and `picked` presses them.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/maps src/data src/pages/operations`. Expected: FAIL.
- [ ] **Step 3: Implement,** in a grid of tiles of 168 px at least, one column under 360 px.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): draw a tile per host in a small cluster`.

### Task 14: the opened rack

**Files:**
- Create: `src/components/maps/RackPanel.tsx`
- Test: `src/components/maps/RackPanel.test.tsx`

**Interfaces:**
- Consumes: `Drawer`, `NodeSet`, `NodeStateBar`, `StateMark`, `useOperations('today', 'cause', { watch: false })`, `titleOf` of `src/pages/operations/rows.ts`, `menuItems`, `NodeActionDialogs`, `pageOf` of `src/components/table/pageOf.ts` (#463)
- Produces: `RackPanel({ unit, layer, onClose })`

- [ ] **Step 1: Write the failing tests.**
  - The title is "Rack r202"; for a slice, "c[1313-1344]". Under it "c[0033-0064], 32 nodes, fn_compute".
  - The bar of the layer, then a tile per node with its mark, named "c0033, Error", a link to its page. For a viewer, no link.
  - "What is wrong": each row of Now with a node of the rack, its chip, its title and how many of these nodes: "Node down, 32 nodes". Two rows for a rack with two causes. None: "Nothing is wrong on these nodes."
  - A viewer reads "Slurm: drained, 2 nodes", with no reason, no note and no name.
  - See in Hosts goes to `/hosts?nodes=` and the set. "Drain…" and "Start maintenance…" open the dialogs of today on the nodes of the rack; an item that acts on none of them is disabled, with why. A viewer has See in Hosts alone. A pack that is not installed has no button.
  - Closed, by Escape too, the focus goes back to the tile. The dialog closed, it goes back to its button.
  - A node that recovers while the panel is open changes there. A cluster that no longer has the rack closes it.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/maps/RackPanel.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** The panel holds the names of the hosts, not the hosts, and reads them from the snapshot. The dialogs are `NodeActionDialogs` with the items of `menuItems`, as the palette opens them. It calls `useOperations` itself, which runs only while a rack is open: the Slurm page has no `NowDataProvider`. The shell already imports from `src/pages/operations/`, and nothing there imports `src/components/maps/`, so there is no cycle.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): open a rack from the map`.

### Task 15: the two pages, the browser, the wiki

**Files:**
- Create: `src/components/maps/MapView.tsx`, `tests/e2e/sizes.spec.ts`
- Modify: `src/pages/overview/MapCard.tsx`, `src/pages/Slurm.tsx`, `src/pages/slurm/nodeForm.ts` (`toggleNodes`), `tests/e2e/axe.spec.ts`, `tests/pictures/pictures.spec.ts`, `wiki/use/index.md`, `wiki/configure/look.md`, `wiki/develop/cosmos.md`
- Test: `src/pages/Overview.test.tsx`, `src/pages/Slurm.test.tsx`, `src/pages/slurm/nodeForm.test.ts`

**Interfaces:**
- Consumes: Tasks 9 to 14, `openAtSize` of S1c, `toggleNode` of `nodeForm.ts`
- Produces:
  - `MapView({ mode, layer, groups?, picked?, onHostClick?, onNodes? })`: the component of the mode. With no `onNodes`, a tile of a rack opens `RackPanel`; with it, it hands over the names. `ClusterMap` shows no picked host, today as after
  - `toggleNodes(input: string, names: readonly string[]): string`: the names leave the set when it holds them all, else they join it. `toggleNode` calls it

- [ ] **Step 1: Write the failing tests.**
  - The card is "Cluster map", and "Hosts" in the mode Hosts. The button of the modes is beside the one of the layers; on a phone, one above the other.
  - The line under the title follows the mode: "One tile per rack. A click opens its nodes", "One bar per island. A click on a rack opens its nodes". With no rack: "One tile per 32 names".
  - Slurm, for an operator: a click on r202 puts `c[0033-0064]` in the form and presses its tile, a second one takes it out; a set typed by hand that holds the rack presses it too. For who cannot act there is no form: the panel opens.
  - `toggleNodes('c[001-040]', c[033-064])` is `c[001-064]`; again, `c[001-032]`. A text that does not parse is replaced by the rack.
  - In `sizes.spec.ts`, one page for the tests at 10,000, in a `describe.serial`:
    - At 2560x1440 the tiles, the list and the map of the Overview end inside the window, and "Rack r202 is down" is the first row of the list. `main` itself scrolls by 17 px with the tiles of O4a, by calculation, and does not with a compact look.
    - With the keyboard alone: Tab to the line "Iceberg 2", Right, Enter: the panel "Rack r202" opens; Escape gives the focus back to the tile.
    - Bars, then a reload, then Large again: Bars still.
    - On Slurm, a click on r202 fills the form.
    - `scrollWidths(page, 390)` is empty at 390 px, on the Overview and on Slurm.
  - At 20 hosts, on a page of its own: the 20 names are on the Overview at 1440x900, with no hover, in the order of the inventory; one of them has the name of its job.
  - axe on the Overview and on Slurm, at Small and at Large, dark and light.
- [ ] **Step 2: Run** `make test-e2e`. Expected: these FAIL.
- [ ] **Step 3: Implement.** The large cluster takes one of the workers for some seconds: the file has its own timeout. The test at 2560x1440 does not say that `main` does not scroll: O4 of the Overview says what holds there.
- [ ] **Step 4: Write the wiki.** In `use/index.md`, what each view of the map shows, with a picture at 20 hosts and one at 10,000, taken by `pictures.spec.ts` with `openAtSize`. In `configure/look.md`, the three keys and the five rules of "What is kept" in plain words. In `develop/cosmos.md`, the tile of a rack among what BBUI has and Cosmos has not.
- [ ] **Step 5: Run** `make check`, `make docs`, `make docs-pictures`, `make test-e2e`, `make test-e2e-image`, `make lab-test`. Expected: PASS. `make test-screens` finds the button on the two maps at 488 hosts, and no other pixel.
- [ ] **Step 6: Compare** with `ov-big-A` and `ov-big-B-1440`, `ov-big-noracks`, `ov-small-B`, `rack-open` and the map of `sl-big-A`. The names of the lines are "Iceberg 2" where the mockup has "Island 2".
- [ ] **Step 7: Commit** `feat(app): let the map follow the size of the cluster`, then open the pull request, "Refs #438".

---

## S4: Slurm above 1,000 hosts

| File | Change |
|---|---|
| `src/pages/slurm/reasons.ts` (new) | the rows by reason |
| `src/pages/slurm/ByReason.tsx` (new), `OutOfProduction.tsx` | the second mode of the card |
| `src/pages/slurm/Partitions.tsx` | the search, the order, two columns |
| `src/pages/slurm/WhyWaiting.tsx` (new) | why jobs wait |

Review Focus of S4:

1. **Picking two reasons, one after the other:** the second replaces the first, as the form says, and the button of the first is not pressed any more. Task 16.
2. **A rack that is down with two reasons:** one row for the rack, not two halves of it. Task 16.
3. **A row whose nodes all come back while it is open or has the focus:** the focus goes to the heading. Task 16.
4. **Pending jobs with no reason, or a reason of 200 characters.** Task 17.
5. **A site without slurmrestd:** no card for the waiting jobs, and no column that would be all dashes. Task 17.

### Task 16: one row per reason

**Files:**
- Create: `src/pages/slurm/reasons.ts`, `src/pages/slurm/ByReason.tsx`
- Modify: `src/pages/slurm/OutOfProduction.tsx`, `src/pages/Slurm.tsx`, `src/config.ts` and the settings files of Task 9 (`slurm.outOfProduction`: `auto`, `node`, `reason`), `src/app/keptChoice.ts` (`bbui.slurm.outOfProduction`)
- Test: `src/pages/slurm/reasons.test.ts`, `src/pages/slurm/ByReason.test.tsx`, `src/pages/Slurm.test.tsx`, `src/config.test.ts`, `src/pages/Settings{,.live}.test.tsx` for the new line, `src/pages/slurm/partitionsLayout.test.ts` and `src/app/configOverrides.test.ts` (their `Config['slurm']` written in full)

**Interfaces:**
- Consumes: `slurmReasonParts`, which already takes Supervision's name out of a reason, `checkTitle` and `checksOfReason` of `src/data/checks.ts`, `isNodeDown`, `isWhole`, `unitsOf`, `CountedSet`, `isLongSet`, `useKeptChoice`, `useSizeClass`
- Produces: `interface ReasonRow { key: string; state: 'down' | 'drain'; reason: string; rack: string | null; by: string[]; hosts: string[]; newest: number | null; oldest: number | null }`, `reasonRows(hosts: readonly Host[], whole: number): ReasonRow[]`

- [ ] **Step 1: Write the failing tests** of `reasonRows`:

| Nodes | Rows |
|---|---|
| c001 "[jdoe] DIMM swap", c002 "[alice] DIMM swap", both drained | One: "DIMM swap", by alice and jdoe, 2 nodes |
| The same reason, one drained and one down | Two |
| r05, 25 of 32 down, "Not responding", and c200 down for the same | "Not responding" on r05 with its 25, `rack` "r05"; "Not responding" on c200 |
| r05, 24 of 32 down | One row, no `rack` |
| r05 all down, 20 "Not responding" and 12 "disk" | One row on r05, "Not responding", the most frequent |
| "supervision: ssh_check_dmesg_errors" on 11 nodes | "Kernel errors (dmesg)", by Supervision |
| Two failed probes in two orders | One row |
| No reason | reason "", by Slurm |
| "[jdoe] DIMM swap", drained, `notResponding` | "DIMM swap", by jdoe: `normalize/` has taken Slurm's " : Not responding" out |

  Down first, then the most nodes, then by reason. `newest` and `oldest` leave out the nodes with no date.
  - In the card, at 10,000: the columns State, Nodes, Reason, Where, By, Newest, Oldest, then Pick. Where is `NodeSet` for a short set and `CountedSet` for a long one. "409 nodes, by reason. Open a line for its nodes, or pick them for the form."
  - A row opens on its nodes, each a link. Pick puts them in the form in place of what it held, and reads "Picked"; again, it empties the form. Who cannot act has no Pick, and reads the rest.
  - The button "By node", "By reason" in the header. By node starts up to 1,000 hosts, by reason above; the choice is kept.
  - On a phone, a card: "Not responding", "Down · 58 nodes in 53 racks · 41 min".
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/slurm src/pages/Slurm.test.tsx src/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The words of a failed probe are those of Now: `checkTitle`, which Task 13 moved to `src/data/checks.ts`. A node drained by on_fail that no longer answers is down, by `isNodeDown`, as in Compute. The refused value of the key says "slurm.outOfProduction must be auto, node or reason".
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(slurm): list the nodes out of production by reason`.

### Task 17: the partitions, why jobs wait, the pull request

**Files:**
- Create: `src/pages/slurm/WhyWaiting.tsx`, `src/pages/slurm/waiting.ts`
- Modify: `src/pages/slurm/Kpis.tsx`, `src/pages/slurm/{Partitions.tsx,partitions.ts}`, `src/pages/Slurm.tsx`, `tests/e2e/{sizes,slurm,axe}.spec.ts`, `wiki/use/index.md`, `wiki/configure/look.md`
- Test: `src/pages/slurm/partitions.test.ts`, `src/pages/slurm/waiting.test.ts`, `src/pages/Slurm.test.tsx`

**Interfaces:**
- Consumes: `knownJobs`, `useHasTool('slurmrestd')`, `useSizeClass`, `countText`
- Produces:
  - `outShare(row: PartitionRow): number`, drained and down over all; `partitionRows` keeps its order by name
  - `waitingBy(pending: readonly SlurmJob[], of: 'reason' | 'partition' | 'user'): { first: { name: string; jobs: number }[]; more: number }`, the six with the most jobs, then by name
  - `WhyWaiting()`

- [ ] **Step 1: Write the failing tests.**
  - 20 partitions: no search. 21: a search on the name, at every size.
  - Above 1,000 hosts, the table alone, with no switch to cards; the largest `outShare` first, by name when equal; Allocated, Mixed and Unknown go, and the columns are Partition, States, Nodes, Idle, Drained, Down, "Out" as "8.3 %", and "Jobs waiting" where the site has slurmrestd. "31 partitions, those with the most nodes out first. A node can be in several." Up to 1,000, the columns and the order of today.
  - A job submitted to two partitions, "cpu,gpu", counts in both.
  - `waitingBy`: 8 users give six and `more` 2; a job with no reason counts under "None"; a reason of 200 characters is cut, whole in its title.
  - "Why jobs wait", "2 398 pending", then "By reason", "By partition" and "By user". It is there above 1,000 hosts, with slurmrestd. No job waits: "No pending job". slurmrestd silent: why, as Jobs says it.
  - The order of the page above 1,000: the numbers, the map beside the form, Out of production, Partitions, Why jobs wait, Jobs, the last actions. Up to there, as today.
  - The numbers read "9 447 / 9 856": `src/pages/slurm/Kpis.tsx` writes them with no separator today.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/slurm src/pages/Slurm.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** `JOB_FIELDS` already keeps `partition` and `state_reason`, so the relay opens nothing more. slurmrestd writes the partitions of a pending job in one text, "cpu,gpu".
- [ ] **Step 4: Write the browser test,** on the page at 10,000 of `sizes.spec.ts`: Pick on "Not responding" of r202, then the form holds `c[0033-0064]`; the search finds one partition; axe finds nothing on the page.
- [ ] **Step 5: Run** `make check`, `make docs`, `make docs-pictures`, `make test-e2e`, `make test-e2e-image`, `make lab-test`. Expected: PASS. `make test-screens` finds the button of Out of production at 488 hosts, and nothing else.
- [ ] **Step 6: Compare** with `sl-big-A`, `sl-big-A-1440` and `sl-pick`.
- [ ] **Step 7: Commit** `feat(slurm): find a partition among many, and say why jobs wait`, then open the pull request, "Refs #438".

---

## S5: Slurm up to 60 hosts

Review Focus of S5:

1. **A drain sent from the table:** the row says Drained at the next read, and the button becomes Resume under the focus. Task 18.
2. **A node with three jobs of two users** in one cell. Task 18.
3. **A cluster that grows from 200 to 201 hosts with Tiles chosen:** the map, and Tiles again if it shrinks. Task 19.
4. **An operator who cannot act, on a live site:** no Drain, no Resume, no form; the jobs, the users and the reasons are there. Task 18.
5. **A small site whose Slurm has gone quiet:** no node is said in production from old data. Task 18.

### Task 18: a row per node

**Files:**
- Create: `src/pages/slurm/NodesTable.tsx`, `src/pages/slurm/useResume.ts`
- Modify: `src/pages/slurm/OutOfProduction.tsx`
- Test: `src/pages/slurm/NodesTable.test.tsx`

**Interfaces:**
- Consumes: `jobsByHost` of Task 13, `slurmCellState`, `SlurmStateBadge`, `Moment`, `Duration`, `Cut`, `menuItems`, `NodeActionDialogs`, `useRunAction`, `DIRECT_ASKS`; the `resume` callback of `OutOfProduction.tsx` and the effect that keeps the focus, moved to `useResume.ts`, which both read
- Produces: `NodesTable()`

- [ ] **Step 1: Write the failing tests.**
  - The columns Node, State, Partitions, Jobs, Reason, Since, For, and the action. Every Slurm node is there, with no pages; the hosts Slurm does not know are not.
  - Jobs: "train_llm (cnguyen)"; three: "wrf_run (bmartin), nemo_ocean (emoreau) and 1 more", all of them in the title. No slurmrestd: no such column.
  - Drain… on a node in production opens the dialog of today, which asks for the reason; Resume on one that is drained or down acts at once, as in Out of production. After a Resume the focus stays on the button of the row.
  - Who cannot act: every column but the action.
  - Slurm never answered: why. Slurm stale: "Slurm data is stale" above the rows, whose states read "Unknown or old data".
  - On a phone, a card: "c03 Drained" and the button, then "3 h · Kernel errors (dmesg)", or the job.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/slurm`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(slurm): list each node of a small cluster with its jobs`.

### Task 19: the three modes, the pull request

**Files:**
- Modify: `src/pages/Slurm.tsx`, `src/config.ts` and the settings files of Task 9 (`slurm.nodesLayout`: `auto`, `table`, `tiles`, `map`), `src/app/keptChoice.ts` (`bbui.slurm.nodes`), `tests/e2e/{sizes,axe}.spec.ts`, `tests/pictures/pictures.spec.ts`, `wiki/use/index.md`, `wiki/configure/look.md`
- Test: `src/pages/Slurm.test.tsx`, `src/config.test.ts`, `src/pages/Settings{,.live}.test.tsx`, `src/pages/slurm/partitionsLayout.test.ts`, `src/app/configOverrides.test.ts`

**Interfaces:**
- Consumes: Tasks 10, 13 and 18
- Produces: `offeredNodes(hosts: number): ('table' | 'tiles' | 'map')[]`: the three up to 200 hosts, `map` alone above

- [ ] **Step 1: Write the failing tests.**

| Hosts | `slurm.nodesLayout` | Start | Button |
|---|---|---|---|
| 20, 60 | `auto` | Table | Table, Tiles, Map |
| 61, 200 | `auto` | Map | The same |
| 201 | `auto`, or `table` | Map | None |
| 20 | `map` | Map | The same |

  - Table: no Partitions, no map, no form, no Out of production. Tiles: `HostTiles` on the layer of Slurm beside the form; a click presses the tile and fills the form, a second one empties it. For who cannot act, no form: the tiles take the width, and each is a link to its host. Map: the page of today, whole.
  - The button is in the header of the page. The numbers, Jobs and the last actions are the same in the three.
  - `"nodesLayout": "cards"`: "slurm.nodesLayout must be auto, table, tiles or map".
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/Slurm.test.tsx src/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Write the browser test,** at 20 hosts: Drain… on `c05` with a reason, and its row says Drained; Tiles, a reload, Small again: Tiles still. axe on the three modes.
- [ ] **Step 5: Run** the checks of Task 17, Step 5. Expected: PASS, and no pixel that differs at 488 hosts.
- [ ] **Step 6: Compare** with `sl-small-A` and `sl-small-B`.
- [ ] **Step 7: Commit** `feat(slurm): give a small cluster one table`, then open the pull request, "Refs #438".

---

## S6: Alerts

It waits on S3 for the kept choice and the keys, where the spec says S2 alone. It touches no file of S4 and S5 but `src/config.ts`, the settings and `keptChoice.ts`: the second to merge takes the first.

Review Focus of S6:

1. **The shortcuts j, k, x, s and Shift+S** work in a group of 90 alerts as in one of 3. Task 20.
2. **A link to `?alert=` whose alert is on page 4 of a closed group:** the drawer opens, and closing it gives the focus to the header of the group when the row is not drawn. Task 20.
3. **A silence on a rack where some alerts are silenced already,** or when Alertmanager refuses it. Task 20.
4. **An alert whose `rack` label is not the rack of its host:** the host decides which rack is whole, the label is still what the filter reads. Task 20.
5. **By cause, an alert of a host in maintenance, or of one in no row:** it is there once. Task 21.

### Task 20: groups that follow the number of their alerts

**Files:**
- Create: `src/pages/alerts/groupLines.ts`, `src/pages/alerts/AlertRows.tsx` (`GroupRows`, moved, and the table)
- Modify: `src/pages/alerts/AlertGroups.tsx`, `src/components/actions/{SilenceDialog,NodeActionDialogs}.tsx` (`hours?: number`)
- Test: `src/pages/alerts/groupLines.test.ts`, `src/pages/Alerts.test.tsx`, `src/components/actions/SilenceDialog.test.tsx`

**Interfaces:**
- Consumes: `isWhole`, `rackOf` and `rackWords` of `src/data/rackWords.ts`, `CountedSet`, `menuItems` and `NodeActionDialogs` for the silence, `SILENCE_HOURS`
- Produces:
  - `OPEN_MAX = 10`
  - `interface GroupLines { racks: { rack: string; hosts: string[]; alerts: Alert[] }[]; others: Alert[] }`, `groupLines(alerts: Alert[], hosts: readonly Host[], whole: number): GroupLines`: a rack is there when more than `whole` percent of its hosts, and two at least, have an alert of the group
  - `NodeActionDialogs` and `SilenceDialog` take `hours?: number`: the length the dialog opens on, before "Until the maintenance ends", offered among the others when it is not one of them. The dialog has 1, 4, 12, 24 and 48 h today, and no 2; opened from anywhere else, it does not change
  - `insideText(lines: GroupLines, racks: ReadonlyMap<string, string | null>): string`

- [ ] **Step 1: Write the failing tests** of `insideText`:

| The group | Text |
|---|---|
| r202 whole, and 59 hosts of 53 racks | "whole rack r202 (32), and 59 other hosts in 53 racks" |
| r202 and r203 whole, none else | "whole racks r202 (32), r203 (32)" |
| Five whole racks | "whole racks r202 (32), r203 (32), r204 (32) and 2 more" |
| 12 hosts of 11 racks | "12 hosts in 11 racks" |
| 12 hosts with no rack | "12 hosts" |
| r202 whole, one alert with no host | "whole rack r202 (32), and 1 alert about no host" |

  - 10 alerts: the group as today, the first one open. 11: closed, the first one too, and a press on it stays through the next answers.
  - Open, 91 alerts: "Rack r202" with its set and one button, "Silence rack r202 2 h"; then a table of ten rows a page: Host, Summary, State, Rack, For, "Silence 2 h". A row opens the drawer.
  - The button of the rack opens the silence dialog on the 32 hosts, the alert's name as its first scope and 2 h as its length. It asks a comment and, above 16 nodes, the count, as everywhere. Confirmed, the state of the 32 follows.
  - Who cannot silence has no button, and reads the same lines: a viewer, and an operator on a live site.
  - A whole rack of 8 hosts in a group of 8: rows as today.
  - j from the header of the group goes to the first row of the table, and x folds it.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/alerts src/pages/Alerts.test.tsx src/components/actions`. Expected: FAIL.
- [ ] **Step 3: Implement.** The summary cell of the table holds the button with `data-alert-fp`, so that the focus rules and the shortcuts find it; `focusedRow` looks for the row of a table as it looks for `li[data-row]`. The badges `rack=` of the header go for a group above 10: its text says the racks.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(alerts): fold a storm, and silence a rack at once`.

### Task 21: by cause, the pull request

**Files:**
- Create: `src/pages/alerts/causes.ts`, `src/pages/alerts/ByCause.tsx`
- Modify: `src/pages/alerts/AlertsTab.tsx`, `src/config.ts` and the settings files of Task 9 (`alerts.groupBy`: `name`, `cause`), `src/pages/settings/settingsTabs.ts` (`alerts.` opens Pages, not General), `src/app/keptChoice.ts` (`bbui.alerts.groupBy`), `tests/e2e/{sizes,axe}.spec.ts`, `tests/pictures/pictures.spec.ts`, `wiki/use/index.md`, `wiki/configure/look.md`
- Test: `src/pages/alerts/causes.test.ts`, `src/pages/Alerts.test.tsx`, `src/config.test.ts`, `src/pages/Settings{,.live}.test.tsx`

**Interfaces:**
- Consumes: `useOperations('today', 'cause', { watch: false })`, `titleOf`, `Row`, `AlertRows`
- Produces: `interface Cause { key: string; row: Row | null; severity: Alert['severity']; alerts: Alert[] }`, `causesOf(alerts: Alert[], rows: readonly Row[]): Cause[]`: the rows in their order in Now without those of `back`, and last the one with `row` null

- [ ] **Step 1: Write the failing tests.**
  - r202 down, with 32 NodeDown, 32 BlueBanquiseHostError and 32 NodeBMCUnreachable: "Rack r202 is down", 96 alerts, "BlueBanquiseHostError (32), NodeBMCUnreachable (32), NodeDown (32)".
  - Each alert is there once: the sum of the causes is the number of alerts. Now puts a host in one item at most.
  - An alert with no host, and one of a host with no row: "No cause known", last.
  - The filters hold: with Critical alone, the causes with a critical alert, and their critical alerts. With `rack=r202`, one cause.
  - A viewer reads "Slurm: drained", not the reason.
  - The packs not read yet: the alerts by cause wait, with why, and By name still works.
  - The button "By name", "By cause" beside the filters; the choice is kept. A saved filter of the page opens on the view of who reads it.
  - `"groupBy": "rack"`: "alerts.groupBy must be name or cause".
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/pages/alerts src/pages/Alerts.test.tsx src/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `useOperations` is called by `ByCause` alone, so that By name asks nothing more.
- [ ] **Step 4: Write the browser test,** on the page at 10,000: Alerts has no scroll of `main` at 2560x1440 by name; NodeDown opens with x; the silence of r202 closes the rack's line; By cause has "Rack r202 is down" first. axe on both.
- [ ] **Step 5: Run** the checks of Task 17, Step 5. Expected: PASS. At 488 hosts `make test-screens` finds the button and nothing else: no group has more than 10 alerts on an ordinary day.
- [ ] **Step 6: Compare** with `al-big-A` and `al-big-B`.
- [ ] **Step 7: Commit** `feat(alerts): group the alerts by cause`, then open the pull request, "Refs #438".

---

## S7: the sidebar, the Racks tab, the rack in Logs and in the search

It waits on O1, which gives `Host.island` and the size, and on S1c. It touches no file of S3 to S6 but the browser tests, the pictures and the wiki.

Review Focus of S7:

1. **A viewer above 1,000 hosts:** the three lines open the list of hosts, which they may read. Task 22.
2. **A rack picked in Logs, then renamed or gone from the inventory:** the filter shows its name and finds no host, and Loki is not asked. Task 23.
3. **A rack and a group that share no host:** no question to Loki. Task 23.
4. **A site with 330 racks in the list of Logs:** the list is in natural order. Task 23.
5. **"r05" typed in the search where a host is called r05n1:** Enter opens the first of the list, a host as today: cmdk ranks an exact value above a prefix, so a rack's `value` is not its bare name. Task 23.

### Task 22: the sidebar and the Racks tab

**Files:**
- Create: `src/pages/hosts/RacksTab.tsx`, `src/pages/hosts/rackRows.ts`
- Modify: `src/app/WatchList.tsx`, `src/pages/Hosts.tsx`
- Test: `src/app/WatchList.test.tsx`, `src/pages/hosts/rackRows.test.ts`, `src/pages/Hosts.test.tsx`

**Interfaces:**
- Consumes: `unitsOf`, `useSizeClass` or `isLarge`, whichever `main` has, `statesParam`, `NodeStateBar`, `pageOf`
- Produces: `interface RackRow { rack: string; island: string | null; hosts: string[]; counts: Partial<Record<PackState, number>>; notOk: number }`, `rackRows(hosts: readonly Host[]): RackRow[]`: the largest share not OK first, then the natural order of the names

- [ ] **Step 1: Write the failing tests.**
  - 1,001 hosts: "Error 127", "Unknown 35", "Maintenance 318", links to `/hosts?state=error` and so on, with the total on the title. A state with none has no line. Every host OK: no section, as today. While a pack is waited for: Error and Maintenance alone, or "No host data yet". In the collapsed sidebar the names of the lines say the state and the count. 1,000 hosts: the list of today.
  - `rackRows`: a rack in two islands is one row, with the first island. A host with no rack is in none.
  - Hosts has the tabs Hosts, Racks and Groups; Racks where a host has a rack. A site with racks and no probe groups has Hosts and Racks, and so has a viewer. A site with neither has no tabs. `?tab=racks` with no rack is Hosts, and `?tab=groups` for a viewer too: today one flag, `tabbed`, says it for both tabs. A link that counts hosts opens the table from its first page when it comes from Racks, as it does from Groups.
  - The columns Rack, Island (left out when no host has one), Hosts, States, Error, Maintenance, Unknown, "Not OK" as "32 / 32"; a search on the rack and the island. A row opens `/hosts?nodes=` and its set. "Add a probe" stays over Groups.
  - The search, the sort and the page of Racks stay when another tab was shown, as those of Groups.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/app/WatchList.test.tsx src/pages/hosts src/pages/Hosts.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** A table of 330 rows has pages of 50, as Hosts.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(hosts): list the racks, and count the watch list of a large cluster`.

### Task 23: Logs, the search, the pull request

**Files:**
- Modify: `src/data/{logQuery,logql}.ts`, `src/pages/logs/{filterParams.ts,LogFilters.tsx,lines.ts}`, `src/pages/Logs.tsx`, `src/live/{loki,index}.ts`, `src/sim/{query,index}.ts`, `src/app/Palette.tsx`, `tests/e2e/{sizes,hosts}.spec.ts`, `tests/pictures/pictures.spec.ts`, `wiki/use/index.md`
- Test: `src/data/{logQuery,logql}.test.ts`, `src/pages/logs/filterParams.test.ts`, `src/pages/Logs.test.tsx`, `src/live/loki.test.ts`, `src/app/Palette.test.tsx`. The queries and maps written in full take the rack: `src/live/index.test.ts`, `src/sim/{index,previous}.test.ts`, `src/pages/logs/useLogs.test.tsx`, `src/pages/host/OverviewLeft.test.tsx`, `lab/tests/logs.test.ts`

**Interfaces:**
- Produces:
  - `LogQuery.rack: string`, '' for no filter, and `LogFilter` with it; the parameter `rack` in the address and in a saved filter
  - `interface HostsOf { group(name: string): readonly string[]; rack(name: string): readonly string[] }` in place of the function `HostsOf`. `linesOfHost` has no rack, and `hostQuery` gives two empty lists
  - `compileLogQuery(q: LogFilter, placeOf: ReadonlyMap<string, { group: string; rack: string | null }>)`

- [ ] **Step 1: Write the failing tests.**

| Filter | The question to Loki |
|---|---|
| Rack r05 | `host=~"c129|…|c160"`, on the label of the site for the host |
| Rack r05, group `fn_compute`, the site has a label for the group | the label of the group, and the names of the rack |
| Rack r05, hosts `c13` | c130 to c139 |
| Rack r05, group `fn_gpu`, no label for the group | None, and "No line" |
| A rack nobody has | None |

  - "Rack" beside "Group", with "Every rack" first and the racks in natural order; not there on a site with no rack (`knownFacts`). A rack of the address that the site does not have stays in the list, as a unit does.
  - An address with no `rack` reads as today, and a saved filter of before too.
  - A rack in the address, the hosts not read yet: the page waits for them, with why, whether or not the site has a label for the group. Today `waiting` of `Logs.tsx` looks at the group alone, and the page would say that no line matches.
  - The search, for who can read hosts: "r2" lists at most 5 racks under "Racks", after the hosts, each with its number of hosts; Enter on one opens `/hosts?nodes=` and its set. The `value` of a rack is "rack r202", under a host's by its score: "r202" comes first when no host matches, and "g03" still opens g030, not the rack g03. A viewer has no group "Racks", as they have no group "Hosts".
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data src/pages/logs src/pages/Logs.test.tsx src/live/loki.test.ts src/app/Palette.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** The names of a rack go through the same `cut` as those of a group. The advice of "Too many hosts" is that of a group when the rack is not what makes the list long.
- [ ] **Step 4: Write the browser test:** on the medium cluster, Logs with Rack r05 shows lines of c129 to c160 alone; at 10,000, "r202" typed in the search opens 32 hosts, and the Racks tab has r202 on its first page.
- [ ] **Step 5: Run** `make check`, `make docs`, `make docs-pictures`, `make test-e2e`, `make test-e2e-image`, `make lab-test`. Expected: PASS. At 488 hosts `make test-screens` finds the tab and the filter, and nothing else.
- [ ] **Step 6: Compare** with `ho-big-racks`, and the sidebar with `ov-big-A`.
- [ ] **Step 7: Commit** `feat(app): find a rack in the logs and in the search`, then open the pull request, "Refs #438".

---

## S8: Dots

On trial, and the last one. Everything it brings is in two files of its own, one value of `MapMode`, one of `MAP_LAYOUTS`, and one line in each table of the wiki, so that one commit takes it out.

Review Focus of S8:

1. **A style that gives a state that is out the color of one that is fine:** the dots change palette and the page says so. Task 24.
2. **Resuming, on Slurm:** neither fine nor out. The rule compares only what is fine with what is out. Task 24.
3. **A screen of 2 device pixels per pixel, and a zoom of 150 %:** the dots stay sharp and the tooltip names the dot under the pointer. Task 24.
4. **A touch:** a tap opens the rack, with no tooltip left behind. Task 24.
5. **A theme changed while the map shows:** the canvas is drawn again. Task 24.

### Task 24: the component

**Files:**
- Create: `src/components/maps/Dots.tsx`, `src/components/maps/dotColors.ts`
- Test: beside them

**Interfaces:**
- Consumes: `zonesOf`, `unitLook`, `OUT_STATES`, `lookOf`, `PRESETS`
- Produces:
  - `FINE_STATES: Record<Layer, readonly StateKey[]>`: `ok` for `fed` and `sup`; `ok` for `power`; `idle`, `mix`, `alloc`, `none` for `slurm`; `none` for `alerts`. Maintenance, unknown and resuming are in neither list
  - `dotStyle(style: NodeMapStyle, layer: Layer): { style: NodeMapStyle; replaced: boolean }`: the style given, or Colorblind-safe when a state of `OUT_STATES` has the intent of one of `FINE_STATES`
  - `Dots({ layer, groups?, onUnit })`

- [ ] **Step 1: Write the failing tests** of `dotStyle`:

| Style | Layer | Replaced |
|---|---|---|
| BlueBanquise, Colorblind-safe | each of the five | No |
| High contrast | Power | Yes: off and on are both gray |
| High contrast | the four others | No |
| Shapes only | each of the five | Yes |
| BlueBanquise, with an edit that draws Down green | Slurm | Yes |
| The same | Federated | No |
| BlueBanquise, with an edit that draws Resuming green | Slurm | No |

  And on every layer, with every preset, after `dotStyle` no state that is out has the intent of one that is fine.
  - The map: one picture named "10 000 hosts, 409 out". Above it the counts by state, in words, and each whole rack as a button that opens the panel. Under it: "Each node is also in Racks, on the button above, and on the Hosts page", the last two words a link.
  - Replaced: "The colors here are those of Colorblind-safe: in your style, two states would have the same one."
  - The pointer over a dot: "c0033, Error". A click there gives the unit r202 to `onUnit`.
  - The blocks: 4 dots of 4 px across, 1 px between them, 1 px more between two racks; as many racks on a line as fit, in the order of `zonesOf`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/maps`. Expected: FAIL.
- [ ] **Step 3: Implement.** The place of a dot is one pure function, which the drawing and the pointer both call. The colors come from the CSS variables of the marks, read when the theme or the style changes. A canvas needs no change of the CSP; `make test-e2e-image` proves it.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): draw a dot per node`.

### Task 25: the mode, the pull request that ends #438

**Files:**
- Modify: `src/components/maps/{mapModes.ts,MapView.tsx}`, `src/config.ts`, `src/pages/settings/labels.ts`, `tests/e2e/{sizes,axe}.spec.ts`, `wiki/use/index.md`, `wiki/configure/look.md`
- Test: `src/components/maps/mapModes.test.ts`, `src/config.test.ts`

- [ ] **Step 1: Write the failing tests.** Dots is offered at 1,001 hosts and not at 1,000, on both pages, last in the button. `auto` never gives it. `"layout": "dots"` starts with it above 1,000, and is as `auto` under. The warning of `maps.layout` names it.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/maps src/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Write the browser test,** on the page at 10,000: Dots draws within a second of the press; a click on a dot of r202 opens "Rack r202"; on Slurm it fills the form; the buttons of the whole racks work with the keyboard. axe on the Overview with Dots.
- [ ] **Step 5: Run** `make check`, `make docs`, `make docs-pictures`, `make test-e2e`, `make test-e2e-image`, `make lab-test`, `make test-screens`. Expected: PASS, and no pixel that differs at 488 hosts.
- [ ] **Step 6: Compare** with `ov-big-C`.
- [ ] **Step 7: Commit** `feat(app): offer a dot per node above 1,000 hosts`, then open the pull request, which ends #438.
