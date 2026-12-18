# Host page rework, PR 4: one to-do card, and Drain as step 1, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merge the Needs attention band and the Back to production card into one to-do card on the Overview, shown only out of production, with Drain as the first counted step on a Slurm node.

**Architecture:** Three layers, one task each:
- **The step rules**, in `src/data/production.ts`, gain `drain` and read steps by id, never by position.
- **The card**, `TodoCard`, replaces `BackToProduction`'s frame. It shows a folded line of done steps, then the remaining steps.
- **The band goes.** A slim `NextLine` takes its place above the tabs, so the run's status and the way back to the card stay on every tab until PR 5 moves the line into the compact header.

**Tech Stack:** React 19, TypeScript, Cosmos 0.14 (`SectionCard` with `id`, `title`, `icon`, `badge`, `action`, `accent`; `Badge`; `Button`), Vitest + RTL, Playwright. Containers only.

**Spec:** `docs/superpowers/specs/2026-12-18-host-page-rework-design.md`, §4 (the to-do card) and §7b (Drain).

## Global Constraints

- **The step order on a Slurm node** is `drain`, `record`, `probe`, `ack`, `endMaint`, `resume`: 6 steps. A node outside Slurm (`hasSlurmStep` false) has `record`, `probe`, `ack`, `endMaint`: 4 steps.
- **Drain's state** (§7b):
  - `done` when fresh Slurm says `drain` or `down` (`slurmOut`);
  - `todo` when fresh Slurm says `idle`, `mix` or `alloc`;
  - `unknown` when Slurm is stale;
  - never `blocked`.
- **Resume's state:** `done` only when Slurm takes jobs **and** `probe`, `ack` and `endMaint` are `done`. Otherwise it follows today's rules: `unknown` when stale, `todo` once the three are done, else blocked by `Once Supervision is clear.`.
- **Gating:** neither `record` nor `drain` gates another step. The gating of `ack`, `endMaint` and `resume` reads `probe`, `ack` and `endMaint` only, **by id**.
- **No read of a step by its position**, anywhere in `src/`. Look it up by id.
- **Drain's words:**
  - title `Drain it in Slurm`;
  - the sub-line while left to do: `Still takes jobs: drain it before you touch the BMC` when a failing probe's id is `bmc`, else `Still takes jobs: drain it before the repair`;
  - the action `menuLabel('drain')`, which opens the `drain` dialog;
  - once done, the fact `Drained <ago> by <who>: <reason>`, or `Down since <when>: <reason>`. Each appends `: <reason>` only when the reason is not empty, and `by <who>` only when there is one.
  - While the run is draining: `Draining…`.
- **Take out of production** (`TAKE_OUT_STEPS`: drain, then Start maintenance) does not change. Operations' 10.4 reuses it.
- **`productionOf` and `toHandle` do not change.** 3b's `verdict.ts` reads them.
- **`src/pages/operations/stages.ts`** gets two changes only:
  - the key `drain` in `STEP_NAMES` (`actionName('slurm', 'drain')`), without touching the declaration, which 10.4 exports;
  - `isReady`, which reads `record` and `probe` by id.
- **Keep Operations 10.4's silences lines** in `Host.tsx` if they are on main when a task runs. Keep `buttonItems.test.tsx:178`'s menu context as main has it.
- **The card's accent intent** is `warning`. If `src/data/verdict.ts` (3b) is on main when Task 2 runs, use its intent out of production instead. Ruling: 3b may land after this PR.
- **"I'm on it" is not drawn in the card.** `ClaimLine` already shows it under the header, and the spec's anti-goal is a fact said twice on one screen. Ruling: the mockup's card button came from a direction whose header had none.
- **Copy, commits and PR** are in English, in Conventional Commits, with no mention of any tool. Commit messages go through a file and `git commit -F`. Never amend, rebase, reset or stash.

## Review Focus

1. **A node that still takes jobs (c330).** It reads `1 of 6 done`, with Drain first and primary in the danger look, and Resume blocked. After the drain, it reads `2 of 6 done`. Pinned in Task 1 (rules) and Task 2 (card).
2. **The run starts with Drain** when Drain is left to do. `Run the remaining steps` stays blocked until the record is written: `Write down what was done first (step 2).` on a Slurm node, `(step 1)` outside Slurm. Pinned in Task 1.
3. **Operations' Now** counts a node ready to finish once `record` and `probe` are done, whether it is drained or still takes jobs. Pinned in Task 1 (two `stagesOf` tests).
4. **Focus.** The step's button disappears, then the focus goes to the next step's button, else to Run, else to the card's `h2`. When the card unmounts while it holds the focus, the focus goes to the page's `h1`. The hash `#back-to-production` focuses the card's `h2`. Pinned in Task 2.
5. **The run on another tab.** Started on the Overview, it still shows its status and its Stop button on the Logs or Journal tab, through `NextLine`. Pinned in Task 3 (Host test and e2e).

---

### Task 1: Drain in the step rules, and every step read by id

**Files:**
- Modify:
  - `src/data/production.ts`: `StepId`, `productionSteps`, and the id-based gating;
  - `src/data/production.test.ts`.
- Modify:
  - `src/pages/operations/stages.ts`: `STEP_NAMES.drain` and `isReady` by id;
  - `src/pages/operations/stages.test.ts`.
- Modify `src/pages/host/production.ts`:
  - line ~69: the drain suggestion is gone, since the step replaces it;
  - `runBlockedReason`: the record looked up by id, with its own number in the text;
  - the `useStepRun` comment "steps 2 to 5".
  - Also `src/pages/host/production.test.ts`.
- Modify `src/pages/Host.tsx:~284`: `record` is the step with id `record`.
- Modify `src/pages/host/BackToProduction.tsx`, so the current card still compiles and shows Drain: `TITLES.drain`, `BUTTONS.drain` (dialog `drain`), `WHILE_RUNNING.drain`, and `reasonOf` for Drain (todo sub-line and done fact). Task 2 replaces this card. Also update `BackToProduction.test.tsx` only where a 5-step fixture must now hold 6 steps.
- Modify `src/pages/host/useStepRun.ts`, if its total or numbering assumes 5 (check `total: steps.at(-1)?.number`; run steps are numbered by their position among all the steps, so `resume` is 6).

**Interfaces:**
- Produces:
  - `StepId = 'drain' | 'record' | 'probe' | 'ack' | 'endMaint' | 'resume'`;
  - `RunStepId` keeps its form (`Exclude<StepId, 'record'> | 'drain' | 'maintStart'`), and `drain` is already in it;
  - `runStepsOf` numbers each run step by its position among all steps: drain 1, record 2 (not a run step), probe 3, and so on.

- [ ] **Step 1: Write the failing tests**

In `src/data/production.test.ts`:
- **The step order.** It replaces the 5-step order test:
  - on c017: `ids(c017)` is `['drain:done', 'record:todo', 'probe:failed', 'ack:blocked', 'endMaint:done', 'resume:blocked']`;
  - on c330 with `events: []`: `drain:todo` first and `resume:blocked`, and `stepsDone` is 1;
  - c330 drained (`withHost` with `slurm: 'drain'`): Drain is `done`, `stepsDone` is 2, and Resume is still `blocked` with `Once Supervision is clear.`;
  - io01 (no Slurm): 4 ids, with no `drain` and no `resume`;
  - stale-slurm: Drain is `unknown`.
- **Resume.** A node with Slurm `idle` where probe, ack and endMaint are not all done: Resume is not `done`.
- **The gating.** Drain `todo` and record `todo` do not block `ack` once the probes pass.
- **Rewritten index-based assertions.** Rewrite the existing ones (`steps[2..4]`, `slice(1,4)`, `steps[4]`) to look up by id.

In `src/pages/operations/stages.test.ts`, under `'ready to finish'`:
- a drained Slurm node with record and probe done is ready;
- a node still taking jobs (Drain `todo`) with record and probe done is also ready.

Both fail today, because `isReady` reads `steps[0]` and `steps[1]`.

In `src/pages/host/production.test.ts`:
- `runBlockedReason` on a Slurm node with no record gives `Write down what was done first (step 2).`;
- on io01 it gives `(step 1)`;
- `runStepsOf` numbers `resume` 6 on c017;
- `productionFacts` no longer returns a `drain` suggestion.

In `src/pages/Host.test.tsx`, one test: on c017 with a note written, the Resume dialog (or wherever `record` is shown) gets the record. It fails today, since `steps[0]` is now Drain.

- [ ] **Step 2: Run them, and check that they fail**

Run: `./devctl run pnpm exec vitest run src/data/production.test.ts src/pages/operations/stages.test.ts src/pages/host/production.test.ts src/pages/Host.test.tsx`
Expected: FAIL. The order, the readiness and the step numbers are wrong for the reasons above.

- [ ] **Step 3: Implement** the Global Constraints' rules, the by-id reads, and the Drain words in the current card.

- [ ] **Step 4: Run them, then the whole check**

Run: the same files, then `make check`.
Expected: PASS. A test that times out under load is rerun once.

- [ ] **Step 5: Commit**

The message is `feat(production): Drain as the first step back to production`. Its body says that steps are read by id.

### Task 2: `TodoCard`, the to-do card on the Overview

**Files:**
- Create `src/pages/host/TodoCard.tsx` and `src/pages/host/TodoCard.test.tsx`, from `BackToProduction.tsx` and its test. Move the code; do not copy it.
- Delete `src/pages/host/BackToProduction.tsx` and its test, once `TodoCard` holds what still holds.
- Modify `src/pages/host/OverviewTab.tsx`. The card is no longer the head of the left column: it is a full-width block right after the tiles. The `backToProduction` slot becomes `todo`.
- Modify `src/pages/Host.tsx`, for the props and the hash focus.
- Modify `src/pages/host/production.ts`. `productionFacts` goes, or shrinks to what the card still needs (Start maintenance's condition). Its facts list goes: done steps carry those facts.
- Modify `src/pages/host/buttonItems.test.tsx`. Render `TodoCard`. The card kinds become `['ack', 'drain', 'maintStart', 'maintStop', 'note', 'resume']`, and `drain` now comes from the step.
- Modify `docs/cosmos-ports.md`, with rows for the step marks with the folded done line, and for the segmented progress.

**Interfaces:**
- Consumes: Task 1's 6-step list.
- Produces: `TodoCard({ input, steps, running, intent, onOpen, onProbe, onRun, onStop, headingRef })`. It drops `facts` and `suggestions`. `intent` is the accent, `warning` until 3b.

**The card** (spec §4):
- A `SectionCard` with `id="back-to-production"`, title `Back to production`, `icon` `ListChecks` (lucide), and `accent` set to `intent`.
- Its `badge` reads `<K> of <T> done`. Then comes a segmented progress: T segments, K filled, built in BB UI, with an `aria-label="Steps done"` of `K of T`.
- Its `action` is today's header right side: `Run the remaining steps` (soft variant), with the blocked reason under it, or Stop while the card's run goes.
  - While a run goes, the run's status line (`RunLine`, the live region) replaces the blocked reason.
- **Rows, in order:**
  1. **The folded done line**, when at least one step is done:
     - a check mark, then the done steps' facts joined by ` · `;
     - each fact is the step's done sub-line: Drain's fact; `Written <ago> by <by>: <text>` for the record; `Last pass <ago>: every check passed`; `No latched error`; `Not in maintenance`;
     - at the end, when Supervision is fresh and the host is not in maintenance: the word `optional`, then a ghost button `menuLabel('maintStart')`, which opens `maintStart`.
  2. **Each remaining step** (not done):
     - its number among all the steps, its title, its sub-line and its button;
     - today's rules and words: the failed probe in the danger colour; a lock and `blockedBy` for a blocked step, with its button disabled; `unknown` with `noFreshData`;
     - the next step's button is primary, the others secondary;
     - Drain left to do has the danger look.
- **Kept focus rules** (move them, do not rewrite them):
  - `returnFocusFor` and `focusAfter`: the next enabled step button, else Run, else the `h2`;
  - Probe now's focus;
  - Stop's focus;
  - the `sectionRef` cleanup with `focusIfLost`: the page's `h1` when the card unmounts while it holds the focus.
- **The hash.** On the Overview with `location.hash === '#back-to-production'`, once the card has rendered, its `h2` takes the focus and scrolls into view. Out of production only: otherwise the hash is ignored. `Host.tsx`'s existing `cardHeading` and `focusTo` give the mechanism.

- [ ] **Step 1: Port and write the tests in `TodoCard.test.tsx`**

Port every `BackToProduction.test.tsx` test that still holds, with 6-step fixtures. Drop the facts and suggestions tests, and add:
- **c017:** the badge reads `2 of 6 done`. The folded line contains `Drained` and `Not in maintenance` and ends with `optional` and `Start maintenance…`. The remaining rows are numbered 2, 3, 4 and 6.
- **c330:** row 1 is `Drain it in Slurm`, with `Still takes jobs: drain it before you touch the BMC` and a primary `Drain…` button, and the badge reads `1 of 6 done`.
- **The hash:** mounting `/hosts/c017#back-to-production` (in `Host.test.tsx`) focuses the heading `Back to production`.
- **The card-unmount test:** port it, keeping its two cases (the `h1` gets the focus; the body keeps focus it never had).
- **The `id`:** the section has `id="back-to-production"`.

- [ ] **Step 2: Run, and check that they fail** (`TodoCard` is missing).

Run: `./devctl run pnpm exec vitest run src/pages/host/TodoCard.test.tsx src/pages/host/buttonItems.test.tsx src/pages/Host.test.tsx`

- [ ] **Step 3: Implement.** Build `TodoCard` from `BackToProduction`'s code, then wire it into `OverviewTab` and `Host`, delete the old card, and add the `cosmos-ports.md` rows.

- [ ] **Step 4: Run them, then `make check`.** Expected: PASS.

- [ ] **Step 5: Commit.** The message is `feat(host): one to-do card for the way back to production`.

### Task 3: The band goes; `NextLine` keeps the run on every tab

**Files:**
- Delete `src/pages/host/NeedsAttention.tsx` and `src/pages/host/NeedsAttention.test.tsx`.
- Modify `src/pages/host/attention.ts`:
  - keep `attentionRows` and `attentionText`, which the dialogs' reason prefill reads in `Host.tsx`;
  - delete every export that loses its last importer (`rowAction`, `rowId`, `focusAfterRowGone`, …), with its tests in `attention.test.ts`.
- Create `src/pages/host/NextLine.tsx` and `src/pages/host/NextLine.test.tsx`.
- Modify:
  - `src/pages/Host.tsx`: `NextLine` replaces `<NeedsAttention>` above the tabs;
  - `src/pages/host/RunLine.test.tsx`: its band cases move to `NextLine`;
  - `src/pages/Host.test.tsx`;
  - `tests/e2e/host-page.spec.ts`;
  - `tests/e2e/focus.spec.ts`, `roles.spec.ts` and `cards.spec.ts`, only if they read the band.

**`NextLine`** is the line spec §3 gives the compact header. PR 5 moves it there.
- **Shown** on every tab while the node is out of production, or while a run has a view (`run.view !== null`). Hidden otherwise.
- **Contents:** a `div` with `data-next-line`, holding:
  - the word `Next`;
  - the next step's number and title, e.g. `2 Repair it, then write down what was done`;
  - the segmented progress (Task 2's, reused) and `<K> of <T> done`;
  - a link `Back to production on Overview →` to `?tab=overview#back-to-production` that keeps the range. A plain click calls `toSteps` (focus on the card's heading), as today's "N steps to production" link does.
- **While the run has a view:** `RunLine` (the live region, with Stop) replaces the step, progress and link. Its tone is today's band tone: info while it goes, success when done, danger when stopped or failed.

**Lost on purpose** (spec §4): the band's alert rows and their Alertmanager buttons (the Alerts tile names the worst alert and links to `/alerts?q=<host>`), its stale rows and its BMC row (the tiles say them).

- [ ] **Step 1: Write the failing tests**

In `NextLine.test.tsx`:
- c017 out of production shows `Next`, `2`, `Repair it, then write down what was done`, `2 of 6 done` and the link;
- with a run view it shows `RunLine`'s status and Stop instead;
- a healthy node with no run shows nothing.

In `Host.test.tsx`:
- **The band tests are replaced:**
  - no region `Needs attention` on c017;
  - `NextLine` on the Logs tab;
  - the link opens the Overview and focuses the card's heading, a port of `"5 steps to production" opens the Overview…`;
  - the tab order is updated.
- **Resume's reason prefill:** it still holds the first problem's title, a port of `Resume… asks a reason, prefilled with the first row's title`, opening Resume from the card.

In the e2e `host-page.spec.ts`:
- `the band at 390 px` and `at 1340 px` go;
- the focus test on c017/c098 moves to the card's step buttons;
- the c211 and c001 runs follow the run through `NextLine` instead of the band;
- `Stop from the band` becomes `Stop from the next line`.

- [ ] **Step 2: Run, and check that they fail.** Expected: `NextLine` is missing, and the band is still there.

- [ ] **Step 3: Implement.** Write `NextLine`, wire it in `Host.tsx`, delete the band, and trim `attention.ts`.

- [ ] **Step 4: Run** `make check`, then `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make test-e2e`. Expected: PASS. Rerun once under load. Afterwards, remove the root-owned `test-results/` if needed.

- [ ] **Step 5: Commit.** The message is `feat(host): the next step above the tabs, in place of the band`.

### Delivery

- [ ] **The fidelity check**, done by the controller: the card and `NextLine` on c017, c330 and c211 at 2560 and 1920 px, against direction B's to-do card and N6's Next line.
- [ ] **Merge main** with a merge commit. If 3b is on main, give the card the verdict's intent, then run `make check`.
- [ ] **Open the PR:** `feat(host): one to-do card, with Drain as step 1`. Then tell the Tech Lead.
- [ ] **Merge:** green CI and a clean review, then squash-merge. Send the Tech Lead the new main SHA, and tell Operations about the `#back-to-production` anchor.
