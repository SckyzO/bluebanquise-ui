# Node map style Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the admin set how the maps draw each state of each layer (presets plus per-state edits), let each person replace it, and draw one style per state on the map, the partition bars and the node badges.

**Architecture:** A pure module (`src/components/nodeMapStyle.ts`) holds the presets, the public ids, the rule and the validation. The site style is a `config.json` key with the admin's overrides on top. The personal style is a preferences field. A hook resolves the effective style from both. `ClusterMap`, `Partitions` and a new `NodeStateBadge` read the hook. One editor component serves Settings, Configuration and Settings, Preferences.

**Tech Stack:** React 19, TypeScript 6, Tailwind 4, Vitest + Testing Library, Playwright, Cosmos 0.14.0 (`NodeGrid`, `nodeGridStateClass`, `MarkStylePicker`, `OptionPicker`, `SegmentedControl`, `AlertBanner`, `ConfirmationModal`, `RadioGroup`, `FormRow`, `FormFooter`, `IconButton`, `Badge`).

**Spec:** `docs/superpowers/specs/2026-12-15-node-map-style-design.md` (approved 2026-12-15). Section numbers below (§N) are the spec's.

## Global Constraints

- **Containers only.** `make check`, `make test-e2e`, `make test-e2e-image`, and `./devctl run pnpm vitest run <file>` for one file. Never pnpm on the host. The first time in a worktree: `make install`.
- **Cosmos pins are exact:** `"@sckyzo/cosmos-charts": "0.14.0"`, `"@sckyzo/cosmos-react": "0.14.0"`, `"@sckyzo/cosmos-theme": "0.14.0"`.
- **Colors** come only from `NodeGridIntent`, through Cosmos (`nodeGridStateClass`, NodeGrid, the picker). No hex, no `bg-<color>-<step>` written for a state.
- **Every mark, swatch, bar segment and badge icon** that shows a state carries `forced-color-adjust-none`.
- **Public ids** (§1). Layers: `federated`, `supervision`, `power`, `slurm`, `alerts`. States: federated and supervision `ok error maintenance unknown`; power `on off bmc unknown`; slurm `idle mix alloc drain down unknown none`; alerts `critical warning none`. They appear only in `config.json`, the overrides and the preferences. Internal ids (`fed`, `sup`, power `ok`/`error`, alerts `error`) stay.
- **Preset ids:** `bluebanquise` (default), `colorblind`, `contrast`, `shapes`.
- **No dead code.** What badges stop using (`SLURM_LOOKS`' `intent`/`icon`, `SlurmBadge`, the host page's `POWER` look fields) goes in the task that stops using it.
- **No new random draw**, and no `Date.now`, `Math.random`, `setTimeout` or `setInterval` in `src/sim/`. The preview sample is a fixed list.
- **Every bug fix starts with a failing test.** End-to-end tests wait on page conditions, never on sleeps.
- **Git.** Conventional commits in English, in the maintainer's voice, with no trailer. Commit messages are written to a file and committed with `-F`. No amend, rebase or force-push on pushed work; bring a branch up to date with a merge commit. PRs are squash-merged as `<subject> (#N)` with the commit body, once CI is green and the review is clean.
- **Exact copy** (tests assert it):
  - **Section title:** "Node map style", the same in Configuration and in Preferences.
  - **Configuration description:** "How the maps, their legends, the partition bars and the host badges draw each state, for everyone. Each person can pick their own in Preferences."
  - **Preset labels and descriptions:** as in the spec §3.
  - **Preset card with edits:** "Edited: N states" ("Edited: 1 state") and a "Reset all" button.
  - **Switch dialog:**
    - title "Switch to <Preset>?";
    - body "Your N edited states go back to its styles. Nothing is saved until you press Save." (N = 1: "Your 1 edited state goes back to its styles. …");
    - buttons "Keep <Current>" and "Switch".
  - **Layers control:** "Federated", "Supervision", "Power", "Slurm", "Alerts".
  - **State row description:** the meaning (§1), or "Edited · preset: Teal, half, square" once edited.
  - **Resets:** "Reset Mixed to the preset" (icon button name), and "Reset Slurm to the preset" under an edited layer.
  - **Federated note:** "The red dot of an error under maintenance stays as it is: it sits on top of any state."
  - **Color-alone banner:** "Mixed and Allocated differ by color alone (teal and violet, same fill and shape). Someone who does not see colors well tells them apart only in the tooltip. Give one of them another fill or shape."
    - It ends with " These colors also look alike for many people with a color deficiency." when the pair is alike.
    - Several pairs are joined with "; ".
  - **Identical banner:** "Mixed and Allocated look the same (Violet, solid, square). Nobody can tell them apart on the map. Change one of them to save."
  - **Preview:** title "Preview, sample nodes"; the NodeGrid is named "Preview of the Slurm layer".
  - **Preferences radio options:**
    - "Site style", described as "<Preset>, edited by the admin. Follows the admin's changes."; when the site has no edits, "<Preset>. Follows the admin's changes.";
    - "My own style", described as "For you only, in this browser now, with your account later."
  - **Back-to-site dialog:** "Drop your own style?", "The maps go back to the site style.", buttons "Keep my style" and "Use the site style".
  - **config.json warning** for an identical pair: "nodeMapStyle draws Mixed and Allocated the same."

## Review Focus

1. **A stored style damaged by hand:** a bad intent in `bbui.config` or `bbui.preferences`, a non-object, or an unknown preset. Every screen still draws, taking the preset's part for the bad part. Pinned in Task 6: `ClusterMap` renders from a corrupt personal style.
2. **Another tab saves the site override or the personal style:** this tab's maps follow, since both providers already listen to `storage`. Pinned in Task 6: the hook follows a context change, with no copy kept in state.
3. **An unsaved style draft, then a role switch, a palette jump or leaving Settings:** the leave guard asks. Pinned in Task 10 for Configuration and in Task 11 for Preferences.
4. **390 px:** both sections, with the picker panel open, do not scroll sideways. Pinned in Tasks 10 and 11 (e2e).
5. **A person with their own style, then the admin saves a new site style:** the person's maps do not change, and the "Site style" option names the new site preset. Pinned in Task 11.

---

## Delivery and parallel groups

| PR | Branch (worktree) | Tasks | Starts |
| --- | --- | --- | --- |
| 8.5.1 `chore: adopt Cosmos 0.14.0 and draw the approved Slurm look` | `chore/cosmos-0.14` (`../bluebanquise-ui-85-1`) | 1, 2 | now |
| 8.5.2 `feat(map): draw each state from a style with presets` | `feat/node-map-style` (`../bluebanquise-ui-85-2`), cut from `chore/cosmos-0.14` | 3, 4, 5, 6, 7 | after Task 1 |
| 8.5.3 `feat(settings): set the node map style of the site` | `feat/node-map-style-settings` (`../bluebanquise-ui-85-3`), cut from `feat/node-map-style` after Task 3 | 8, 9, 10 | after Task 3 |
| 8.5.4 `feat(settings): choose my own node map style` | `feat/node-map-style-mine` (`../bluebanquise-ui-85-4`), cut from `feat/node-map-style-settings` after Task 9 | 11 | after Task 9 |

- **Parallel:** Task 2 runs beside Task 3. Tasks 4 and 5 run side by side after Task 3. Task 8 (preview) runs beside Tasks 4 to 7.
- **Stacked branches** merge their base with a merge commit whenever the base moves, and once it is merged on main they merge main. A PR targets `main` once its base has merged.
- **Serialize the end-to-end runs:** `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make test-e2e`, and the same for `make test-e2e-image`.
- **Tell the other sessions.**
  - When 8.5.1 merges, message the "Bluebanquise UI" session: Cosmos 0.14.0 is on main, merge main.
  - When 8.5.2 merges, message "Bluebanquise UI" and "Plan page Operations": `NodeStateBadge` is on main.

---

## PR 8.5.1

### Task 1: Cosmos 0.14.0

**Files:**
- Modify: `package.json:23-25`, `pnpm-lock.yaml`, `CLAUDE.md:3,47`, `README.md` (every "0.13.0" that names the Cosmos version BB UI is built on), `docs/cosmos-ports.md` (the version it says BB UI uses)

**Interfaces:**
- Produces: Cosmos 0.14.0 types: `MarkStyle`, `MarkStylePicker`, `NodeGridIntent` (ten values), `NodeGridFill` (`solid hatched half hollow dashed`), `NodeGridMark`.

- [ ] **Step 1:** Set the three pins to `0.14.0`, then run `make install`. Expected: the lockfile changes, and the install passes.
- [ ] **Step 2:** Run `make check`. Expected: PASS, with no code change (0.14.0 has no breaking change).
- [ ] **Step 3:** Update the version in `CLAUDE.md`, `README.md` and `docs/cosmos-ports.md`. Leave the README's Known limitations line about the missing partial fill alone: Task 2 rewrites it.
- [ ] **Step 4:** Commit: `chore(deps): adopt Cosmos 0.14.0`.

### Task 2: The approved Slurm look, and `StateMark`

**Files:**
- Create: `src/components/StateMark.tsx`, `src/components/StateMark.test.tsx`
- Modify: `src/components/mapLayers.ts` (`LAYER_STATES.slurm`), `src/components/mapLayers.test.ts:34-66`, `src/pages/slurm/Partitions.tsx:60-70` (card swatches), `README.md` Known limitations (drop the "no partial fill" line; Slurm occupancy now reads by fill), `docs/cosmos-ports.md` (`StateMark` as a candidate)

**Interfaces:**
- Consumes: Task 1.
- Produces: `StateMark({ look, className }: { look: Pick<NodeGridState, 'intent' | 'fill' | 'shape'>; className?: string }): JSX.Element`.
  - An `aria-hidden` box: `size-3` by default, or the caller's size through `className`.
  - The mark inside takes `nodeGridStateClass(look)`, `forced-color-adjust-none`, and the shape:
    - square: `rounded-[3px]`;
    - circle: `rounded-full`;
    - diamond: `rotate-45`, about 70 % of the box, with `[--node-grid-hatch-angle:90deg] [--node-grid-half-angle:135deg]`.
  - A `dashed` mark is about three quarters of the box, as NodeGrid draws it.
  - A missing fill reads as solid, a missing shape as square.

- [ ] **Step 1: Write the failing tests**
  - In `mapLayers.test.ts`, the Slurm rows of "declares the states of each layer…" become:
    - `['Idle', 'OK', 'success', 'hollow']`
    - `['Mixed', 'OK', 'teal', 'half']`
    - `['Allocated', 'OK', 'violet', 'solid']`
    - `['Not a Slurm node', 'OK', 'neutral', 'dashed']`

    The other rows are unchanged.
  - New test "tells every state of a layer from the others by fill or shape": for each layer, every pair of states differs by `fill ?? 'solid'` or by `shape ?? 'square'`.
  - `StateMark.test.tsx`:
    - "draws a circle round and a diamond turned, with the angles of NodeGrid": the inner element's class list has `rounded-full`, and `rotate-45` plus `[--node-grid-half-angle:135deg]`, respectively;
    - "draws a dashed mark smaller than its box";
    - "keeps its colors in forced colors and hides from screen readers": `forced-color-adjust-none` and `aria-hidden="true"`;
    - "reads a missing fill and shape as solid square".
- [ ] **Step 2:** Run `./devctl run pnpm vitest run src/components/mapLayers.test.ts src/components/StateMark.test.tsx`. Expected: FAIL (old fills, no `StateMark`).
- [ ] **Step 3: Implement**
  - `LAYER_STATES.slurm`: idle `fill: 'hollow'`, mix `fill: 'half'`, none `fill: 'dashed'`.
  - `StateMark` as specified above.
  - The partition card list (`Partitions.tsx`, the `size-3 rounded-[3px]` span) draws `<StateMark look={state} />`. The bar segments keep `FILL`.
- [ ] **Step 4:** Run the two test files, then `make check`. Expected: PASS.
- [ ] **Step 5:** Run `make test-e2e`, then `make test-e2e-image` (under the lock). Expected: PASS. Fix any e2e that pinned the old Slurm fills.
- [ ] **Step 6:** Commit: `feat(map): draw Slurm occupancy by fill, and shapes in partition lists`.

PR 8.5.1 body: what changes on the Slurm map (Idle hollow, Mixed half, Not a Slurm node dashed), "Cosmos 0.14.0: no breaking change", and `StateMark` as a Cosmos candidate. After merge: message "Bluebanquise UI".

---

## PR 8.5.2

### Task 3: The style model

**Files:**
- Create: `src/components/nodeMapStyle.ts`, `src/components/nodeMapStyle.test.ts`

**Interfaces:**
- Consumes: `Layer`, `LAYER_STATES` (ids and labels), `LAYER_LABELS` from `mapLayers.ts`; `MarkStyle`, `NodeGridState`, `NodeGridIntent`, `NodeGridFill`, `NodeGridMark` from Cosmos.
- Produces:

```ts
export type PresetId = 'bluebanquise' | 'colorblind' | 'contrast' | 'shapes';
export type PublicLayer = 'federated' | 'supervision' | 'power' | 'slurm' | 'alerts';
/** Edits are keyed by public layer and public state id (spec §1). */
export type NodeMapStyle = {
  preset: PresetId;
  states: Partial<Record<PublicLayer, Record<string, MarkStyle>>>;
};
export const DEFAULT_NODE_MAP_STYLE: NodeMapStyle; // { preset: 'bluebanquise', states: {} }, frozen
export const PRESET_IDS: readonly PresetId[]; // in the order above
export const PRESETS: Record<PresetId, { label: string; description: string }>;
export const PUBLIC_LAYER: Record<Layer, PublicLayer>;
export function publicState(layer: Layer, state: string): string; // internal → public
export function presetLook(preset: PresetId, layer: Layer, state: string): MarkStyle;
export function lookOf(style: NodeMapStyle, layer: Layer, state: string): MarkStyle; // edit, else preset
export function layerStates(style: NodeMapStyle, layer: Layer): NodeGridState[]; // LAYER_STATES order, internal ids
export function withLook(style: NodeMapStyle, layer: Layer, state: string, look: MarkStyle): NodeMapStyle; // drops the edit when look equals the preset's
export function resetLayer(style: NodeMapStyle, layer: Layer): NodeMapStyle;
export function editedCount(style: NodeMapStyle, layer?: Layer): number;
export function sameLook(a: MarkStyle, b: MarkStyle): boolean;
export type Finding = { layer: Layer; a: string; b: string; identical: boolean; alike: boolean }; // a, b: internal ids, legend order
export function findings(style: NodeMapStyle, layer: Layer): Finding[];
export function lookWords(look: MarkStyle): string; // "Teal, half, square", the picker's English words
export function validateNodeMapStyle(raw: unknown): { style: NodeMapStyle; problems: string[] };
```

`presetLook` reads a table holding §2 verbatim. `findings` uses the alike pairs `violet|info`, `teal|neutral`, `indigo|info`, `indigo|violet`, `pink|neutral`, `pink|danger`, `orange|danger`, in either order.

- [ ] **Step 1: Write the failing tests** in `nodeMapStyle.test.ts`:
  - "every preset tells every state of a layer from the others by fill or shape": for each `PRESET_IDS` and each layer, `findings(...)` with no edits is `[]`.
  - "the colorblind preset holds no pair of colors alike under a deficiency": for each layer, no two of its states' intents form an alike pair.
  - "BlueBanquise is the map of 8.5.1": a table in the test, written from §2's BlueBanquise column (the same looks as `LAYER_STATES` after Task 2), deep-equals `presetLook('bluebanquise', l, s)` for every layer and state. Spot checks of the other columns:
    - `presetLook('colorblind','slurm','alloc')` → `{ intent: 'info', fill: 'solid', shape: 'square' }`;
    - `presetLook('contrast','fed','unknown')` → `{ intent: 'pink', fill: 'solid', shape: 'circle' }`;
    - `presetLook('shapes','alerts','warning')` → `{ intent: 'neutral', fill: 'hatched', shape: 'square' }`.
  - "an edit wins over the preset, and an edit back to the preset is dropped": `withLook` to teal solid makes `lookOf` teal solid and `editedCount` 1; `withLook` back to the preset's look gives `states: {}`.
  - "edits are stored under public ids": `withLook(s, 'power', 'error', …).states` has `power.bmc`; `'alerts','error'` gives `alerts.critical`; `'fed', …` gives `federated`.
  - "finds a color-alone pair, flags it alike, and finds an identical pair":
    - slurm mix set to teal solid square gives `[{ a: 'mix', b: 'alloc', identical: false, alike: false }]`;
    - mix set to violet solid square gives `identical: true`;
    - fed ok set to `success` hatched square gives one color-alone pair with `maintenance` (`success` and `info`), `alike: false`;
    - slurm mix set to `info` solid square gives a color-alone pair with `alloc` (`info` and `violet`), `alike: true`.
  - "lookWords says the style in words": `lookWords({ intent: 'teal', fill: 'half', shape: 'square' })` is `'Teal, half, square'`; `success` is `'Green'`.
  - "validates a stored style field by field":
    - an unknown preset gives `bluebanquise` and a problem;
    - an unknown layer or state is dropped with a problem;
    - `fill: 'zigzag'` keeps the edit's intent and shape and takes the preset's fill, with a problem;
    - `null`, `[]` or `'x'` give `DEFAULT_NODE_MAP_STYLE` with a problem;
    - a valid style comes back deep-equal with no problem.
- [ ] **Step 2:** Run `./devctl run pnpm vitest run src/components/nodeMapStyle.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `nodeMapStyle.ts` with the signatures above. The internal ↔ public map is one table.
- [ ] **Step 4:** Run the file again. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(map): model the node map style and its presets`.

### Task 4: The `config.json` key and the admin's override

**Files:**
- Modify: `src/config.ts`, `src/config.test.ts`, `src/app/configOverrides.ts`, `src/app/configOverrides.test.ts`, `docker/config.json.template`, `Dockerfile:34-41`, `docker/e2e-image.sh`, `README.md` (Configuration)

**Interfaces:**
- Consumes: Task 3 (`NodeMapStyle`, `DEFAULT_NODE_MAP_STYLE`, `validateNodeMapStyle`, `findings`).
- Produces: `Config.nodeMapStyle: NodeMapStyle`; `ConfigOverrides.nodeMapStyle?: NodeMapStyle`; `configFile()` writes `nodeMapStyle`.

- [ ] **Step 1: Write the failing tests**
  - `config.test.ts`:
    - "reads nodeMapStyle": `{ nodeMapStyle: { preset: 'colorblind' } }` gives that preset, with no warning;
    - "reports a bad nodeMapStyle and keeps the rest": an unknown preset puts `nodeMapStyle` in the warning's invalid list, and `clusterName` is still read;
    - "names an identical pair of a deployed nodeMapStyle": slurm `mix` as violet solid square makes the warning contain "nodeMapStyle draws Mixed and Allocated the same.", and the style is kept as written;
    - "defaults to the BlueBanquise preset": `DEFAULT_CONFIG.nodeMapStyle` equals `DEFAULT_NODE_MAP_STYLE`.
  - `configOverrides.test.ts`:
    - "an override replaces the deployed nodeMapStyle whole": a deployed colorblind with an edit, and an override `{ preset: 'shapes', states: {} }`, give exactly the override;
    - "loadOverrides keeps nodeMapStyle";
    - "configFile writes nodeMapStyle with its edits only".
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3: Implement**
  - `validateConfig`: reads `nodeMapStyle` through `validateNodeMapStyle`. Its problems join the invalid-values sentence as `nodeMapStyle: <problem>`. The identical pairs come from `findings` over each layer, as one sentence per pair.
  - `applyOverrides`: takes `o.nodeMapStyle` validated, else the deployed one.
  - `loadOverrides`: keeps a record `nodeMapStyle`.
  - `configFile`: writes `nodeMapStyle`.
  - The template appends `"nodeMapStyle":{"preset":"${BBUI_NODE_MAP_PRESET}"}`.
  - The Dockerfile sets `BBUI_NODE_MAP_PRESET=bluebanquise`.
  - The README gets the table row "`BBUI_NODE_MAP_PRESET` | The node map style's preset: `bluebanquise`, `colorblind`, `contrast` or `shapes` | `bluebanquise`" and a "Node map style" part (§ The README of the spec, Configuration bullet).
- [ ] **Step 4:** `docker/e2e-image.sh`: after the kpi check, `docker exec "$good" wget -q -O- http://127.0.0.1:8080/config.json` must contain `"nodeMapStyle":{"preset":"bluebanquise"}`, or the script exits 1 with the served file.
- [ ] **Step 5:** Run both test files, `make check`, and `make test-e2e-image` (under the lock). Expected: PASS.
- [ ] **Step 6:** Commit: `feat(config): deploy the node map style and let the admin override it`.

### Task 5: The personal style preference

**Files:**
- Modify: `src/app/preferences.ts`, `src/app/preferences.test.ts`

**Interfaces:**
- Consumes: Task 3.
- Produces: `Preferences.nodeMapStyle: NodeMapStyle | null` (null means follow the site); `DEFAULT_PREFERENCES.nodeMapStyle = null`; `version` stays 1.

- [ ] **Step 1: Write the failing tests:**
  - "defaults nodeMapStyle to null";
  - "loads a stored nodeMapStyle through its validation": a bad fill takes the preset's fill;
  - "a nodeMapStyle that is not an object gives null, and the other fields stay".
- [ ] **Step 2:** Run `./devctl run pnpm vitest run src/app/preferences.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Add the field and its loader, after `recentActions`, in the same style (a plain field, a validated loader with a fallback).
- [ ] **Step 4:** Run the file, then `make check`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(preferences): keep a personal node map style`.

### Task 6: The effective style, read by the map and the partitions

**Files:**
- Create: `src/app/useNodeMapStyle.ts`, `src/app/useNodeMapStyle.test.tsx`
- Modify: `src/components/ClusterMap.tsx`, `src/components/ClusterMap.test.tsx`, `src/pages/slurm/Partitions.tsx`, `src/components/mapLayers.ts` (`LAYER_STATES` keeps ids and labels only; the looks move to the BlueBanquise preset), `src/components/mapLayers.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 4, 5.
- Produces:
  - `useNodeMapStyle(): { site: NodeMapStyle; personal: NodeMapStyle | null; style: NodeMapStyle }`, memoized. `site` is `useConfig().nodeMapStyle`, `personal` is `usePreferences().preferences.nodeMapStyle`, and `style` is `personal ?? site`.
  - `StateBar({ states, lookOf }: { states: PartitionRow['states']; lookOf: (id: string) => MarkStyle })`, exported from `Partitions.tsx` for the preview (Task 8).

- [ ] **Step 1: Write the failing tests**
  - `useNodeMapStyle.test.tsx`:
    - "follows the site style when there is no personal one";
    - "takes the personal style over the site's";
    - "follows a change of the contexts": rerendering with a new `ConfigContext` value changes `style`.
  - `ClusterMap.test.tsx`:
    - "draws the states with the effective style": wrapped in a `PreferencesContext` with personal `{ preset: 'shapes', states: {} }`, an Allocated cell's mark has the classes of `nodeGridStateClass({ intent: 'neutral', fill: 'solid', shape: 'square' })`;
    - "draws from a corrupt personal style": a `localStorage['bbui.preferences']` with `nodeMapStyle.states.slurm.mix.intent = 'plaid'`, loaded through the real `PreferencesProvider`, renders 488 cells, Mixed in teal (the preset's intent) and half.
  - `mapLayers.test.ts`: "declares the states of each layer…" asserts ids, labels and statuses only. The look assertions and "tells every state of a layer from the others by fill or shape" go: Task 3's "BlueBanquise is the map of 8.5.1" and "every preset tells every state…" hold them.
- [ ] **Step 2:** Run the three files. Expected: FAIL.
- [ ] **Step 3: Implement** the hook.
  - `ClusterMap` passes `states={layerStates(style, layer)}`.
  - `Partitions` builds its fill classes from `lookOf(style, 'slurm', id)` inside the component (not at module level).
  - `StateBar` and the card swatches take `lookOf`.
  - Anything else that read `LAYER_STATES` looks moves to `layerStates`.
- [ ] **Step 4:** Run the files, then `make check`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(map): draw the map and the partitions from the effective style`.

### Task 7: `NodeStateBadge`

**Files:**
- Create: `src/components/NodeStateBadge.tsx`, `src/components/NodeStateBadge.test.tsx`
- Modify: `src/pages/Hosts.tsx` (State, Supervision and Slurm columns).
- Modify the host page:
  - **If 9.3 is on main** (`src/pages/host-old/` exists): the new page's State card and `src/pages/host/HostPageHeader.tsx`, where they name a layer's state. Ask the "Bluebanquise UI" session for the State card's file. Leave `NeedsAttention.tsx` and `src/pages/host-old/` alone.
  - **Else:** `src/pages/host/HostStates.tsx` (Supervision, Operation, Slurm, Alerts tiles).
- Delete: `src/components/SlurmBadge.tsx`, and `SLURM_LOOKS`' `intent` and `icon` and the host page's `POWER` look fields if nothing else reads them.
- Modify: `src/components/StateBadge.tsx` (kept for the Overview source tiles only; its doc comment says so).

**Interfaces:**
- Consumes: Tasks 2, 3, 6.
- Produces:
  - `NodeStateBadgeView({ label, look }: { label: string; look: MarkStyle })`: a neutral Cosmos `Badge` whose icon is `StateMark` at the badge's icon size.
  - `NodeStateBadge({ layer, state }: { layer: Layer; state: string })`: the view with `lookOf(useNodeMapStyle().style, layer, state)`.
  - `badgeLabel(layer: Layer, state: string): string`: the state's label, except "Unknown" for every `unknown`.

- [ ] **Step 1: Write the failing tests**
  - `NodeStateBadge.test.tsx`:
    - "says today's words": `fed unknown` gives "Unknown", `slurm mix` "Mixed", `sup unknown` "Unknown";
    - "draws the state's mark as its icon": the badge has a descendant with the classes of `nodeGridStateClass(lookOf(...))` and `forced-color-adjust-none`, and the badge has no meaning intent class (`success`, `danger`…);
    - "follows the personal style".
  - Hosts test (in the existing Hosts test file, or a new `src/pages/Hosts.test.tsx`): "shows Mixed and Allocated with their own marks": the Slurm cells of a mix host and an alloc host hold marks with teal and violet classes, and the words are "Mixed" and "Allocated".
  - The current Hosts behaviors stay: "—" for a host Supervision does not list and for a node that is not a Slurm node; the Power column as text.
- [ ] **Step 2:** Run the files. Expected: FAIL.
- [ ] **Step 3:** Implement, and replace the badges listed under Files. Delete what nothing reads any more.
- [ ] **Step 4: Run the checks.**
  - `make check`.
  - Add an e2e in `tests/e2e/settings.spec.ts`: "an admin's style override shows on the map, the partitions and a Hosts badge after a reload". Seed `bbui.config` with `nodeMapStyle: { preset: 'bluebanquise', states: { slurm: { mix: { intent: 'orange', fill: 'solid', shape: 'circle' } } } }` through `addInitScript` on the first load only, reload, then:
    - a Mixed cell's mark on the Slurm page has the computed background color of `--color-category-orange`, read from the page;
    - the partitions list swatch of Mixed is round;
    - a Hosts Mixed badge's icon is round.
  - Add an e2e: "a colorblind config.json paints Allocated in blue". `page.route('**/config.json')` serves `{ "nodeMapStyle": { "preset": "colorblind" } }`, and an Allocated mark's computed background equals that of an Idle mark's border (same `info` color).
  - `make test-e2e` and `make test-e2e-image` (under the lock). Expected: PASS.
- [ ] **Step 5:** Commit: `feat(hosts): draw a node's state badge with its map style`.

PR 8.5.2 body:
- the model, the presets and the rule;
- `nodeMapStyle` and `BBUI_NODE_MAP_PRESET`;
- the badge change ("Mixed and Allocated now show their own marks; the words do not change");
- "no UI yet: Settings come in 8.5.3".

After merge: message "Bluebanquise UI" and "Plan page Operations".

---

## PR 8.5.3

### Task 8: The preview

**Files:**
- Create: `src/pages/settings/nodeMapStyle/previewSample.ts`, `src/pages/settings/nodeMapStyle/NodeMapStylePreview.tsx`, `src/pages/settings/nodeMapStyle/NodeMapStylePreview.test.tsx`

**Interfaces:**
- Consumes: Task 3 (`layerStates`, `lookOf`); Task 6 (`StateBar`) and Task 7 (`NodeStateBadgeView`) once merged into this branch. Until then, build against their Interfaces blocks and merge `feat/node-map-style` before Step 4.
- Produces: `NodeMapStylePreview({ style, layer }: { style: NodeMapStyle; layer: Layer })`, and `PREVIEW_SAMPLE: Record<Layer, { group: string; states: string[] }[]>`. The sample is a fixed list: three groups (`fn_compute`, `fn_gpu`, `fn_login`), every state of the layer at least once, and Slurm `none` only in `fn_login`.

- [ ] **Step 1: Write the failing tests:**
  - "shows every state of the layer at least once": for each layer, the legend has every label with a count ≥ 1;
  - "names the grid after the layer": "Preview of the Slurm layer";
  - "redraws with the style it is given": `rerender` with mix as orange changes a Mixed cell's classes;
  - "shows two partition bars on the Slurm layer only";
  - "shows three sample Hosts rows with their badges";
  - "says it is a sample": heading "Preview, sample nodes".
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement. The NodeGrid takes `card={false}`, `legend`, `showGroupCounts`, `groupLabelCase="asWritten"`, `showCounts={false}`, `groupLayout="wrap"`. Nodes are named `<group>-<n>`, with no tooltip and no click.
- [ ] **Step 4:** Run the file. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(settings): preview a node map style on sample nodes`.

### Task 9: The editor

**Files:**
- Create: `src/pages/settings/nodeMapStyle/NodeMapStyleEditor.tsx`, `src/pages/settings/nodeMapStyle/NodeMapStyleEditor.test.tsx`

**Interfaces:**
- Consumes: Tasks 3 and 8.
- Produces: `NodeMapStyleEditor({ value, onChange, idPrefix }: { value: NodeMapStyle; onChange: (next: NodeMapStyle) => void; idPrefix: string })`. It holds no draft: the host owns the value. It also exports `blocksSave(style: NodeMapStyle): boolean` (an identical pair on any layer).

The parts, in order (§5):
- `OptionPicker` of the four presets, each preview made of `StateMark`s of the Slurm and Supervision layers. The checked one shows "Edited: N states" and "Reset all".
- `ConfirmationModal` for a preset switch with edits.
- `SegmentedControl` of the layers, its `badge` a warning sign on a layer with findings.
- `AlertBanner`s, announced as a status when they appear, not on every pick.
- One `FormRow` per state with `MarkStylePicker` and, when edited, an `IconButton` reset.
- "Reset <Layer> to the preset".
- The federated note.
- `NodeMapStylePreview`, beside the rows from `lg`, under them below.

- [ ] **Step 1: Write the failing tests** (copy from Global Constraints):
  - "a pick calls onChange with the edit, and the row says Edited · preset: …";
  - "a color-alone pair shows the warning banner, a sign on both rows and on the layer";
  - "an alike pair adds the deficiency sentence" (mix as `info` solid square, alloc as violet solid square);
  - "an identical pair shows the red banner, and blocksSave is true";
  - "Reset Mixed to the preset drops that edit only; Reset Slurm to the preset drops the layer's; Reset all drops every edit";
  - "a preset switch with edits asks; Keep keeps them; Switch drops them";
  - "a preset switch without edits does not ask";
  - "the federated layer says the red dot stays".
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the file, then `make check`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(settings): edit a node map style per layer and state`.

### Task 10: The Configuration section

**Files:**
- Modify: `src/pages/settings/ConfigurationTab.tsx` (`SECTIONS`: `'node-map-style': 'Node map style'` right after `slurm`), `src/pages/settings/useConfigDraft.ts`, `src/pages/settings/useConfigDraft.test.ts`, `tests/e2e/settings.spec.ts`, `README.md` ("The BlueBanquise rules the UI keeps")

**Interfaces:**
- Consumes: Task 9; Task 4's override.
- Produces: draft fields `nodeMapStyle.preset` and `nodeMapStyle.<publicLayer>.<publicState>`, with the text `"<intent> <fill> <shape>"`. Also `styleFromDraft(draft): NodeMapStyle` and `draftFromStyle(style): Record<string, string>` in `useConfigDraft.ts`.

- [ ] **Step 1: Write the failing tests**
  - `useConfigDraft.test.ts`:
    - "an edited state makes the draft dirty, and save writes overrides.nodeMapStyle with the edits only";
    - "an identical pair is an error on both fields, and save refuses";
    - "a color-alone pair is no error";
    - "discard drops the style edits";
    - "backToDeployed clears the style override".
  - e2e `settings.spec.ts`:
    - "an admin gives Mixed another look, saves, and the Slurm map shows it";
    - "two identical states disable Save";
    - "leaving Settings with an unsaved style asks first";
    - "a role switch with an unsaved style asks first";
    - "the node map style section does not scroll sideways at 390 px with a picker open";
    - "Download config.json holds the style's edits".
- [ ] **Step 2:** Run the unit file. Expected: FAIL.
- [ ] **Step 3: Implement**
  - The section renders `NodeMapStyleEditor` with `value={styleFromDraft(draft)}` and `onChange={(next) => set each field of draftFromStyle(next) that changed}`.
  - `check` puts the identical-pair message ("Looks the same as Allocated") on both fields.
  - `save` writes `overrides.nodeMapStyle`.
  - README: the rule's paragraph (§ The README).
- [ ] **Step 4:** Run the unit file, `make check`, then `make test-e2e` (under the lock). Expected: PASS.
- [ ] **Step 5:** Commit: `feat(settings): set the node map style of the site`.

PR 8.5.3 body: screenshots of the section in the four presets, the warning and the identical banner.

---

## PR 8.5.4

### Task 11: The Preferences section

**Files:**
- Create: `src/pages/settings/NodeMapStyleSection.tsx`, `src/pages/settings/NodeMapStyleSection.test.tsx`
- Modify: `src/pages/settings/PreferencesTab.tsx` (`'node-map-style': 'Node map style'` before `appearance`), `tests/e2e/settings.spec.ts`

**Interfaces:**
- Consumes: Task 9 (`NodeMapStyleEditor`, `blocksSave`); Task 5; Task 6 (`useNodeMapStyle().site`); `LeaveGuard({ dirty, onDiscard })`.
- Produces: nothing for later tasks.

The section:
- a `RadioGroup` with "Site style" and "My own style";
- with "My own style", a local draft (`useState`) seeded from `personal ?? site` when the option is picked, the editor, and a `FormFooter` with "Unsaved changes", Discard and Save. Save calls `setPreference('nodeMapStyle', draft)` and is disabled when `blocksSave(draft)`;
- `LeaveGuard` while the draft differs from the saved personal style;
- picking "Site style" with a saved personal style asks (back-to-site dialog), then sets `nodeMapStyle` to `null`.

- [ ] **Step 1: Write the failing tests:**
  - "follows the site style by default, and names the site preset";
  - "My own style starts from the site style";
  - "Save keeps the own style, and the map follows it";
  - "an identical pair disables Save";
  - "back to Site style asks, then drops the own style";
  - "the admin's new site style does not change a person's own style, and Site style names the new preset";
  - "a viewer can choose their own style".
- [ ] **Step 2:** Run the file. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4: Run the checks.**
  - The unit file, then `make check`.
  - e2e:
    - "a personal style shows after a reload, and a fresh browser context still has the site style";
    - "leaving Settings with an unsaved own style asks first";
    - "390 px, picker open, no sideways scroll";
  - then `make test-e2e` (under the lock). Expected: PASS.
- [ ] **Step 5:** Commit: `feat(settings): choose my own node map style`.

PR 8.5.4 body: screenshots of both options, and the note that phase 2 moves the field into the store's preferences document (#57).
