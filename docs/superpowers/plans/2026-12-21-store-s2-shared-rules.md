# BBUI store, S2: the store rules shared by the simulator and the server. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The store's rules (the checks of its writes, the claim rules, the plan state machine as the simulator plays it, the board and the role filter) leave the simulator for `src/store/`, plain TypeScript the server imports from S3, and one contract suite pins the store's behaviour on the simulated store. Nothing changes for anyone: every page, answer and error stays as it is.

**Architecture:** Each rule first becomes a function over plain data inside the simulator file that holds it (a change, held by the existing tests), then moves into `src/store/` as it is (a move, checked with `git show --color-moved`), then gets unit tests of its own. The simulator keeps its world state and its world functions (`addNote(w, …)`, `claimHosts`, `createPlan`, `boardOf(w, …)`), which now call the shared rules. `src/store/operations.ts` types the store's operations as the UI calls them, in the wire of #51 and #52. `src/sim/store.ts` implements them on the world for one user, and the simulator's `DataSource` goes through it. `src/store/contract.ts` drives those operations: `src/sim/store.test.ts` runs it on the simulated store, and S4 runs it over HTTP.

**Tech Stack:** TypeScript 6, Vitest 5, ESLint 10 flat config with typescript-eslint, Node 26 in the dev image.

**Spec:** `docs/superpowers/specs/2026-12-15-bbui-store-design.md`, corrected on 2026-12-21 while planning S2 (this branch carries the corrections). This plan implements section 14 ("Code shared with the simulator"), "Tests" ("Shared rules", and "The contract suite" on the simulated store) and "Delivery" (row S2). The store's wire is `src/data/wire.ts`, "BBUI store, API v1", from the host page spec (#51, section 9) and the Operations spec (#52, section 11).

## Global Constraints

- **Base.** `refactor/store-s2`, from the latest `origin/main` (497e243 or later), in a worktree of its own. Merge `origin/main` again before the final checks ("Overlaps").
- **No behaviour change**, proved three ways:
  - every existing test passes with its assertions unchanged. A test file changes only where a task says so: `src/sim/bbui.test.ts`'s type import (Task 2), new cases in `src/sim/determinism.test.ts` (Task 1) and in `src/sim/index.test.ts` (Task 5);
  - `make test-screens` passes, `SCREENS_BASE=origin/main`: no pixel of the pictured pages changes;
  - `make check`, `make test-e2e`, `make test-e2e-image` and `make lab-test` pass (`src/sim/` changes).
- **`src/store/` is plain TypeScript.** No DOM API and no Node API. It reads no clock (`now` is an argument), starts no timer and draws no randomness: the simulator's rules. It imports from `src/data/` only (`validate.ts`, `plans.ts`, `nodeset.ts`, `journalKinds.ts`, and types from `wire.ts`, `model.ts`, `runAction.ts`, `source.ts`, with `import type`), never from `src/sim/`, `src/app/`, `src/components/`, `src/pages/` or React. `contract.ts` also imports `vitest`. `eslint.config.js` enforces both from Task 1: S3's server imports `src/store/` as it is.
- **No dead code.** Every export of `src/store/` has a caller in S2: the simulator, or the contract suite run on the simulated store. "What S2 leaves" lists what the spec places in `src/store/` and waits for its caller.
- **A move is a move.** A commit whose subject starts `refactor(store): move` holds code moved as it is: the same lines and comments, with only import lines added. The change commit before it already writes the `export` keywords of the block it gathers, and `make format` settles their wrapping there. Check the move with `git show --color-moved=zebra --color-moved-ws=allow-indentation-change <commit>`: every line of the rule's block shows as moved. Any change to that code goes in the commit before it.
- `src/data/source.ts` (`DataSource`, `StoreActions`) does not change. The Director, the lab's site, the baseline and the scenarios call the simulator's world functions with today's signatures. Data still goes wire, then `normalize/`, then the model, and the UI never reads simulator internals.
- No new dependency. The supply-chain settings are not touched.
- **Containers only.** `make …` and `./devctl run pnpm …`, never pnpm or node on the host. One test file: `./devctl run pnpm vitest run <file>`. A run of `src/sim` plays minutes of simulated cluster (`scenarios`, `caps`, `planner`), so it takes the lock: `flock /tmp/bbui-e2e.lock ./devctl run pnpm vitest run src/sim`. `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-test` and `make test-screens` take the machine lock themselves: run them bare, never inside `flock`. An ad hoc heavy run takes `flock /tmp/bbui-e2e.lock <command>`.
- `make check` passes before every commit. `make format` fixes what the Prettier check finds.
- Conventional commits in English, in my voice, with no trailer. The message is written to a file and committed with `git commit -F`, never amended.
- One pull request: `refactor(store): share the store rules between the simulator and the server`, with `Closes #130`.

## Review Focus

1. **Two plan steps due at the same world instant:** a drain and a start at the same time, the Director's "The plan starts", End now while the drain still runs. The drain runs before the start, and a timer of an older epoch does nothing. Tests: Task 3 (`dueStep`), and the planner tests, unchanged.
2. **A node given twice, or a set partly held by someone else** (`['c017', 'c017']`, a Take it on a group): each node is taken once, in the order given, and nothing left to take writes nothing. Test: Task 2 (`takeOf`).
3. **Text at the limits:** spaces around it trimmed, a Unicode line separator refused as a line break, length counted in code points (1000 emoji pass, 1001 are refused). Test: Task 2 (`checkNote`).
4. **A plan window across midnight UTC:** the overlap message gives the end's date, in UTC, never in the machine's zone. Test: Task 3 (`planConflictError`).
5. **The Director's Reset cluster while a page reads the store:** each read and write reaches the world of the moment, never one kept from before. Test: Task 5 (the new `index.test.ts` case).

## File Structure

| Path | Task | Content |
|---|---|---|
| `eslint.config.js`, `src/sim/determinism.test.ts`, `CLAUDE.md` | 1 | `src/store/` under the determinism rules |
| `src/store/entries.ts` | 2 | `StoreEntry`, `ENTRY_PREFIX` |
| `src/store/claims.ts`, `claims.test.ts` | 2 | `StoreClaim`, `leave`, `takeOf`, `releaseOf`, `endedClaims` |
| `src/store/checks.ts`, `checks.test.ts` | 2, 3 | The checks of the writes, then of the plans |
| `src/store/plans.ts`, `plans.test.ts` | 3 | `StorePlan`, `PlanNode`, `dueStep`, the refusals, a step's targets, the return, the finish, the steps' text |
| `src/store/roles.ts`, `roles.test.ts` | 4 | `readsText`, the viewer's refusals |
| `src/store/board.ts`, `board.test.ts` | 4 | `BoardStore`, `buildBoard` |
| `src/store/operations.ts` | 5 | `StoreOperations`, `Awaitable` |
| `src/sim/store.ts` | 5 | `simStore(w, who)` |
| `src/store/contract.ts`, `src/sim/store.test.ts` | 6 | The suite, and its run on the simulated store |
| `src/sim/bbui.ts`, `planner.ts`, `serialize/bbui.ts`, `world.ts`, `index.ts` | 2 to 5 | Call the shared rules |
| `CLAUDE.md`, `README.md` | 1, 6 | The rule, the layout |

---

### Task 1: The determinism rules hold `src/store/`

**Files:**

- Modify: `eslint.config.js`, `src/sim/determinism.test.ts`, `CLAUDE.md`

**Interfaces:**

- Produces:
  - the simulator block of `eslint.config.js` also covers `src/store/**/*.{ts,tsx}`, its tests (`src/store/**/*.test.{ts,tsx}`) left out, as `src/sim/`'s are;
  - a store block right after it, same `files` and `ignores` for `src/store/`, whose `no-restricted-imports` keeps the store to `src/data/`. A flat config block replaces the rule's options, so it repeats `paths: SIM_MODULES` and `patterns: [FIXTURES_FOR_TESTS]`, and adds `{ name: 'react' }` and `{ name: 'react-dom' }` to `paths` and the group `['**/sim/**', '**/app/**', '**/components/**', '**/pages/**', 'react-dom/*']` to `patterns`, all with `STORE_LAYERS = 'src/store/ imports from src/data/ only: the server imports it as it is.'`.

- [ ] **Step 1: Write the failing tests** in `src/sim/determinism.test.ts`, in a new `describe('the store determinism lint rule')` with the same `beforeAll` warm-up as the simulator's (a lint of `''` at `src/store/claims.ts`, 30 s). The simulator's `describe` and its cases do not change. Cases:
  - `it.each(SAMPLES)('refuses %s in a store module')`: for `src/store/claims.ts` and `src/store/contract.ts`, the rule ids found equal `[rule]` and the message contains `instead`;
  - `refuses every Node built-in in a store module`, imported and loaded with `import()`, as the simulator's case, at `src/store/claims.ts`;
  - `still refuses a fixtures import in a store module`: `['no-restricted-imports']`, with `Fixtures are for tests only.`;
  - `it.each(SAMPLES)("lets the store's tests use %s")`: `[]` at `src/store/claims.test.ts`;
  - `lets a store module format a time it is given`: `export const iso = (at: number) => new Date(at).toISOString();` at `src/store/board.ts` gives `[]`;
  - `it.each` over `import { host } from '../sim/world';`, `import { roles } from '../app/roles';`, `import { style } from '../components/nodeMapStyle';`, `import { page } from '../pages/Operations';`, `import { useState } from 'react';` and `import { createRoot } from 'react-dom/client';`, each followed by an `export` of what it imports: `refuses %s in a store module`, at `src/store/board.ts`, gives `['no-restricted-imports']` and a message that contains `src/store/ imports from src/data/ only`.
  - `lets a store module import src/data/ and vitest`: `import { fold } from '../data/nodeset';`, `import type { Identity } from '../data/source';` and `import { describe } from 'vitest';`, with an `export` of the three, at `src/store/contract.ts`, give `[]`.

  The file's header comment says the rule holds `src/sim/` and `src/store/`, and that `src/store/` imports from `src/data/` only.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/determinism.test.ts`. Expected: FAIL, the store cases find no problem.
- [ ] **Step 3: Implement** in `eslint.config.js`: the simulator block's `files` gains `'src/store/**/*.{ts,tsx}'` and its `ignores` gains `'src/store/**/*.test.{ts,tsx}'`; its comment says why both. The store block of the Interfaces follows it, with a comment that says why it repeats the simulator's options. The messages speak to both directories and keep the words the tests look for (`the world's clock`, `the world's scheduler`, `the world's time`, `the world's seeded generator`, `uuid() in src/sim/rng.ts`, `Node built-in`):

  | Constant | New text |
  |---|---|
  | `REAL_CLOCK` | `Read the world's clock: only src/sim/index.ts reads the real one. src/store/ takes now as an argument.` |
  | `REAL_TIMER` | `Use the world's scheduler: only src/sim/index.ts holds real timers. src/store/ starts none.` |
  | `REAL_DRAW` | `Draw from the world's seeded generator (src/sim/rng.ts). src/store/ draws none.` |
  | the `crypto.randomUUID` message | `Draw it from the world's seeded generator: uuid() in src/sim/rng.ts. src/store/ draws none.` |
  | `NODE_BUILTIN` | `Load no Node built-in module: the simulator and src/store/ also run in the browser.` |
  | the `new Date()` message | `Pass the world's time, as in new Date(w.now), or in src/store/ the now it is given: with no argument it reads the real clock.` |

  The other messages stay as they are.
- [ ] **Step 4: Run** the same file, then `make check`. Expected: PASS.
- [ ] **Step 5: Update `CLAUDE.md`,** first bullet of "Rules that must keep holding":
  - "In `src/sim/`, outside `index.ts`, which holds the real clock, and the tests" becomes "In `src/sim/`, outside `index.ts`, which holds the real clock, and in `src/store/`, outside the tests of both";
  - "since the simulator also runs in the browser" becomes "since both also run in the browser";
  - "Times come from `w.now`." becomes "Times come from `w.now`, and in `src/store/` from the `now` its caller passes; `src/store/` draws no randomness.";
  - a sentence after it: "`src/store/` imports from `src/data/` only, never from `src/sim/`, the UI or React, since the server imports it as it is; `make lint` refuses the rest."
- [ ] **Step 6: Commit.** `build(lint): hold src/store/ to the simulator's determinism rules and to src/data/`

### Task 2: The entries, the claim rules and the writes' checks

**Files:**

- Create: `src/store/entries.ts`, `src/store/claims.ts`, `src/store/checks.ts`, `src/store/claims.test.ts`, `src/store/checks.test.ts`
- Modify: `src/sim/bbui.ts`, `src/sim/world.ts`, `src/sim/serialize/bbui.ts`, `src/sim/bbui.test.ts` (the type import and its one use: `SimEntry` becomes `StoreEntry`)

**Interfaces:**

- Produces, in `src/store/entries.ts`:
  - `interface StoreEntry`: today's `SimEntry`, fields and comments as they are;
  - `const ENTRY_PREFIX: Record<StoreEntry['kind'], string>`: today's `PREFIX` (`n`, `l`, `j`, `j`, `j`).
- Produces, in `src/store/claims.ts`:
  - `interface StoreClaim`: today's `SimClaim`;
  - `holders(claims)`, private: `takeOf` and `releaseOf` are its only callers;
  - `leave(claims: StoreClaim[], hosts: readonly string[]): StoreClaim[]`: takes the hosts out of their claims, in place as today, and gives the claims that still hold a host;
  - `takeOf(claims: readonly StoreClaim[], hosts: readonly string[], user: string, takeOver: boolean): { hosts: string[]; action: 'take' | 'take over' } | null`: the hosts the user takes, each once, in the order given (the free ones, and with `takeOver` the others' too, never the user's own), and `take over` when one was someone's; null when nothing is left to take;
  - `releaseOf(claims: readonly StoreClaim[], hosts: readonly string[], user: string): string[]`: the user's own among the hosts, each once. Throws today's 409 messages when there is none: `There is no claim on <set>.`, or `<users> is|are on <set>, not <user>.`;
  - `endedClaims(claims: readonly StoreClaim[], clear: (host: string) => boolean): StoreClaim[]`: the claims whose every host is clear.
- Produces, in `src/store/checks.ts`. Each throws today's message, in today's order, and `known` says whether the store knows a host. An unknown host gets `<host> is not in the inventory`, as `host(w, name)` words it:
  - `needUser(user: string, what: string): void`: `<what> needs a user.`;
  - `checkNote(hosts: readonly string[], text: string, user: string, known: (host: string) => boolean): void`: no node (`A note needs a node.`), an unknown one, the user (`A note`), then `validateNote`;
  - `logbookFields(host: string, entry: BbuiLogbookPost, user: string, known: …): BbuiLogbookPost`: the host, the user (`A logbook entry`), `validateLogbookField` on the text, then on part, serial and ticket in that order. Gives the fields trimmed, a blank optional one as null;
  - `checkActionRecord(record: ActionRecord, user: string, known: …): void`: each host, the user (`An action`), then `validateOptionalLine(text, STORE_TEXT_MAX, 'reason')`. No host is allowed;
  - `checkClaim(hosts: readonly string[], user: string, known: …): void`: each host, then the user (`A claim`);
  - `checkRelease(hosts: readonly string[], user: string, known: …): void`: `A release needs a node.`, each host, then the user (`A release`);
  - `checkSilenceLink(hosts: readonly string[], known: …): void`: `A silence link needs a node.`, then each host. Whether the silence exists stays the simulator's: Alertmanager's, not the store's.

- [ ] **Step 1: Change the simulator in place.** In `src/sim/bbui.ts`:
  - rename `SimEntry` to `StoreEntry`, `SimClaim` to `StoreClaim` and `PREFIX` to `ENTRY_PREFIX`, in their users too (`world.ts`, `serialize/bbui.ts`, and `bbui.test.ts`'s type import and its one use, `PLAN_ENTRY`);
  - write the functions of the Interfaces at the top of the file, in three blocks, one per future file, in the order above, each declaration already with its `export` (`holders` stays private). Each is a cut of today's code: `holders(w)` and `leave(w, hosts)` take the claims, the claim and release logic of `claimHosts` and `releaseHosts` becomes `takeOf` and `releaseOf`, `bbuiWorker`'s claim end becomes `endedClaims`, and the checks at the head of `addNote`, `addLogbookEntry`, `recordAction`, `claimHosts`, `releaseHosts` and `linkSilence` become the check functions, `host(w, name)` giving way to `known(name)`;
  - the world functions call them, with `known = (name) => w.byName.has(name)`, and keep their signatures. `claimHosts` sets `w.bbui.claims = leave(w.bbui.claims, take.hosts)`, pushes the claim under the next `c-` id and writes `take.action`. `markRead` calls `needUser(user, 'A visit')`. `clear`, `claimOf`, the silence links and first-seen stay as they are.
- [ ] **Step 2: Run** `flock /tmp/bbui-e2e.lock ./devctl run pnpm vitest run src/sim`, then `make check`. Expected: PASS, no assertion touched.
- [ ] **Step 3: Commit.** `refactor(sim): write the store's checks and claim rules over plain data`
- [ ] **Step 4: Write the failing tests.** Records are built by hand, with no world. `known` knows `c1` to `c6`.
  - `src/store/claims.test.ts`:
    - `takes the free nodes, each once, in the order given`: `takeOf([], ['c2', 'c1', 'c2'], 'jdoe', false)` is `{ hosts: ['c2', 'c1'], action: 'take' }`;
    - `takes another's nodes only with take over, never the user's own`: alice holds `c1` and `c2`, jdoe `c3`. For jdoe on `['c1', 'c3', 'c4']`, `takeOf` gives `{ hosts: ['c4'], action: 'take' }` without take over, `{ hosts: ['c1', 'c4'], action: 'take over' }` with it, and null on `['c3']`;
    - `leave takes the nodes out of their claims and drops a claim left empty`: `leave` of `['c2', 'c3']` leaves alice's claim with `['c1']` only;
    - `releaseOf gives the user's own nodes, and refuses when the user holds none`: with alice on `c1` and jdoe on `c3`, jdoe on `['c1', 'c3', 'c4']` gets `['c3']`; on `['c5', 'c6']`, which nobody holds, `There is no claim on c[5-6].`; on `['c1']`, `alice is on c1, not jdoe.`. With mlefevre on `c5` too, jdoe on `['c1', 'c5']` gets `alice, mlefevre are on c[1,5], not jdoe.`;
    - `a claim ends once every node is clear, not when one is`: with `clear = (h) => h !== 'c2'`, of `[c1, c2]` and `[c3]` only the second ends.
  - `src/store/checks.test.ts`:
    - `checkNote refuses the nodes, the user, then the text, in that order`: `A note needs a node.`, `c9 is not in the inventory`, `A note needs a user.`, `A note is required.`;
    - `a note counts code points, trimmed, on one line`: `'🔥'.repeat(1000)` and `' ok '` pass; 1001 emoji give `At most 1000 characters: this note has 1001.`; `'a\u2028b'` gives `One line only: the note holds a line break.`;
    - `logbookFields keeps the fields trimmed, a blank one as null, and names the field it refuses`: `{ text: ' Swapped DIMM ', part: ' DIMM B2 ', serial: '  ', ticket: null }` gives `{ text: 'Swapped DIMM', part: 'DIMM B2', serial: null, ticket: null }`; a part of 101 characters gives `At most 100 characters: this part has 101.`; a blank text gives `An entry is required.`;
    - `checkActionRecord takes an action on no node, and refuses an unknown node, no user and a reason on two lines`: `c9 is not in the inventory`, `An action needs a user.`, `One line only: the reason holds a line break.`;
    - `checkClaim, checkRelease and checkSilenceLink refuse in their order`: `A claim needs a user.` (`checkClaim([], 'jdoe', known)` passes, `checkClaim([], '', known)` refuses), `A release needs a node.`, `A release needs a user.`, `A silence link needs a node.`, `c9 is not in the inventory`.
- [ ] **Step 5: Run** `./devctl run pnpm vitest run src/store`. Expected: FAIL, the modules do not exist.
- [ ] **Step 6: Move** the three blocks, as they are, into `src/store/entries.ts`, `claims.ts` and `checks.ts`, with their imports. `bbui.ts`, `world.ts`, `serialize/bbui.ts` and `bbui.test.ts` import from `src/store/`.
- [ ] **Step 7: Run** `flock /tmp/bbui-e2e.lock ./devctl run pnpm vitest run src/store src/sim`, then `make check`. Expected: PASS.
- [ ] **Step 8: Commit the move alone,** then check it with `git show --color-moved=zebra --color-moved-ws=allow-indentation-change HEAD`. `refactor(store): move the store's entries, claim rules and write checks to src/store/`
- [ ] **Step 9: Commit the tests.** `test(store): the claim rules and the writes' checks`

### Task 3: The plan state machine

**Files:**

- Create: `src/store/plans.ts`, `src/store/plans.test.ts`
- Modify: `src/sim/planner.ts`, `src/store/checks.ts`, `src/store/checks.test.ts`

**Interfaces:**

- Consumes: `checks.ts`'s `needUser` and its `known` convention (Task 2); `validate.ts`'s `planWindowError`, `assigneeError`, `validateReason`, `drainReasonMax`, `planSuffix`, `STORE_TEXT_MAX`; `src/data/plans.ts`'s `planConflict`, `NO_SLURM_NODE`, `PlanInput`, `PlanKind`.
- Produces, in `src/store/plans.ts`:
  - `const PLAN_USER = 'bbui'`: today's `BBUI`, renamed;
  - `interface StorePlan`: `SimPlan`'s fields and comments but `epoch`, `drainJob` and `probeJob`, which stay the simulator's (`interface SimPlan extends StorePlan`, in `planner.ts`);
  - `type PlanStep = 'drain' | 'start' | 'end'`, and `dueStep(plan: StorePlan, now: number): PlanStep | null`:

    ```ts
    export function dueStep(plan: StorePlan, now: number): PlanStep | null {
      if (plan.state === 'scheduled') {
        if (!plan.drainRan) return now >= plan.drainAt ? 'drain' : null;
        return now >= plan.startsAt ? 'start' : null;
      }
      if (plan.state === 'running' && !plan.returning && now >= plan.endsAt) return 'end';
      return null;
    }
    ```

  - `cancelRefusal(plan: StorePlan): string | null` (`Plan <id> is <state>: only a scheduled plan can be cancelled.`) and `endRefusal(plan: StorePlan): string | null` (`Plan <id> is <state>: only a running plan can be ended.`, `Plan <id> is already ending.`);
  - `interface PlanNode { maintenance: { by: string; reason: string } | null; drain: string | null; passes: boolean }`: what a step reads of a node. Supervision's maintenance, Slurm's drain reason as the pack stores it (`[<user>] <reason>`, null when the node is not drained or not a Slurm node), and whether every check passes with no latched error. S5 builds it from the packs' summaries;
  - `signed(plan: StorePlan): string`; `type Failures = Map<string, string[]>`; `fileUnder`, `failedOn`, `noted`, `inPlanOrder`: today's, as they are;
  - `inPlanMaintenance(node: PlanNode, plan: StorePlan): boolean`: today's, on a `PlanNode`, which the simulator's `endStep` calls to pick the nodes it probes. `drainedByPlan` becomes the same on a `PlanNode`, private: `stepTargets` and `toResume` are its only callers;
  - `stepTargets(plan: StorePlan, names: readonly string[], nodeOf: (name: string) => PlanNode, left: Map<string, string[]>): string[]`: today's `toActOn`;
  - `toEndMaintenance(plan: StorePlan, nodeOf): { inMaintenance: string[]; passing: string[] }`: the plan's maintained nodes still in its maintenance, and among them those not failed whose checks pass;
  - `toResume(plan: StorePlan, nodeOf): string[]`: the nodes it drained that it still holds drained, out of maintenance. Read once the End maintenance has run;
  - `finishOf(plan: StorePlan, notBack: readonly string[]): { state: 'held' | 'ended'; held: string[] }`: `held` is the failed nodes and `notBack`, in the plan's order.
- Produces, in `src/store/checks.ts`:
  - `checkPlan(input: PlanInput, id: string, user: string, now: number, known: …): string[]`: gives the plan's nodes, each once. Throws, in today's order: `A plan needs a node.`, an unknown host, `A plan needs a user.`, then `planWindowError` ?? `assigneeError` ?? the reason as the drain will check it with `id` (today's `reasonError`, on `PLAN_USER`);
  - `planConflictError(plans: readonly StorePlan[], plan: PlanInput, isSlurm: (host: string) => boolean, now: number): string | null`: `NO_SLURM_NODE`, or today's overlap message in UTC (`minute` and `overlapMessage` move with it, private);
  - `checkPlanChange(reason: string, user: string): void`: today's `checkWrite`.

- [ ] **Step 1: Change `src/sim/planner.ts` in place.**
  - Split `StorePlan` out of `SimPlan`, and rename `BBUI` to `PLAN_USER`.
  - Add the simulator's `planNode(h: SimHost): PlanNode`: `maintenance` from `h.sup.maintenance`, `drain` as `h.slurm?.drain === true ? h.slurm.reason : null`, `passes` as today's `passes(h)`.
  - `toActOn` becomes `stepTargets`. `endStep` picks the nodes it probes with `inPlanMaintenance(planNode(host(w, name)), plan)`. `bringBack` takes `inMaintenance` and `passing` from `toEndMaintenance`, sends the End maintenance, then takes the nodes to resume from `toResume`, read after it, as today. `finish` takes its state and `held` from `finishOf`.
  - `cancelPlan`, `endable`, `createPlan` and `checkWrite` use `cancelRefusal`, `endRefusal`, `checkPlan`, `planConflictError` and `checkPlanChange`. `createPlan` reads its id before its checks; it still takes the id only once they pass.
  - `schedulePlan`'s guard asks the store which step is due. The epoch check stays the simulator's:

    ```ts
    const at = (due: number, step: PlanStep, run: (w: World, plan: SimPlan) => void) =>
      after(w, due - w.now, (world) => {
        if (plan.epoch === epoch && dueStep(plan, world.now) === step) run(world, plan);
      });
    if (!plan.drainRan) at(plan.drainAt, 'drain', drainStep);
    if (plan.state === 'scheduled') at(plan.startsAt, 'start', startStep);
    at(plan.endsAt, 'end', endStep);
    ```

    The guard agrees with today's on every timer the simulator sets: a drain timer is set only while the drain has not run, a drain due with the start is set before it and so runs first, and End now moves the epoch before its end runs, so no end timer of the current epoch finds the plan returning. `schedulePlan`'s doc comment says so: a step runs only if `dueStep` says it is the one due, and in the same epoch.
  - Gather the rules in two blocks at the top of the file, one for `plans.ts` and one for `checks.ts`, each declaration already with its `export` (`drainedByPlan`, `minute` and `overlapMessage` stay private). `send`, `sendToSlurm`, `record`, `busyPlan`, `returnWhenIdle`, `runReturn`, `planOf`, `moved`, `startPlanNow`, `endPlanNow` and `planWorker` stay the simulator's: they call the packs, hold the timers or serve the Director.
- [ ] **Step 2: Run** `flock /tmp/bbui-e2e.lock ./devctl run pnpm vitest run src/sim src/store`, then `make check`. Expected: PASS, no assertion touched.
- [ ] **Step 3: Commit.** `refactor(sim): write the plan state machine over plain data`
- [ ] **Step 4: Write the failing tests.** A helper makes a `StorePlan`: `p-7` by alice, `PDU swap`, hosts `c1` to `c4`, `drainAt` 10, `startsAt` 20, `endsAt` 30, scheduled, nothing run. A helper makes a `PlanNode`.
  - `src/store/plans.test.ts`:
    - `a scheduled plan drains from its drain time, then starts from its start`: `dueStep` gives null at 9, `drain` at 10; once `drainRan`, null at 19 and `start` at 20;
    - `drains first when the drain and the start fall at the same time`: with both at 20, `drain`, then `start` once `drainRan`;
    - `a running plan ends from its end, once`: null at 29, `end` at 30, null once `returning`; ended, held and cancelled plans have no step due at any time;
    - `only a scheduled plan is cancelled, only a running one ended`: `Plan p-7 is running: only a scheduled plan can be cancelled.`, `Plan p-7 is scheduled: only a running plan can be ended.`, `Plan p-7 is already ending.`, null otherwise;
    - `a step leaves a node already in maintenance or drained by someone else, and goes no further with a failed one`: `c1` free, `c2` in jdoe's maintenance, `c3` drained `[jdoe] fan`, `c4` drained `[bbui] PDU swap (plan p-7, alice)`, `c5` failed, the plan's hosts being `c1` to `c5` for this case. Targets `['c1', 'c4']`; `left` holds `in maintenance: [c2]` and `drained: [c3]`;
    - `a step signs, and says what it left and where it failed`: `noted` gives `PDU swap (plan p-7, alice). Already in maintenance, left as it was: c2. Already drained, left as it was: c3. Failed on c5: Node busy.` for those `left` and the failure `Node busy.` on `c5`, and the signed reason alone with neither;
    - `the return ends its own maintenance where the checks pass, and leaves a failing node in it`: maintained `c1` to `c4`. `c1` in the plan's maintenance and passing, `c2` in it and failing, `c3` in jdoe's, `c4` in the plan's but failed. `{ inMaintenance: ['c1', 'c2', 'c4'], passing: ['c1'] }`;
    - `the return resumes what the plan still holds drained, once out of maintenance`: drained `c1` to `c3`. `c1` by the plan and out of maintenance, `c2` by the plan but in maintenance, `c3` drained again by jdoe. `['c1']`;
    - `a plan is held with its failed nodes and those not back, in its order, else ended`: `finishOf` with failed `['c3']` and `notBack` `['c1']` gives `{ state: 'held', held: ['c1', 'c3'] }`, and `{ state: 'ended', held: [] }` with none.
  The return's node rules are what section 7's End, End now and Cancel rows run. Which state a cancelled plan ends in stays in the simulator's `runReturn`, which `planner.test.ts` pins.
  - `src/store/checks.test.ts`, new cases (`NOW` fixed, `known` as in Task 2):
    - `checkPlan refuses the nodes, the user, the window, who intervenes and the reason, in that order`: `A plan needs a node.`, `c9 is not in the inventory`, `A plan needs a user.`, `Start at least 5 minutes from now.`, `Who intervenes is a user name: letters, digits, . _ or -.`, `A reason cannot start with "-".`;
    - `checkPlan gives the nodes once each, in the order given`: `['c2', 'c1']` for `['c2', 'c1', 'c2']`;
    - `the reason is checked with the plan's own id`: with `L = drainReasonMax('bbui') - [...planSuffix('p-9', 'alice')].length`, a reason of `L` characters passes with `p-9`, and with `p-10000` is refused with a message that ends `this reason has ${L}.`;
    - `an overlap names the node, the plan and its window in UTC`: against a scheduled plan on `c1`, `PDU swap`, from 2026-12-21 08:00 to 12:00 UTC, the message is `c1 is in "PDU swap" from 2026-12-21 08:00 to 12:00 UTC.`. Ending at 02:00 the next day, it is `… from 2026-12-21 22:00 to 2026-12-22 02:00 UTC.`. An ended, held or cancelled plan holds nothing (null);
    - `a Drain only plan with no Slurm node is refused`: `None of them is a Slurm node.`;
    - `checkPlanChange asks the user, then the reason`: `A plan change needs a user.`, then `A reason is required.`.
- [ ] **Step 5: Run** `./devctl run pnpm vitest run src/store`. Expected: FAIL.
- [ ] **Step 6: Move** the first block, as it is, into `src/store/plans.ts`, and the second to the end of `src/store/checks.ts`, with their imports. `planner.ts` imports them.
- [ ] **Step 7: Run** `flock /tmp/bbui-e2e.lock ./devctl run pnpm vitest run src/store src/sim`, then `make check`. Expected: PASS.
- [ ] **Step 8: Commit the move alone,** and check it with `--color-moved`. `refactor(store): move the plan state machine and the plan checks to src/store/`
- [ ] **Step 9: Commit the tests.** `test(store): the plan state machine and the plan checks`

### Task 4: The role filter and the board

**Files:**

- Create: `src/store/roles.ts`, `src/store/roles.test.ts`, `src/store/board.ts`, `src/store/board.test.ts`
- Modify: `src/sim/serialize/bbui.ts`, `src/sim/index.ts`

**Interfaces:**

- Consumes: `StoreEntry` (Task 2), `StoreClaim` (Task 2), `StorePlan` (Task 3); `isReturn`, `isStart` (`journalKinds.ts`); `fold` (`nodeset.ts`); the `Identity` and `StoreRole` types (`source.ts`).
- Produces, in `src/store/roles.ts`:
  - `readsText(role: StoreRole): boolean`: false for a viewer, who reads no note, reason, title or first-seen key (Operations spec, section 11);
  - `JOURNAL_FOR_OPERATORS = 'The journal holds notes and reasons: operators only.'` and `THREAD_FOR_OPERATORS = 'The thread holds notes and reasons: operators only.'`, today's texts.
- Produces, in `src/store/board.ts`:
  - `interface BoardStore { entries: readonly StoreEntry[]; claims: readonly StoreClaim[]; plans: readonly StorePlan[]; lastVisit: ReadonlyMap<string, number>; firstSeen: ReadonlyMap<string, { at: number }>; revision: number }`. Entries are newest first. `World['bbui']` is one;
  - `buildBoard(store: BoardStore, who: Identity, today: number, now: number): BbuiBoard`: today's `boardOf`, with `now` for `w.now`.
- `src/sim/serialize/bbui.ts` keeps `boardOf(w: World, who: Identity, today: number): BbuiBoard`, which calls `buildBoard(w.bbui, who, today, w.now)`.

- [ ] **Step 1: Write the failing test** `src/store/roles.test.ts`: `a viewer reads no free text, an operator and an admin do`.
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Implement** `roles.ts`. `boardOf`'s `canRead` becomes `readsText(who.role)`. In `src/sim/index.ts`, `queryJournal` and `queryThread` reject with the two constants when `!readsText(identity.role)`, and `reportFirstSeen` returns at once for such a role, as today.
- [ ] **Step 4: Run** `flock /tmp/bbui-e2e.lock ./devctl run pnpm vitest run src/store src/sim`, then `make check`. Expected: PASS.
- [ ] **Step 5: Commit.** `refactor(store): one role filter for the board, the journal, the thread and first-seen`
- [ ] **Step 6: Change `src/sim/serialize/bbui.ts` in place.** `boardOf`'s body becomes `buildBoard` over a `BoardStore` and `now`, and `boardOf` calls it. `planToWire` takes a `StorePlan`. `iso`, `buildBoard`, `BoardStore`, `titleOf`, `planToWire`, `meets`, `DAY` and `WEEK` form one block above `bbuiHost`, `iso`, `buildBoard` and `BoardStore` with their `export`. The file keeps one `iso`, the one in the block, which the host record and the journal use too.
- [ ] **Step 7: Run** `flock /tmp/bbui-e2e.lock ./devctl run pnpm vitest run src/sim`, then `make check`. Expected: PASS, no assertion touched.
- [ ] **Step 8: Commit.** `refactor(sim): build the board from the store's records alone`
- [ ] **Step 9: Write the failing test** `src/store/board.test.ts`. Records are built by hand, entries newest first, `now` fixed, `today` its UTC midnight, jdoe an operator, akim a viewer:
  - `a viewer's board has no text, no title, no plan reason and no first-seen time`: for akim, every `text` and `title` is null, the plan's `reason` is null and `first_seen` is `{}`, while ids, kinds, authors, times and node sets equal jdoe's;
  - `a node's last update is its newest entry of the last 7 days, one entry for all its nodes`: a note on `c[1-2]` an hour ago, an older one on `c1`, and one 8 days old on `c3`. `last_updates.c1` and `.c2` are the same entry, the newest, and `c3` has none;
  - `back lists the returns since the earlier of today and the last visit, 7 days at most, titled by what was written while the nodes were out`: titled by the logbook entry written in the window, else the note, else the return's own text. A return older than both bounds is not listed;
  - `news is what others wrote strictly after the last visit`: with the visit at T, another's note at T is not counted, at T + 1 it is, and jdoe's own is not. Another's `Start maintenance` counts as a maintenance;
  - `the plans: scheduled and running ones, and those ended or cancelled in the last 7 days`: a plan cancelled 8 days ago is gone, even when its planned end is later; one ended 6 days ago stays.
- [ ] **Step 10: Run** it. Expected: FAIL.
- [ ] **Step 11: Move** the block, as it is, into `src/store/board.ts`. `serialize/bbui.ts` imports `iso`, `buildBoard` and `BoardStore` from it.
- [ ] **Step 12: Run** `flock /tmp/bbui-e2e.lock ./devctl run pnpm vitest run src/store src/sim`, then `make check`. Expected: PASS.
- [ ] **Step 13: Commit the move alone,** and check it with `--color-moved`. `refactor(store): move the board's construction to src/store/`
- [ ] **Step 14: Commit the tests.** `test(store): the board and the viewer's view of it`

### Task 5: The simulated store's operations

**Files:**

- Create: `src/store/operations.ts`, `src/sim/store.ts`
- Modify: `src/sim/index.ts`, `src/sim/index.test.ts` (one new case)

**Interfaces:**

- Consumes: `readsText`, `JOURNAL_FOR_OPERATORS`, `THREAD_FOR_OPERATORS` (Task 4); the simulator's world functions and serializers, unchanged.
- Produces, in `src/store/operations.ts`:
  - `type Awaitable<T> = T | Promise<T>`: the simulated store answers at once, the server over HTTP later;
  - `interface StoreOperations`: the store's operations as one user calls them, what the UI's store calls use today and nothing more. The author comes from the caller, never from a parameter. A refusal throws, or rejects, with the message the user sees. Each method's doc names its route of `wire.ts`:

    | Method | Route | Gives |
    |---|---|---|
    | `host(name: string)` | `GET /api/v1/hosts/<host>` | `BbuiHostRecord` |
    | `board(today: number)` | `GET /api/v1/board?today=` | `BbuiBoard` |
    | `journal(q: JournalQuery)` | `GET /api/v1/journal` | `BbuiJournalPage`; refused to a viewer |
    | `thread(hosts: string[], since: number)` | `GET /api/v1/thread` | `BbuiThread`; refused to a viewer |
    | `addNote(hosts: string[], text: string)` | `POST /api/v1/notes` | the note's id |
    | `addLogbookEntry(host: string, entry: BbuiLogbookPost)` | `POST /api/v1/hosts/<host>/logbook` | the entry's id |
    | `recordAction(record: ActionRecord)` | `POST /api/v1/journal` | the entry's id |
    | `claim(hosts: string[], takeOver: boolean)` | `PUT /api/v1/claims` | the nodes taken |
    | `release(hosts: string[])` | `POST /api/v1/claims/release` | nothing |
    | `markRead()` | `PUT /api/v1/me/last-visit` | the visit's time, ms |
    | `reportFirstSeen(at: number, keys: string[])` | `PUT /api/v1/first-seen` | nothing; a viewer's report changes nothing |
    | `plan(input: PlanInput)` | `POST /api/v1/plans` | the plan's id |
    | `cancelPlan(id: string, reason: string)` | `POST /api/v1/plans/<id>/cancel` | nothing |
    | `endPlan(id: string, reason: string)` | `POST /api/v1/plans/<id>/end` | nothing |
    | `linkSilence(silenceId: string, hosts: string[])` | `POST /api/v1/silence-links` | nothing |

    Each returns `Awaitable<…>` of what the table gives.
- Produces, in `src/sim/store.ts`:
  - `simStore(w: World, who: Identity)`: an object literal `satisfies StoreOperations`, whose methods answer at once. Its inferred type keeps the plain return types, which `index.ts` uses. It calls `bbuiHost`, `boardOf`, `journalPage`, `threadOf`, `addNote`, `addLogbookEntry`, `recordAction`, `claimHosts`, `releaseHosts`, `markRead`, `reportFirstSeen`, `createPlan`, `cancelPlan`, `endPlan` and `linkSilence` with `who.user` as the author. `journal` and `thread` throw `JOURNAL_FOR_OPERATORS` and `THREAD_FOR_OPERATORS` when `!readsText(who.role)`, and `reportFirstSeen` returns at once for such a role.

- [ ] **Step 1: Write the pinning test** in `src/sim/index.test.ts`: `Reset cluster leaves no claim of the old world on the board or the host`. `source.store.claim(['c001'], 'jdoe', false)` shows on the board, then `source.director.reset()`: `getSnapshot().board.claimByHost.has('c001')` is false, and `hostDetail('c001')!.store.claim` is null. Then `source.store.claim(['c001'], 'mlefevre', false)` takes it in the new world: the board's claim of `c001` and `hostDetail('c001')!.store.claim` name mlefevre, which a `simStore` kept from the old world would miss. It passes before the change, and must after.
- [ ] **Step 2: Implement** `operations.ts` and `store.ts`, then route `src/sim/index.ts` through `simStore`:
  - the writes: `const as = (user: string) => simStore(world, { user, role: identity.role })`, then for example `addNote: (hosts, text, user) => done(as(user).addNote(hosts, text))`. The Director writes as named users whatever role the page shows, so the writes keep their `user`;
  - the reads: `simStore(world, identity)`. `boardFor` normalizes `.board(today)`, `hostDetail` normalizes `.host(name)`, and `queryJournal` and `queryThread` become `new Promise((resolve) => resolve(fromBbuiJournal(simStore(world, identity).journal(q))))`, so a viewer's refusal still rejects with the same message;
  - `reportFirstSeen` still compares the revision before and after to decide whether to publish. `linkSilence` calls `simStore(world, identity)`;
  - `index.ts` no longer imports the store's world functions or serializers.
- [ ] **Step 3: Run** `flock /tmp/bbui-e2e.lock ./devctl run pnpm vitest run src/sim`, then `make check`. Expected: PASS, the new case included.
- [ ] **Step 4: Commit.** `refactor(sim): the DataSource reaches the store through one simulated store`

### Task 6: The contract suite on the simulated store

**Files:**

- Create: `src/store/contract.ts`, `src/sim/store.test.ts`
- Modify: `CLAUDE.md`, `README.md`

**Interfaces:**

- Consumes: `StoreOperations`, `Awaitable` (Task 5); `simStore` (Task 5), in `src/sim/store.test.ts` only; `fold` (`nodeset.ts`); `Identity`, `JournalQuery`, `PlanInput` (types).
- Produces, in `src/store/contract.ts`:

  ```ts
  /** One store to run the suite on, made fresh for each case. */
  export interface StoreHarness {
    /** The store's clock, ms: the time a write made now is stamped with. */
    now(): number;
    /** The store's operations as `who`. */
    as(who: Identity): StoreOperations;
    /** At least three Slurm nodes the store knows, named by no claim, plan or entry. */
    free: string[];
    /** A node the store knows that is not a Slurm node, named by no claim, plan or entry. */
    notSlurm: string;
    /** A node the store does not know. */
    unknown: string;
    /** Makes a silence Alertmanager keeps, on these nodes, and gives its id. */
    silence(hosts: string[]): Awaitable<string>;
  }
  /** Registers the suite under `name`; `harness` gives a fresh store for each case. */
  export function storeContract(name: string, harness: () => Awaitable<StoreHarness>): void;
  ```

  The callers are the lab's accounts, so S4 can log in as them: `jdoe` and `mlefevre`, operators, and `akim`, a viewer. A case asserts no exact time (a write's time lies between `now()` before and after it) and no count it did not cause: the simulated world starts with the baseline's entries, and the server's database starts empty. `today` is `now() - (now() % 86_400_000)`. Refusals are read with this helper, the same for a throw and a rejection:

  ```ts
  async function refusal(call: () => unknown): Promise<string> {
    try {
      await call();
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    throw new Error('The store took a call it must refuse.');
  }
  ```

  The cases. `a`, `b` and `c` are `free[0..2]`; `op` is jdoe, `other` mlefevre, `viewer` akim. A message is compared whole, with `toBe`, and a record the table spells out (a note, a logbook entry, a journal entry, a plan, `me`) whole, with `toEqual`: its `id` the one the write gave, its times in the window:

  | Case | Calls | Expects |
  |---|---|---|
  | `a note on several nodes is one note, on each node's record` | `op.addNote([a, b], '  Fan noisy  ')` | an `n-<digits>` id; `host(a).notes[0]` and `host(b).notes[0]` both `{ id, hosts: fold([a, b]), text: 'Fan noisy', author: 'jdoe', created_at }`, its time in the window |
  | `refuses a note on no node, an unknown node, a blank text, two lines or 1001 characters, and writes nothing` | the five | `A note needs a node.`, `<unknown> is not in the inventory`, `A note is required.`, `One line only: the note holds a line break.`, `At most 1000 characters: this note has 1001.`; the revision and `host(a).notes` as before |
  | `keeps a logbook entry trimmed, a blank field as null` | `op.addLogbookEntry(a, { text: ' DIMM B2 swapped ', part: ' DIMM ', serial: ' ', ticket: null })` | an `l-` id; `host(a).logbook[0]` is `{ id, text: 'DIMM B2 swapped', part: 'DIMM', serial: null, ticket: null, author: 'jdoe', created_at }` |
  | `refuses a blank entry and a part of 101 characters, naming the field` | | `An entry is required.`, `At most 100 characters: this part has 101.` |
  | `records an action with its reason and its batches, and an action on no node` | `op.recordAction({ hosts: [a], action: 'Power reset', text: 'Hung', batches: 2 })`, then one on `[]` | `j-` ids; the journal on `[a]` gives `{ id, kind: 'action', hosts: a, action: 'Power reset', text: 'Hung', part: null, serial: null, ticket: null, plan: null, batches: 2, author: 'jdoe', created_at }` |
  | `a return is in back with its time out, titled by the logbook written meanwhile` | a logbook entry on `a`, then `End maintenance` on `[a]` with `outSince: now - 1 h` | `board(today).back` holds it: `out_since` that time, `text` its reason, `title` the logbook's text |
  | `takes the free nodes, and another's only with take over` | `op.claim([a, b], false)`; `other.claim([a], false)`; `other.claim([a, c], true)` | `[a, b]`, then `[]`, then `[a, c]`; the board's claim of jdoe is `fold([a, b])` under a `c-` id, then jdoe's claim is `b` and mlefevre's `fold([a, c])`; the journal on `[a]` has `take over`, then `take` |
  | `a claim with nothing left to take writes nothing` | `op.claim([a], false)` twice | `[]` the second time, and the revision does not move |
  | `releases the user's own nodes, and refuses none, no claim and another's` | jdoe takes `a`, mlefevre `b` | `A release needs a node.`, `There is no claim on <c>.`, `mlefevre is on <b>, not jdoe.`; `op.release([a, b])` frees `a` only and journals `release` |
  | `marks the visit now` | `op.markRead()` | a time in the window, and `board(today).me` is `{ user: 'jdoe', last_visit }` at that time |
  | `counts what others wrote since the last visit, not the user's own` | `other.addNote([a], …)`, then `op.addNote([a], …)` | jdoe's `since_last_visit.notes` goes up by one, then stays |
  | `keeps the first time a signal was seen` | `op.reportFirstSeen(now - 5 min, [k])`, then `(now, [k])`, `k = '<a>|slurm:drain:fan'` | `first_seen[k]` stays the first time |
  | `plans a maintenance, scheduled, with its created entry` | `op.plan({ kind: 'maintenance', hosts: [a, b], reason: 'PDU swap', drainAt: now + 1 h, startsAt: now + 1 h, endsAt: now + 2 h, assignee: 'jdoe' })` | a `p-` id; the board's plan is `{ id, kind, hosts: fold([a, b]), reason, drain_at, starts_at, ends_at, assignee: 'jdoe', author: 'jdoe', created_at, state: 'scheduled', held: null }`; the journal for that plan has one `created` entry, `PDU swap` |
  | `refuses the nodes, the window, who intervenes and the reason the checks refuse` | | `A plan needs a node.`, `<unknown> is not in the inventory`, `Start at least 5 minutes from now.`, `End after the start.`, `Who intervenes is a user name: letters, digits, . _ or -.`, `A reason cannot start with "-".` |
  | `refuses a Drain only plan with no Slurm node` | `kind: 'drain'`, `[notSlurm]` | `None of them is a Slurm node.` |
  | `refuses a node another plan holds then, naming it and its window in UTC` | `op.plan(input)`, `input` as in the case above, then `other.plan({ ...input, reason: 'Other' })` | `<a> is in "PDU swap" from <YYYY-MM-DD HH:MM> to <HH:MM, or the full date on another day> UTC.`, computed from the times |
  | `cancels a scheduled plan, once` | `op.cancelPlan(id, 'Postponed')` twice | the board's state `cancelled`; the plan's journal adds `cancelled`, `Postponed`; then `Plan <id> is cancelled: only a scheduled plan can be cancelled.` |
  | `End now takes a running plan only, and a change needs a known plan and a reason` | on a scheduled plan | `Plan <id> is scheduled: only a running plan can be ended.`, `A reason is required.` (a blank cancel), `There is no plan p-999999.` |
  | `links a silence without moving the revision, and refuses no node, an unknown node or silence` | `linkSilence(await silence([a]), [a])` | resolves, the revision unchanged; `A silence link needs a node.`, `<unknown> is not in the inventory`, `No silence has the id no-such-silence` |
  | `every write moves the revision` | note, logbook entry, action, claim, release, visit, plan, cancel, in turn | the revision goes up at each |
  | `the journal finds by text, node, chip, author and plan, newest first, a page at a time` | jdoe's note `Fan noisy` on `a`, jdoe's logbook entry `Fan swapped` on `b` (serial `SN-42`), mlefevre's note `Checked fan` on `c`; `since` before them | total 3, newest first; `fan` finds 3, `sn-42` 1, `b`'s name 1; chip `logbook` 1, `notes` 2; by `mlefevre` 1; hosts `[a]` 1; offset 1, limit 1 gives one entry and a total of 3; `authors` is `['jdoe', 'mlefevre']` |
  | `the thread of nodes since a time, oldest first` | notes `first` on `[a]`, `second` on `[a, b]`, `elsewhere` on `[c]` | `thread([a], before)` gives `first`, `second`, and `more` false |
  | `a viewer's board has no text, no title, no plan reason and no first-seen time` | jdoe's note, return, plan and first-seen key on `a` | for akim: `last_updates[a].text`, the return's `text` and `title` and the plan's `reason` null, `first_seen` `{}`; jdoe's board has them |
  | `a viewer is refused the journal and the thread` | | `The journal holds notes and reasons: operators only.`, `The thread holds notes and reasons: operators only.` |
  | `a viewer's first-seen report changes nothing` | `viewer.reportFirstSeen(now, [k])` | resolves; jdoe's `first_seen` has no `k` |
  | `an unknown node has no record` | `op.host(unknown)` | `<unknown> is not in the inventory` |

- [ ] **Step 1: Write** `src/store/contract.ts`, then `src/sim/store.test.ts`. The latter runs `storeContract('the simulated store', …)`, with a harness that, for each case:
  - builds `createWorld(Date.UTC(2026, 11, 11, 9, 0, 0))`;
  - takes `free` and `notSlurm` among the hosts that no entry, claim or plan of the world names;
  - gives `now: () => w.now`, `as: (who) => simStore(w, who)` and `unknown: 'c999'`, with a check that the inventory lacks it;
  - makes a silence with `silence(w, { hosts, endsAt: w.now + 3_600_000, comment: 'contract' }, 'jdoe')`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/store.test.ts`. Expected: PASS at once, since S2 changes no behaviour. A case that fails is wrong, not the store: correct it to what the store does. If what the store does looks wrong, it goes in the pull request as a question, never as a fix in S2.
- [ ] **Step 3: Prove the suite bites.** Change `A note needs a node.` in `src/store/checks.ts`, run the file: the case on refused notes fails. Undo it.
- [ ] **Step 4: Update the docs.**
  - `CLAUDE.md`, "Layout": a line for `src/store/`: the store's rules, plain TypeScript that the simulator calls now and the server from S3 (`checks.ts`, `claims.ts`, `plans.ts`, `board.ts`, `roles.ts`, `entries.ts`); `operations.ts` types the store's operations and `contract.ts` drives them, run on the simulated store by `src/sim/store.test.ts`. The `src/sim/` line gains `store.ts`, the store's operations on the world, for one user.
  - `CLAUDE.md`, "Rules that must keep holding": a bullet saying the store's rules are written once, in `src/store/`: the simulator calls them, and every store implementation passes `contract.ts`.
  - `README.md`, "Phase 2": "its wire format is in `src/data/wire.ts`" gains ", its rules in `src/store/`".
- [ ] **Step 5: Run** `make check`. Expected: PASS.
- [ ] **Step 6: Commit.** `test(store): the store's contract suite, run on the simulated store`

---

## Before the pull request

- Merge the latest `origin/main` with a merge commit ("Overlaps").
- Run these bare: `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-test` and `make test-screens` (`SCREENS_BASE=origin/main`, the default).
- Run the store's tests on a CPU capped as a GitHub runner is. Raise a case's timeout only if it nears Vitest's 5 s:

  ```bash
  flock /tmp/bbui-e2e.lock docker run --rm --cpus=0.45 -v "$PWD:/workspace" \
    -v "$PWD/.git:/workspace/.git:ro" -w /workspace \
    -u "$(id -u):$(id -g)" -e HOME=/home/node bluebanquise-ui-dev:latest \
    pnpm vitest run src/sim/store.test.ts src/store
  ```

- The final review covers the whole branch: each `move` commit with `--color-moved`, and each change commit against the tests that hold it.
- The pull request carries `Closes #130`, the checks run, `make test-screens`'s result in place of screenshots (no screen changes), the review's outcome, and the list of moves with their commits.

## Overlaps

- **#165** (outside pull request, fork branch `fix/drain-queue`, #148, open; the maintainer decides on it) changes `src/sim/jobs.ts`, `src/sim/planner.ts` and `src/sim/planner.test.ts`. In `planner.ts` it changes `busyPlan`'s comment and `bringBack`: a Drain only plan's node still drained after the resume, and not resumed, is held. That is Task 3's ground. Tasks 1, 2, 4, 5 and 6 do not touch it.
  - **Merged before Task 3:** merge `origin/main` first. Task 3's in-place step reads #165's check through `nodeOf(name).drain !== null`. The move carries it into `src/store/plans.ts` as `stillDrained(plan: StorePlan, resumed: readonly string[], nodeOf): string[]`, empty for a plan that is not Drain only, and `bringBack` adds it to what it gives. #165's test (`held: ['c035', 'c036']`) pins it, as it is. `plans.test.ts` gains `a Drain only plan holds a node someone drained again`.
  - **Merged after Task 3, before the pull request:** merge `origin/main`, take #165's lines into `bringBack` as it now reads, then move them into `stillDrained` in a commit of their own: `refactor(store): move the held rule of a Drain only plan to src/store/`.
  - **Merged after S2:** #165's `bringBack` change lands in `src/store/plans.ts` and `src/sim/planner.ts`. The maintainer tells the contributor on #165.
- **#208** (another session: `src/sim/supervision.ts`, `src/sim/metrics.ts`, maybe `src/sim/scenarios.ts`): S2 changes none of these files. `scenarios.ts` calls `startPlanNow` and `endPlanNow`, whose signatures S2 keeps. Merge `origin/main` before the final checks.
- At the start, check the open pull requests and the `in progress` issues for `src/sim/bbui.ts`, `planner.ts`, `serialize/bbui.ts`, `index.ts`, `world.ts` and `eslint.config.js` (CLAUDE.md, "Working from the issues", step 2).

## What S2 leaves, and to whom

- **The catch-up rule, `waiting` and Start now: S5.** The simulator runs each step on a world timer at its time, so nothing would call them (spec corrected).
- **The preferences and configuration validation: S6.** The validators of `src/app/preferences.ts`, `src/config.ts` and `src/components/nodeMapStyle.ts` check what the browser reads from `localStorage` and `config.json`, and nothing else calls them before S6 (spec corrected).
- **The first-seen rule and the silence links' expiry** stay the simulator's. Their state is a map and a list in the world, and rows the server's SQL handles. The suite pins first-seen; the expiry is the worker's (S5).
- **A claim node's "clear"** stays the simulator's: it reads the world's hosts. S5's worker reads the summaries through `productionOf`. The shared rule is the claim's: every node clear (`endedClaims`).
- **`bbuiHost`, `journalPage` and `threadOf`** stay in `src/sim/serialize/bbui.ts`. The server answers them with SQL, and the suite pins what they answer.
- **Three differences between the simulated store and spec section 3,** which the suite leaves out. S4 adds each case and decides how the simulated store meets it:
  - a viewer's writes: the simulated store takes them (the UI disables them, and the Director writes as named users whatever role the page shows). The server answers 403;
  - a viewer's host record: the simulated store gives it whole (the UI locks the host page for a viewer). Section 3 says filtered;
  - a viewer's first-seen report: the simulated store ignores it, and the server answers 403 (`wire.ts`). The suite pins "resolves, changes nothing". S4's transport either does not send it for a viewer, as `StoreActions.reportFirstSeen` documents, or the case accepts a refusal.
- **Error statuses: S4.** The simulated store's errors carry their message only. S4 gives them their status when its routes map them, and checks the statuses in its route tests.
- **`Identity` and `StoreRole`** stay in `src/data/source.ts`. `src/store/` imports them as types, erased at build. S3 makes the server's first `Identity`, and moves them into `roles.ts` if its typecheck wants them away from React.

## Calls this plan makes

1. **`src/store/` layout,** one responsibility per file: `entries.ts` (the entry and its ids), `claims.ts`, `checks.ts`, `plans.ts`, `board.ts`, `roles.ts`, `operations.ts`, `contract.ts`. No validation file: see 2.
2. **`src/data/validate.ts` stays where it is,** importers unchanged, and `checks.ts` calls it. It also holds the packs' checks (Supervision's 1000 characters, Slurm's 200 with `[<user>] `), which the simulated packs, the lab's site and the dialogs call. The spec's own "Language" row lists it as shared, apart from the store's rules. A move would touch some twenty importers for no new caller, and a re-export would be an indirection with no user. `src/data/plans.ts` stays too, for the same reason: the plan dialog checks with it.
3. **Change in place, then move as it is, then test:** three commits per rule, so a reviewer checks "moved as it is" with `--color-moved`, and the change against the tests that held it.
4. **The checks take `known: (host) => boolean`** and word the unknown host themselves, with today's text. The simulator answers from its inventory, the server from `known_hosts`.
5. **The plan's node rules read a `PlanNode`:** the maintenance (who, why), the drain reason, the checks. That is what the simulator reads off its hosts today, and what Supervision's and Slurm's summaries carry, so S5 builds it from them. They move now, because the simulator calls them and the spec's tests ask for the return's rows. `PLAN_USER` stays `bbui`, as section 3 signs the drains.
6. **`dueStep` is the simulator's timer guard:** it replaces the state check, and the epoch check stays the simulator's. The two agree on every timer the simulator sets (Task 3, Step 1), and S5's worker asks the same question on each tick.
7. **The simulator keeps its world API.** `addNote(w, …)`, `claimHosts`, `createPlan`, `boardOf(w, …)` and the rest keep their signatures, so the Director, the lab's site, the baseline, the scenarios and the tests call them as today.
8. **The operations are the wire, not the model.** The suite checks what a store answers, before a normalizer drops what it cannot read. S4's HTTP side is one `fetch` per operation, and `storeHttp.ts` normalizes on top.
9. **One simulated store, `simStore(w, who)`, which the `DataSource` uses.** The suite then drives the code the demo runs, the viewer's refusals included. The `DataSource`'s writes keep their `user` and call it with that user and the role shown.
10. **The suite's callers are the lab's accounts,** so S4 can run it on the lab's users file. It asserts no exact time and only counts it causes, so the simulated world's baseline and the server's empty database both pass it.
11. **The determinism messages speak to both directories,** and keep the words the existing test asserts.
12. **`board.ts` exports `iso`,** the wire's time format, and the simulator's serializer imports it for the host record and the journal: one `iso`, and the moves stay pure.

## Questions for the maintainer

1. **#165 and Task 3.** #165 changes the very return that Task 3 reshapes.
   - A. Decide on #165 before Task 3 starts, while Tasks 1 and 2 go ahead. **Recommended:** merged first, its rule moves with the rest and its test pins it, and the contributor does not rebase onto moved code.
   - B. Build S2 now, and #165 rebases onto `src/store/plans.ts` afterwards.
   - C. Hold all of S2 until #165 is settled.
2. **What S2 leaves to S5 and S6** (the corrected spec: the catch-up rule with S5, the preferences and configuration validation with S6).
   - A. As corrected. **Recommended:** in S2, nothing would call either, and the repository refuses code without a user.
   - B. Move the preferences and configuration validation in S2 anyway, as the approved spec listed it, and leave the catch-up rule to S5.

## What I could not check

- **Context7 was out of quota,** so no library documentation was checked for this plan. It uses only what the repository's tests and code already use: Vitest's `describe`, `it`, `it.each`, `beforeEach`, `beforeAll` and `expect` with `toBe`, `toEqual`, `toMatch`, `toContain`; ESLint's `lintText`; TypeScript's `satisfies`. Refusals go through `refusal`, not `toThrow`, so no case leans on how `toThrow` compares messages.
- **That `satisfies` gives `simStore`'s methods their parameter types** from `StoreOperations` while keeping their plain return types for `index.ts`. `make typecheck` shows it in Task 5. The fallback is an explicit `SimStore` type, with the methods' return types spelled out.
- **How long `createWorld` takes per case on a capped CPU,** 25 times in the suite. "Before the pull request" measures it.
- **That the baseline leaves four Slurm nodes and one other node named by nothing.** The harness asserts it.
