# Host page rework, PR 2: one Journal for notes, the logbook and events, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Journal per host merges its notes, its logbook entries and its events. A card on the Overview shows the last 24 h. A Journal tab replaces the Events tab. NotesCard, the Timeline and the logbook table leave the host page.

**Architecture:** `journalOf(input)` in `src/data/hostJournal.ts` is a pure function that merges the three sources into one list, newest first. Two small components render it: `JournalAdd`, the add field, and `JournalLines`, the list. `JournalCard` (Overview) and `JournalPage` (the Journal tab) both use them. A logbook entry still goes through the page's one dialog, which can now take the text the field holds. The sections stay tabs in this PR. Sub-pages are PR 5.

**Tech Stack:** React 19, TypeScript, Cosmos 0.14.0, Vitest, Playwright. Containers only: `make …` and `./devctl …`, never pnpm on the host.

**Spec:** `docs/superpowers/specs/2026-12-18-host-page-rework-design.md`, §5 and Delivery item 2.

**Merging with PR 1 (#87).** PR 1 adds `now: number` to `HostInput`. If it lands before this branch, merge main, and set `now` from the snapshot's `now` in any `HostInput` this branch builds, never from `Date.now()`.

## Global Constraints

- **The sources.** The Journal merges three sources:
  - notes, from `detail.store.notes`;
  - logbook entries, from `detail.store.logbook`;
  - the host's events, from `input.events` (already filtered on the host).
- **The labels.** Each line's source label is written in small capitals, and the word is always there:
  - `NOTE` and `LOGBOOK`;
  - `SUPERVISION`, `SLURM`, `ALERTS` (for `alertmanager`), `OPERATION`, `PROMETHEUS` and `LOKI`.
- **An event's text.** An event reads `<kindLabel(kind)>: <text>`, as the Timeline does today, for example `Error: Failed: dmesg`.
  - One exception: Supervision's on_fail drain reads `drained <host> in Slurm: <reason>`.
  - **An on_fail drain that worked** is an event with `src: 'supervision'` and `kind: 'Action'`, whose text matches `/^on_fail\b.*\b(?:exit|code) 0$/`. The simulator writes two forms of it:
    - the live one, `on_fail exited with code 0` (`src/sim/supervision.ts:69`);
    - the seeded one, `on_fail: scontrol update nodename=c017 state=drain reason="[supervision] dmesg" → exit 0` (`src/sim/baseline.ts:294`).
  - On_fail with any other exit code keeps the pack's words.
  - **`<reason>`, in this order:**
    1. the `reason="…"` inside the text, when there is one;
    2. else `detail.host.slurmReason`, when it starts with `[supervision]`;
    3. else nothing, and the line reads `drained <host> in Slurm`.
- **A logbook line** adds `part <part> · serial <serial> · ticket <ticket>`, keeping only the fields that are set.
- **The card** is a `SectionCard`:
  - title `Journal`, desc `notes, logbook, events · 24 h`, icon `History`;
  - badge `<DemoBadge what="notes and logbook entries" />`;
  - action: a link `All →` to the Journal tab.
  - It shows the lines of the last 24 h (`at >= now − 24 h`), at most 8. With none, it reads `Nothing happened in 24 h`.
- **The add field** is the same on the card and the page:
  - a `Select` with `Note` and `Logbook entry` (`Note` first, and the default), an `Input`, and `Add`;
  - Note mode: the field is named `Add a note for the team`, with the placeholder `Add a note for the team…`;
  - Logbook entry mode: the field is named `What was done`, with the placeholder `What was done…`.
- **The Journal tab** holds:
  - the add field;
  - a `SegmentedControl` named `Show`, with `All`, `Notes`, `Logbook` and `Events`;
  - every line;
  - below, the `Actions` panel (`HostJobs`), moved from the Events tab.
- **The tab** is `journal`, labelled `Journal`, in the place of `events`. `?tab=events` is read as `journal`.
- **Operations' journal** (`nodeHref`) sends a single host to `/hosts/<h>?tab=journal`, logbook entries included.
- **Kept:** `NotesCard.tsx` and `HostEvents.tsx` stay. `/hosts_oldpage/<n>` uses them, and the spec keeps that page as it is.
- **Removed:** `EventsTab.tsx`, `ShortTimeline.tsx`, `Logbook.tsx` and `Logbook.test.tsx`. Nothing else uses them once the tasks below are done.
- **Data flow:** the UI reads `journalOf`, never the simulator. No `Date.now`: the 24 h window uses the snapshot's `now`.
- **Commits:** Conventional Commits, in English, in the maintainer's voice, with no tool attribution and no trailer. Write each message to a file and commit with `git commit -F <file>`. Never amend, rebase or force-push.
- **Checks:**
  - one file: `./devctl run pnpm vitest run <file>`;
  - everything: `make check`;
  - e2e: `UID=$(id -u) GID=$(id -g) flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make test-e2e`.

## Review Focus

1. **A note written on several nodes** shows on each node's Journal, with ` on <set>` after its author, as NotesCard does. Pinned in Task 1 (`set`) and Task 2 (the rendered line).
2. **On_fail when Slurm's reason has changed since.** The node was resumed, then drained by someone else. The line must not show the newer reason as on_fail's. Pinned in Task 1: the live on_fail on the `c017-mockup` fixture, whose reason is `[mlefevre] disk swap`.
3. **A logbook entry, then Cancel.** The field keeps its text when the dialog is cancelled, and clears once the entry is written. Pinned in Task 2.
4. **Old links.** `?tab=events`, from a bookmark, a test or a cached link, opens the Journal tab with the other parameters kept. Pinned in Task 3.
5. **The 24 h boundary.** A line exactly 24 h old shows on the card, and one 1 ms older does not. Pinned in Task 1.

---

### Task 1: `journalOf`, the merge

**Files:**
- Create: `src/data/hostJournal.ts`
- Test: `src/data/hostJournal.test.ts`

**Interfaces:**
- Consumes: `HostInput` (`src/data/production.ts`), `kindLabel` (`src/components/eventLooks.ts`), `fold` (`src/data/nodeset.ts`).
- Produces:

```ts
export type JournalSource = 'note' | 'logbook' | SourceId;
export const JOURNAL_LABELS: Record<JournalSource, string>; // 'NOTE', 'LOGBOOK', 'SUPERVISION', …, alertmanager → 'ALERTS'
export interface JournalLine {
  id: string;            // 'note:<id>', 'logbook:<id>' or 'event:<id>': unique across sources
  source: JournalSource;
  text: string;
  by: string | null;     // null for an automatic event, whose user is its source
  at: number;
  set: string | null;    // a note on several nodes: fold(note.hosts); else null
  entry?: { part: string | null; serial: string | null; ticket: string | null };
}
export type JournalFilter = 'all' | 'notes' | 'logbook' | 'events';
export const JOURNAL_DAY_MS = 24 * 3600 * 1000;
export const JOURNAL_CARD_MAX = 8;
export function journalOf(input: Pick<HostInput, 'detail' | 'events'>): JournalLine[];
export function cardLines(lines: JournalLine[], now: number): JournalLine[];
export function filterLines(lines: JournalLine[], filter: JournalFilter): JournalLine[];
```

`kindLabel` lives in `src/components/`. If importing it into `src/data/` breaks a lint rule, move it to `src/data/hostJournal.ts` and re-export it from `eventLooks.ts`. Do not copy it.

- [ ] **Step 1: Write the failing tests** in `src/data/hostJournal.test.ts`.
  - Build inputs from `hostFixture('c017')` (`src/pages/host/fixtures/hosts.ts`), replacing `detail.store` and `events` with literal values where a case needs exact times.
  - Cases:
    - **`merges notes, logbook entries and events, newest first`.** One of each, at t, t+1 and t+2: three lines in the order event, logbook, note. At an equal `at`, a note comes before a logbook entry, which comes before an event.
    - **`names each line's source`.** The labels `JOURNAL_LABELS.alertmanager === 'ALERTS'` and `JOURNAL_LABELS.note === 'NOTE'`. An event's `source` is its `src`.
    - **`writes an event as its kind and its text`.** An `Error` event with text `Failed: dmesg` gives `Error: Failed: dmesg`.
    - **`writes the seeded on_fail as the drain it did`.** On `hostFixture('c017')`, a line reads exactly `drained c017 in Slurm: [supervision] dmesg`. The reason comes from the event's text.
    - **`writes the live on_fail with Slurm's reason`.** On `hostFixture('c017')`, with a literal event whose text is `on_fail exited with code 0`, the line reads `drained c017 in Slurm: [supervision] dmesg`.
    - **`leaves out a reason Slurm no longer holds`.** On `hostFixture('c017-mockup')`, the same literal event reads exactly `drained c017 in Slurm`. That fixture's Slurm reason is `[mlefevre] disk swap`.
    - **`keeps a failed on_fail in the pack's words`.** `on_fail exited with code 1` reads `Action: on_fail exited with code 1`.
    - **`keeps the author, not an automatic event's pack`.** A note gives `by: 'jdoe'`. The on_fail event, whose `user` is `supervision`, gives `by: null`.
    - **`keeps a logbook entry's fields`.** `entry` equals `{ part: 'PSU', serial: null, ticket: 'RMA-1' }`.
    - **`folds the set of a note on several nodes`.** `hosts: ['c017', 'c018']` gives `set: 'c[017-018]'`. A note on c017 alone gives `set: null`.
    - **`cardLines keeps 24 h and at most 8`.** Ten lines one minute apart give 8. A line at `now − JOURNAL_DAY_MS` is kept, and one at `now − JOURNAL_DAY_MS − 1` is not.
    - **`filterLines`.** `notes` keeps `source === 'note'`, `logbook` keeps `'logbook'`, `events` keeps the rest, and `all` keeps every line.
- [ ] **Step 2: Run and see them fail.** Run `./devctl run pnpm vitest run src/data/hostJournal.test.ts`. Expected: FAIL, because the module does not exist.
- [ ] **Step 3: Implement** `src/data/hostJournal.ts`. Build the three lists in the order notes, logbook, events, then sort them with a stable sort on `at`, descending.
- [ ] **Step 4: Run and see them pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(host): merge a host's notes, logbook and events into one journal`.

### Task 2: the add field, the lines, and a prefilled logbook dialog

**Files:**
- Create: `src/pages/host/JournalAdd.tsx`, `src/pages/host/JournalLines.tsx`, `src/pages/host/Journal.test.tsx`.
- Modify:
  - `src/pages/host/LogbookDialog.tsx`: the props `initialText?: string` and `onAdded?: () => void`;
  - `src/pages/host/HostActionDialogs.tsx`: `DialogRequest` and the logbook branch, line 210;
  - `src/pages/host/LogbookDialog.test.tsx`.

**Interfaces:**
- Consumes: Task 1's `JournalLine` and `JOURNAL_LABELS`.
- Produces:

```ts
// HostActionDialogs.tsx
export type DialogRequest =
  | { kind: Exclude<PageDialog, 'logbook'>; returnFocus?: RefObject<HTMLElement | null> }
  | { kind: 'logbook'; returnFocus?: RefObject<HTMLElement | null>; text?: string; onAdded?: () => void }
  | ({ kind: 'item' } & NodeActionRequest);
/** Opens the logbook dialog with `text` as What was done; `onAdded` runs once the store has the entry. */
export type OpenLogbook = (text: string, onAdded: () => void, returnFocus?: RefObject<HTMLElement | null>) => void;

// JournalAdd.tsx
export function JournalAdd(props: { host: string; onLogbook: OpenLogbook }): JSX.Element;
// JournalLines.tsx
export function JournalLines(props: { host: string; lines: JournalLine[]; now: number }): JSX.Element;
```

- **`JournalAdd`:**
  - A form with, on one line:
    - the `Select`, named `Kind of line`, with `Note` and `Logbook entry`;
    - the `Input` (Global Constraints give its name and placeholder per mode);
    - the button `Add` (variant `secondary`).
  - **Note mode** works as `NotesCard.add` does today:
    - `validateNote`, with the error under the field;
    - `useStoreWrite` with `Note added to <host>`, then `store.addNote([host], text, USER)`;
    - on success, clear the field and focus it.
  - **Logbook entry mode:** `Add` calls `onLogbook(text.trim(), clear, fieldRef)`. `clear` empties the field.
  - **In both modes,** `Add` with an empty field does nothing.
  - **Changing the mode** clears the error and keeps the text.
- **`JournalLines`:**
  - a `ul` named `Journal of <host>`, with one `li` per line;
  - each line shows the source label, the text, the logbook fields when there are any, the author followed by ` on <set>` when `set` is not null, and `RelativeTime` at the end;
  - the label is `text-2xs font-semibold uppercase tracking-wide` in its source's colour, `text-<c>-700 dark:text-<c>-400`. `<c>` is:
    - note `sky`, logbook `violet`;
    - supervision `amber`, slurm `teal`, alertmanager `red`;
    - operation `blue`, prometheus `orange`, loki `emerald`.
- **`LogbookDialog`:**
  - `initialText` fills What was done;
  - `onAdded` runs after a write that went through, before `onClose`.
- **`HostActionDialogs`:** pass `request.text` and `request.onAdded` to the dialog. Step 1's `Logbook entry…` still opens it with neither.

- [ ] **Step 1: Write the failing tests.**
  - **In `Journal.test.tsx`:**
    - **`JournalAdd writes a note, then clears and focuses the field`:**
      - render under the simulator source, as `NotesCard.test.tsx` does;
      - type `swapped the fan`, then press `Add`;
      - the store's notes for c017 hold it, the field is empty and has the focus.
    - **`JournalAdd refuses a note validateNote refuses`.** The error shows under the field, and nothing is written.
    - **`JournalAdd hands the text to the logbook dialog in Logbook entry mode`.** Choose `Logbook entry`, type `PSU swapped`, press `Add`: the mock `onLogbook` gets `'PSU swapped'`.
    - **`JournalAdd keeps the text until the entry is written`:**
      - the field still holds the text after `onLogbook` is called;
      - it is empty once the `onAdded` callback runs (Review Focus 3).
    - **`JournalAdd does nothing on an empty field`.** Check both modes.
    - **`JournalLines draws each line`:**
      - `NOTE` and its text;
      - a logbook line with `part PSU · ticket RMA-1`, and no `serial`;
      - an author followed by ` on c[017-018]` (Review Focus 1);
      - no author on a line where `by` is null.
  - **In `LogbookDialog.test.tsx`:**
    - **`fills What was done with initialText`;**
    - **`calls onAdded once the store has the entry, and not on Cancel`.**
- [ ] **Step 2: Run and see them fail.** Run `./devctl run pnpm vitest run src/pages/host/Journal.test.tsx src/pages/host/LogbookDialog.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the four files.
- [ ] **Step 4: Run and see them pass.** Same command. Expected: PASS. Then run `make check`.
- [ ] **Step 5: Commit** `feat(host): the journal's add field and lines, and a logbook dialog that takes the text`.

### Task 3: the Journal tab

**Files:**
- Create: `src/pages/host/JournalPage.tsx`.
- Modify:
  - `src/pages/host/tabs.ts`: `'events'` becomes `'journal'` at the same place, and `hostTabOf('events')` returns `'journal'`;
  - `src/pages/Host.tsx`: the trigger, the panel, and `openLogbook`;
  - `src/pages/operations/JournalTab.tsx:330-335`: `nodeHref`.
- Delete: `src/pages/host/EventsTab.tsx`.
- Tests:
  - `src/pages/host/tabs.test.ts`;
  - `src/pages/host/OtherTabs.test.tsx`: the `EventsTab` block becomes a `JournalPage` block;
  - `src/pages/Host.test.tsx`: the tab tests;
  - `src/pages/operations/JournalTab.test.tsx:120-130`.

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces: `JournalPage({ input, actions, now, onLogbook }: { input: HostInput; actions: ActionJob[]; now: number; onLogbook: OpenLogbook })`. `HostTab` now includes `'journal'`, not `'events'`.

- **`JournalPage`:**
  - a `Panel` titled `Journal`, sub `Notes, logbook and events of this host`;
  - `help`: `<DemoBadge what="notes and logbook entries" />`;
  - `action`: the `SegmentedControl` named `Show` (size `sm`);
  - in the body: `JournalAdd`, then `JournalLines` with `filterLines(journalOf(input), filter)`. When that is empty, a compact `EmptyState`:
    - `Nothing in this journal yet.` for `All`;
    - `No note yet.`, `No logbook entry yet.` or `No event yet.` for the other filters.
  - Below the panel comes `<HostJobs jobs={actions} now={now} />`.
- **`Host.tsx`:**
  - The trigger reads `Journal`.
  - `openLogbook` is `useCallback((text, onAdded, returnFocus) => setRequest({ kind: 'logbook', text, onAdded, returnFocus }), [])`.
- **`nodeHref`** sends a single host to `/hosts/<h>?tab=journal` for every kind.

- [ ] **Step 1: Write the failing tests.**
  - **`tabs.test.ts`:**
    - `hostTabOf('events') === 'journal'`;
    - `hostTabOf('journal') === 'journal'`;
    - `HOST_TABS` is `overview, probes, metrics, jobs, journal, logs, console, inventory`.
  - **`Host.test.tsx`:**
    - **`?tab=events opens the Journal tab and keeps the range`.** Mount `/hosts/c001?tab=events&range=6h`: the `Journal` tab is selected, and `range=6h` is still in the URL (Review Focus 4).
    - Update every `Events` / `?tab=events` assertion to `Journal` / `?tab=journal`.
  - **`OtherTabs.test.tsx`, `JournalPage`:**
    - it lists a note, a logbook entry and an event;
    - `Notes` in `Show` leaves only the note;
    - `Events` with no event shows `No event yet.`;
    - the `Actions` panel follows.
  - **`JournalTab.test.tsx`:** a single-host note and a logbook entry both link to `/hosts/<h>?tab=journal`.
- [ ] **Step 2: Run and see them fail.** Run `./devctl run pnpm vitest run src/pages/host/tabs.test.ts src/pages/host/OtherTabs.test.tsx src/pages/Host.test.tsx src/pages/operations/JournalTab.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Delete `EventsTab.tsx`, and grep `src/` for `'events'` used as a `HostTab`.
- [ ] **Step 4: Run and see them pass.** Same command, then `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(host): a Journal tab in place of Events`.

### Task 4: the Journal card on the Overview

**Files:**
- Create: `src/pages/host/JournalCard.tsx`.
- Modify:
  - `src/pages/host/OverviewTab.tsx`. `JournalCard` takes the place of `NotesCard` and `ShortTimeline`. It goes right after `StateCard`, before `IdentityCard`, as in the direction B mockup. The prop `onLogbook: OpenLogbook` threads through from `Host.tsx`.
  - `src/pages/host/InventoryTab.tsx`. It loses the logbook and the `onLogbook` prop. Its doc says it holds the inventory and the drift.
  - `src/pages/Host.tsx`. Pass `onLogbook` to `OverviewTab`, and drop `onLogbook` from `InventoryTab`.
- Delete: `src/pages/host/ShortTimeline.tsx`, `src/pages/host/Logbook.tsx`, `src/pages/host/Logbook.test.tsx`.
- Tests:
  - `src/pages/host/OverviewRight.test.tsx`: the `ShortTimeline` block becomes a `JournalCard` block;
  - `src/pages/host/OtherTabs.test.tsx`: `InventoryTab`;
  - `src/pages/Host.test.tsx`: `All events`, and the logbook on Inventory.

**Interfaces:**
- Consumes: Tasks 1 to 3, and `TabLink` for `All →`.
- Produces: `JournalCard({ input, now, onTab, onLogbook }: { input: HostInput; now: number; onTab: (tab: HostTab) => void; onLogbook: OpenLogbook })`.

- **`JournalCard`** follows the Global Constraints for the card.
  - Its lines are `cardLines(journalOf(input), now)`.
  - `All →` is a `TabLink tab="journal"` with the visible text `All`, an arrow, and the accessible name `All journal lines`.
- **What the deleted tests pinned and still holds** moves to the new ones:
  - from `Logbook.test.tsx`: the entry's fields and its author;
  - from the `ShortTimeline` block: the source in capitals, and the link to the full list.

- [ ] **Step 1: Write the failing tests.**
  - **In `OverviewRight.test.tsx`, `JournalCard`:**
    - it shows `Journal`, `notes, logbook, events · 24 h` and the Demo badge;
    - with 10 lines in 24 h, it lists 8;
    - with none in 24 h, it reads `Nothing happened in 24 h`;
    - `All journal lines` opens `?tab=journal` and focuses the `Journal` tab trigger.
  - **In `Host.test.tsx`:**
    - the Overview has no region `Notes` and no `Timeline`;
    - Inventory has no `Logbook of c001` table;
    - step 1's `Logbook entry…` still opens the logbook dialog.
- [ ] **Step 2: Run and see them fail.** Run `./devctl run pnpm vitest run src/pages/host/OverviewRight.test.tsx src/pages/host/OtherTabs.test.tsx src/pages/Host.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** Then delete the three files and grep `src/` for their names.
- [ ] **Step 4: Run and see them pass.** Same command, then `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(host): the Journal card on the Overview, in place of Notes and the Timeline`.

### Task 5: end to end, the docs, and fidelity

**Files:**
- Modify:
  - `tests/e2e/host-page.spec.ts`: the note test;
  - `tests/e2e/cards.spec.ts:92`, `tests/e2e/roles.spec.ts:47`, `tests/e2e/layout.spec.ts:533`: `?tab=events` becomes `?tab=journal`;
  - `README.md`, lines 19 and 23;
  - `docs/cosmos-ports.md`, the `Input` endSlot and `Timeline` entries.

- [ ] **Step 1: e2e.**
  - **Rewrite `a note on c017 shows with jdoe…`:** it goes through the region `Journal` on the Overview. The line holds `NOTE`, the text and `jdoe`, and it is gone after a reload.
  - **Add `a logbook entry written from the Journal shows its part and ticket`:**
    - on c017, choose `Logbook entry` and type `PSU swapped`, then press `Add`;
    - the dialog `Add a logbook entry for c017` opens with What was done filled in;
    - fill Part `PSU` and Ticket or RMA `RMA-1`, then press `Add entry`;
    - the card shows `LOGBOOK`, `PSU swapped` and `part PSU · ticket RMA-1`, and the field is empty.
  - **Add `?tab=events opens the Journal`:** `/hosts/c001?tab=events` shows the selected tab `Journal` and the `Actions` panel.
  - Run e2e under the lock. Expected: all pass.
- [ ] **Step 2: README.**
  - **Line 19:**
    - the Overview's right column reads `State, the Journal, identity and Open in`;
    - the tabs read `… Jobs, Journal, Logs …`;
    - add one sentence: `The Journal merges the host's notes, its logbook and its events, newest first; the Overview card shows the last 24 h, and the Journal tab shows everything, with a filter.`
  - **Line 23:** the logbook is written from the Journal's add field (`Logbook entry`) and lives in the Journal. Drop `(Inventory tab)`.
- [ ] **Step 3: cosmos-ports.md.**
  - In the `Timeline` entry, `ShortTimeline.tsx` becomes `src/pages/host/JournalLines.tsx`. The Journal draws its own lines with the source in coloured small capitals.
  - In the `Input` endSlot entry, name `JournalAdd.tsx` beside `NotesCard.tsx`.
  - The count of open gaps does not change.
- [ ] **Step 4: Fidelity.** The controller does this step, not the implementer.
  - Capture the Journal card on c017 at 2560 × 1440 and 1920 × 1080.
  - Compare each with direction B of `host-page-directions.html` (c017), at the same widths.
  - Write each difference down, with a ruling.
- [ ] **Step 5: Commit** `test(e2e): the journal on the host page` and `docs: the host Journal`, as two commits.

## Rulings in this plan

- **`NotesCard.tsx` and `HostEvents.tsx` stay.** The spec lists NotesCard as removed and keeps `/hosts_oldpage/<n>` as it is, and that page imports both. Keeping the old page wins. Cost if wrong: two files stay until the old page goes.
- **`JournalLine` gains `set`.** It keeps NotesCard's ` on <set>` for a note written on several nodes, a fact the spec's line shape would drop. Cost if wrong: one field to remove.
- **An automatic event has no author.** Its `user` equals its `src`, and the source label already names the pack. This matches the mockup, which shows no author on the SUPERVISION lines. Cost if wrong: one condition.
- **The on_fail reason comes from the event's own text first.** The seeded form carries it. The live form carries none, so the reason then comes from Slurm's current reason, and only while that starts with `[supervision]`. A newer reason is never attributed to on_fail. Cost if wrong: on_fail shows less than it could after a re-drain.
- **The simulator writes on_fail two ways.** I do not align them in this PR: the simulator is the Base BBUI session's, and the Journal reads both. Cost if wrong: one more form to read until the simulator settles on one.
- **An event keeps `<Kind>: <text>`**, as the Timeline wrote it. The mockup's `Error: failed dmesg` is the same shape, and the pack writes `Failed: dmesg`. Cost if wrong: one format string.
- **The logbook goes through the page's one dialog**, with the field's text and an `onAdded` callback, rather than a dialog owned by the card. The page keeps one open dialog. Cost if wrong: a callback in the dialog request.
- **The placeholder follows the mode.** The mockup's `No note yet · Add a note…` would be wrong in Logbook entry mode, and the card already says when nothing happened. Cost if wrong: one string.
- **The Journal card sits after StateCard, before Identity.** PR 3a replaces StateCard and PR 6 sets the final layout. Cost if wrong: one move.
