# Polish before the user guide: Settings, Overview tiles, a global review, the copy

Date: 2026-12-14. Status: approved by the maintainer's overnight delegation. The maintainer asked me to run the brainstorm alone and decide. Every call below is mine, made from the maintainer's notes of 2026-12-14, and the morning report lists them.

## Why

The settings and alerting batch (PRs #36 to #41) is merged. Before the Zensical user guide takes a screenshot of every screen, the screens have to be right. The maintainer's notes after using the demo:

- Settings is a first draft. "Appearance" in Preferences duplicates the Customize drawer and is not useful. The tabs are good; the rest needs a full redesign.
- Every written string needs a re-read with the humanizer. The " · " separator, as in "data 20 seconds ago · v1.0.0", reads as machine-written.
- "v1.0.0" on the Overview Slurm tile means nothing to a reader. "data now" on the Alertmanager tile means nothing either. A small indicator in the tile, with the time in a tooltip, would say more.
- A global pass over small and big improvements before the guide.
- Cosmos components first. What Cosmos lacks is built in the app, and the generic pieces are proposed for Cosmos.

## Goals

1. **Settings, redone.** Same two tabs, a real settings layout, no duplicated appearance, and an explicit save for the admin configuration.
2. **Overview source tiles.** Freshness becomes a status dot with a tooltip. The version moves out of the tile body.
3. **A global review.** One fresh review of the whole app, plus the minors deferred during the last batch. Fix what is a bug, an accessibility failure or an inconsistency. List the rest.
4. **The copy.** Every user-visible string re-read with the humanizer rules: no " · " separators, no em dashes in prose, one spelling (American English), sentence case.
5. **Cosmos ports, proposed.** A document listing each Cosmos gap the app worked around, with the API I would propose. No change to the Cosmos repository: its merge and publish wait for the maintainer.

## Non-goals

- The user guide: next.
- The Overview card layout (item 2) and real sources (phase 2).
- New features. Phase 7 only changes what exists.
- Changing a BlueBanquise rule the README lists (staleness at three refresh intervals, and so on).

## Anti-goals

- A settings change that a viewer or an operator can make to the admin configuration.
- An admin change applied while it is half typed, for example a link URL that is valid after each keystroke but not the one meant.
- Leaving Settings with unsaved admin changes and losing them without a word.
- A status shown by colour alone.
- A copy pass that changes what a string says rather than how it reads.

## Constraints

- Everything from the previous batch's constraints still holds: Cosmos 0.12 only, a deterministic simulator, wire → normalize → model, no dead code, and a failing test before each bug fix.
- The README rules ("The BlueBanquise rules the UI keeps") do not change. `isStale` stays `now - asOf > 3 × refresh`.
- What users already stored keeps working: `bbui.preferences`, `bbui.appearance`, `bbui.config`, `bbui.sources`.

## Approaches

**Settings layout.**
- **A: keep the two top tabs, and give each tab one column of sections in the classic settings form.** A label and description sit on the left, the control on the right (Cosmos `FormRow`, inside `SectionCard`). A sticky list of the tab's sections sits on the left on wide screens (Cosmos `StickyScrollNav`).
- **B:** a vertical tab rail with one section per tab (Cosmos `Tabs orientation="vertical"`).
- **C:** a side navigation with a route per section.

I picked A. The maintainer likes the tabs and wants them improved, not replaced. One column of rows reads top to bottom, as settings pages do. Today's two-column grid of cards makes the eye jump. B and C hide the other sections behind clicks, while the whole page holds about 25 controls.

**Admin saving.**
- **A:** a draft with Save and Discard, a sticky footer showing unsaved changes, and a confirmation before leaving with unsaved changes.
- **B:** keep applying each valid keystroke.

I picked A. B applies values the admin never meant: each prefix of a URL is a valid URL. Preferences stay instant: they are personal, small and safe to apply at once.

**Tile freshness.**
- **A:** a status dot next to the tile name, with the age, the refresh interval and the version in a tooltip.
- **B:** a spinner while each poll is in flight.
- **C:** keep the text and drop the version.

I picked A. A spinner flickers six times every five seconds and says "loading", not "fresh". The dot is calm, and it pairs with the "Stale" badge the tile already has.

## Design

### 1. Settings

**Page.**
- The `PageHeader` keeps its title. Its description becomes "Your preferences, and the cluster configuration for an admin".
- The two tabs stay, with the tab in `?tab=`. Switching tabs replaces the history entry and keeps the other parameters (today it pushes and drops them).
- Each tab is one column, `max-w-3xl`. On `lg` and wider, a `StickyScrollNav` lists the tab's sections on the left.

**Preferences tab.** The sections are, in order:
- **Time:**
  - "Show times in": Local or UTC.
  - "Default chart range": the PR 6 Charts setting, moved here.
- **Notifications:** the four controls and "Send a test", as rows. The support state, for example "needs HTTPS", shows as the row's description, not as a separate block.
- **Keyboard:** the switch, the short list, and "Show all".
- **Saved filters:** the list, as today, inside the new section frame.
- **Appearance:** one Cosmos `ActionPanel` row. The text reads "Theme, colours, font, density and layout are in Customize, in the top bar." The button "Open Customize" opens the Customize drawer. The Shell exposes `openCustomizer()` through a small context.
- The `AppearanceSettings` card goes. The appearance keeps its storage and the drawer stays the one place to change it.

**Configuration tab, admin.**
- The banner stays and is rewritten. It says that changes are saved in this browser only and that a real deployment reads `config.json`.
- **Cluster**, **Slurm** and **Links** become rows.
- **Data sources** keeps its "Simulated" badge and its Test buttons (Director only), as rows.
- **The draft.** Every field edits a draft. A sticky footer appears when the draft differs from what is applied:
  - it shows a Cosmos `UnsavedIndicator` and the buttons Discard and Save;
  - Save is disabled while a field has an error, and applies the whole draft at once;
  - Discard restores the applied values.
- **Leaving with unsaved changes**, to another tab, page or route, asks first. The Cosmos `Modal.Alert` reads "Discard unsaved changes?", with the buttons "Keep editing" and "Discard". It uses react-router `useBlocker`. A reload or a closed tab uses `beforeunload`.
- Two `ActionPanel` rows close the tab: "Download config.json" and "Back to the deployed config". The second asks first, since it clears every override of `config.json`. The data sources stay, as today, because they are not part of `config.json`.

**Configuration tab, not admin.** It shows the same `EmptyState` as today with the lock, and the copy is rewritten. The maintainer chose this on 2026-12-14.

### 2. Overview source tiles

- **The dot.** Each tile shows a Cosmos `HealthDot` right after its name.
  - `OK` when the source answers and is not stale;
  - `CRIT` when it is stale, by the README rule, unchanged;
  - `UNKNOWN` when it does not answer.
  - The dot never pulses: six pulsing dots on a wall screen are noise.
- **The tooltip.** The dot is focusable and has a Cosmos `Tooltip`. Its text says the time of the data in the chosen zone, its age, the refresh interval and the version, for example: "Data from 14:32:05, 9 seconds ago. Refreshes every 30 s. Slurm pack 1.0.0."
  - For Alertmanager, Prometheus and Loki, the data is the poll itself: "Last answer at 14:32:05."
  - The version shows only when the source gives one.
- **The line goes.** "data N ago · vX" disappears from the tile body.
- **Status is not colour alone.** The dot's accessible name says the same as the tooltip. The "Stale" badge stays as text.

### 3. A global review

- **One fresh review of the whole app on the most capable model.** It uses the demo in a real browser, as a viewer, an operator and an admin, plus the code. It looks for:
  - bugs;
  - accessibility failures: focus, names, contrast, keyboard;
  - inconsistencies between pages: wording, empty states, loading states, table conventions;
  - anything a reasonable operator would trip on.
- **The deferred minors of the last batch** (the ledger's "phase 7" lines) join its list. One already known: `ReasonDialog`'s initial focus, with the same Cosmos `Modal` trap as the Save filter dialog.
- **Triage.**
  - Fix in this phase: bugs, accessibility failures, and inconsistencies that cost little.
  - The rest goes to a short list in the morning report.

### 4. The copy

- Every user-visible string in `src/` gets the humanizer pass, including notification titles and bodies, banners, empty states, tooltips, the simulator's probe text and the README.
- Rules:
  - **No " · " separator.** Write what the dot stood for. Lists use commas: "3 pending, 2 silenced". Labelled facts become separate items laid out with spacing, or a sentence: "NodeDown on c017", "32 alerts in rack r05".
  - **No em dash in prose.** "—" stays only as the empty-cell placeholder in tables. The en dash used as a zero in Partitions becomes "—" too.
  - **American English**, as the Cosmos API and most strings already use ("color", "customize").
  - **Sentence case.** No "…" in placeholders; real ellipses only for text cut short.
  - **Same meaning.** A string changes how it reads, never what it says.
- Tests that assert a string change with it, in the same commit.

### 5. Cosmos ports, proposed

- `docs/cosmos-ports.md` (committed in BB UI) lists each gap from the README's "Known limitations", plus the ones found during phase 7:
  - the workaround in BB UI, with its file;
  - the Cosmos API I would propose;
  - whether the BB UI workaround can then go.
- Candidates:
  - a `StaleBadge`;
  - a `Modal` `initialFocus` prop;
  - `Menu.Trigger` taking a Button variant;
  - `HelpOverlay` lowercase letters and `PageDown`;
  - exported `matchesHotkey` and `isTypingTarget`;
  - `data-*` forwarding;
  - the `DataTable` page reset;
  - `Toggle` with its description outside the label;
  - a topbar icon button;
  - a `LineAreaChart` y-domain;
  - a `LogViewer` line click.
- The Cosmos repository is not touched tonight.

## Delivery

One PR each, in this order:

| PR | Branch | Content |
|---|---|---|
| docs | `docs/polish-spec` | this design and its plan |
| 7.1 | `feat/settings-redesign` | goal 1 |
| 7.2 | `feat/source-freshness` | goal 2 |
| 7.3 | `fix/global-review` | goal 3 |
| 7.4 | `fix/copy-pass` | goal 4 (last, so it covers every string the others add), plus `docs/cosmos-ports.md` (goal 5) |

## Decisions after the builder check

1. **Order.** PR 6 (the time range) merges before 7.1. Its slice is `charts: { defaultRange: string }` in `bbui.preferences`, default `'30m'`. 7.1 moves its control into Preferences > Time. The stored data does not change.
2. **The draft covers the overrides and the data sources.**
   - Save writes both stores (`bbui.config`, `bbui.sources`) in one go. Discard restores both.
   - A Test button tests the value in the field, saved or not, because an admin checks a URL before saving it.
3. **The dot shows freshness only, never the cluster state.** The `StateBadge` keeps the state. The dot is a pure function of the tile and the time, with UNKNOWN winning over CRIT:
   - `UNKNOWN` when the source gave no data (`asOf === 0`, "no answer");
   - otherwise `CRIT` when `isStale`;
   - otherwise `OK`.
   - Alertmanager, Prometheus and Loki always answer in the demo, so their dot is `OK`. Phase 2 maps a failed poll to `UNKNOWN`.
4. **What counts as leaving.** The leave guard blocks a change of pathname, and a change of `?tab=` away from Configuration. Any other change on the same page passes, including a hash or a scroll from the section list. "Keep editing" keeps the draft. A Director step that navigates while the form is dirty gets the same question, which is fine for a demo.
5. **How far the copy goes.**
   - It includes the simulator's probe text, rewritten the way real tools print (a semicolon or a comma), with its tests updated. A probe keeps its meaning.
   - Cosmos's own default labels that the app does not render, such as `StaleBadgeLabels`, are only listed in `docs/cosmos-ports.md`.
6. **The scope of 7.3.**
   - In scope:
     - every Critical and Important finding of the global review;
     - its Minor findings that cost little, at most 15;
     - the ledger lines tagged "phase 7" or "Phase 7 item".
   - Lines marked "can stay" stay. Everything else goes to the morning list.
   - If the Critical and Important findings span unrelated areas and pass about ten, 7.3 splits into two PRs: focus and accessibility, then the rest.
7. **Appearance.**
   - The Customize button sits in the top bar on every route for every role (`Shell.tsx:133-140`), so "Open Customize" always works.
   - Tests and e2e checks that drive the Settings Appearance card move to the drawer.

## Left to the builder

The exact row descriptions, within the copy rules. The `StickyScrollNav` offset under the top bar. How the Shell context for `openCustomizer` is named.
