# Host page rework, PR 1: the 7-day rule for step 1, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When no start time is known, step 1 of Back to production counts only a note or logbook entry from the last 7 days.

**Architecture:** `HostInput` gains `now`, the snapshot's time, so the production rules can tell how old a record is. `productionRecord` drops the records older than 7 days when `leftProductionAt` is null. The hint says so. The host page and Operations' Now read the same rule.

**Tech Stack:** TypeScript, Vitest. Containers only: `make …` and `./devctl …`, never pnpm on the host.

**Spec:** `docs/superpowers/specs/2026-12-18-host-page-rework-design.md`, §7. PRs 2 to 6 are planned after 10.3 merges (the spec's "Before the code").

## Global Constraints

- The window is `RECORD_WINDOW_MS = 7 × 24 × 3600 × 1000`. A record counts when `at >= now − RECORD_WINDOW_MS`.
- The window applies only when `leftProductionAt(input)` is null. With a start time, today's rule holds: a record at or after the start counts, however old.
- The hint is exactly `No start time is known: a note or logbook entry from the last 7 days counts.`
- `now` is `Snapshot.now`, the snapshot's time, never `Date.now()` inside the rules.
- The test on c330 is written first and fails before the change.
- Commits and the PR are in English, in Conventional Commits, with no mention of any tool. A commit message goes through a file and `git commit -F`.

## Review Focus

1. **A start time older than 7 days.** On a host that left production 10 days ago, a note 9 days old still does step 1. The window must not apply when a start time is known. Pinned in Task 1, Step 1, case `start time known`.
2. **The boundary.** A record exactly 7 days old counts, and one 1 ms older does not. Pinned in Task 1, Step 1, case `boundary`.
3. **A logbook entry** within the window counts like a note. Pinned in Task 1, Step 1, case `logbook`.
4. **A caller passing the wrong time.** A constructor that sets `now: 0` would let every record count again, silently. Every constructor must set `now` from its snapshot. The typecheck enforces that the field is present, and the reviewer checks each value.
5. **Operations' Now** shows the same step 1 as the host page, because it calls `productionSteps` with the snapshot's `now` (`stages.ts`).

---

### Task 1: the 7-day window for step 1

**Files:**
- Modify: `src/data/production.ts`:
  - `HostInput` (line 8): add the `now` field;
  - `NO_START_TIME` (line 171): change the text;
  - `productionRecord` (line 179): apply the window.
- Modify: `src/pages/host/fixtures/hosts.ts`. Add a `c330` fixture (`FixtureName`, `HOST_OF`), and set `now: snap.now` in the returned `HostInput`.
- Modify, adding `now` where each one builds a `HostInput`:
  - `src/pages/Host.tsx:69`, from the page's `now` selector;
  - `src/data/runAction.ts:56`, from `snap.now`;
  - `src/pages/operations/stages.ts:183` (`now: snapshot.now`, also added to `Reads`);
  - `src/pages/operations/stages.ts:198`, from `r.now`.
  - Any other construction the typecheck flags.
- Test: `src/data/production.test.ts`, `src/pages/host/BackToProduction.test.tsx:134,144` (the hint's text).

**Interfaces:**
- Produces:
  - `HostInput.now: number`, the snapshot's time in ms;
  - `RECORD_WINDOW_MS`, exported from `src/data/production.ts`;
  - `productionRecord(input: HostInput): ProductionRecord | null`. The signature is unchanged.

- [ ] **Step 1: Write the failing tests in `src/data/production.test.ts`**

Replace the test `with no start time known, any note or logbook entry counts, and step 1 says so` (line 282) with the cases below. Change the hint in the `c145` test (line 210) to the new text. `DAY = 24 * 3600 * 1000`. Each case starts from `hostFixture('c330')` bent with `events: []`, so its Error event has left the ring. Call it `c330`, with `now = c330.now`.

```ts
const HINT = 'No start time is known: a note or logbook entry from the last 7 days counts.';

it('c330 with its Error event out of the ring: the 33-day-old note no longer does step 1', () => {
  const c330 = bend(hostFixture('c330'), { events: [] });
  expect(leftProductionAt(c330)).toBeNull();
  // The seeded firmware note of c[321-352], 33 days old.
  expect(c330.detail.store.notes.some((n) => c330.now - n.at > 30 * DAY)).toBe(true);
  expect(productionRecord(c330)).toBeNull();
  expect(productionSteps(c330)[0]).toMatchObject({ id: 'record', state: 'todo', hint: HINT });
});

it('c330: a note written now does step 1', () => {
  const c330 = bend(hostFixture('c330'), { events: [] });
  const noted = bend(c330, { notes: [{ text: 'BMC reseated', by: 'jdoe', at: c330.now }] });
  expect(productionSteps(noted)[0]).toMatchObject({ id: 'record', state: 'done' });
});

it('boundary: a record exactly 7 days old counts, 1 ms older does not', () => {
  const c330 = bend(hostFixture('c330'), { events: [] });
  const at = c330.now - RECORD_WINDOW_MS;
  expect(productionRecord(bend(c330, { notes: [{ text: 'x', by: 'a', at }] }))).toMatchObject({ at });
  expect(productionRecord(bend(c330, { notes: [{ text: 'x', by: 'a', at: at - 1 }] }))).toBeNull();
});

it('logbook: an entry within the window counts like a note', () => {
  const c330 = bend(hostFixture('c330'), { events: [], notes: [] });
  const entry = { text: 'BMC replaced', part: 'BMC', serial: null, ticket: null, by: 'a', at: c330.now - 2 * DAY };
  expect(productionRecord(bend(c330, { logbook: [entry] }))).toMatchObject({ kind: 'logbook' });
});

it('start time known: a record after the start counts even when older than 7 days', () => {
  const left = hostFixture('c017').now - 10 * DAY;
  const c017 = bend(hostFixture('c017'), {
    events: [],
    host: { latched: false, slurmReasonAt: left },
    notes: [{ text: 'old but after the start', by: 'a', at: left + DAY }],
  });
  expect(leftProductionAt(c017)).toBe(left);
  expect(productionRecord(c017)).toMatchObject({ text: 'old but after the start' });
});
```

Also add `RECORD_WINDOW_MS` to the test's import from `./production`. Change the expected hint in `BackToProduction.test.tsx` (lines 134 and 144) to `HINT`'s text.

- [ ] **Step 2: Run them, and check that they fail for the right reason**

Run: `./devctl run pnpm exec vitest run src/data/production.test.ts src/pages/host/BackToProduction.test.tsx`
Expected: FAIL. The typecheck fails on `c330` (not a `FixtureName`), `.now` (not on `HostInput`) and `RECORD_WINDOW_MS`. Once those exist, the rule cases fail, because the 33-day-old note still does step 1.

- [ ] **Step 3: Implement**

The changes, in order:
1. In `src/data/production.ts`, add `now: number` to `HostInput`, documented as the snapshot's time.
2. Export `RECORD_WINDOW_MS`, and change `NO_START_TIME` to the new hint.
3. In `productionRecord`, when `leftProductionAt(input)` is null, skip the records whose `at` is below `input.now - RECORD_WINDOW_MS`. With a start time, keep today's comparison with the start.
4. Update the JSDoc of `productionRecord`, which today says "any record when it is null".
5. Add the `c330` fixture, and `now` to every `HostInput` constructor listed under Files.
6. Run `make typecheck` until no constructor is left.

- [ ] **Step 4: Run the tests, then the full check**

Run: `./devctl run pnpm exec vitest run src/data/production.test.ts src/pages/host/BackToProduction.test.tsx src/pages/operations`
Expected: PASS.

Run: `make check`
Expected: PASS. Under heavy machine load, a long simulator test can time out at 5 s. Rerun once before treating it as a failure.

- [ ] **Step 5: Commit**

```bash
git add src/data/production.ts src/data/production.test.ts src/pages/host/fixtures/hosts.ts \
  src/pages/host/BackToProduction.test.tsx src/pages/Host.tsx src/data/runAction.ts \
  src/pages/operations/stages.ts
git commit -F <message file>
```

Message: `fix(production): count only a record from the last 7 days when no start time is known`. Body: the c330 case. Once its Error event leaves the ring of 400, the 33-day-old firmware note seeded on c[321-352] ticked step 1.

### Delivery

- [ ] Branch `fix/step1-record-window` from `origin/main`, in its own worktree. Push with `GIT_SSH_COMMAND="ssh -i ~/.ssh/id_ed25519_github -o IdentitiesOnly=yes"`.
- [ ] PR titled as the commit. The body names the spec §7 and the rule shared with Operations' Now.
- [ ] Wait for CI to be green, have the diff reviewed, then squash-merge (the maintainer allows it for BB UI).
- [ ] Tell the Operations session that `HostInput` now has `now`. 10.3 and 10.4 must set it wherever they build one, and their typecheck flags it at the merge.
