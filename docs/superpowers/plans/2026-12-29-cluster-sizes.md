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
