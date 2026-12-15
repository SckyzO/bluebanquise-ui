# The node map style

Status: draft, for the maintainer's approval (2026-12-15)

The target is the mockup `node-map-style-mockup.html` in `.superpowers/sdd/2026-12-15-node-map-style/` of the batch worktree (`../bluebanquise-ui-batch/`, local, git-ignored). The strings a test asserts on are all written in this spec, so it can be planned without the mockup. Its section 1 is clickable: presets, layers, a picker per state, the live preview, the warning. The mockup fixes the structure, the behavior and the words, not the pixels: the page uses Cosmos components.

The maintainer's decisions are in `.superpowers/sdd/2026-12-14-open-points-choices.md`: item 6, the paragraph "A, brainstorm answers" and the section "NODE MAP STYLE 8.5 DECISIONS". Below, "(maintainer)" marks the maintainer's decisions and "(my call)" marks mine.

## Why

- The maps draw each state in a look that BB UI fixes. On the Slurm layer, Idle, Mixed and Allocated are three solid squares in three colors. Someone who does not see colors well cannot read the occupancy of the cluster (mockup of 2026-12-14).
- Sites differ: an operator with a color deficiency, a wall display, a team used to other colors. The admin sets one style for the site, and each person can set their own (maintainer).
- One state is drawn two ways today. Mixed and Allocated are blue `brand` badges in Hosts and on the host page, but teal and violet marks on the map.
- Cosmos 0.14.0 gives what this needs: five category colors next to the five meaning colors, the `half` and `dashed` fills, `MarkStylePicker`, and `nodeGridStateClass` for anything of the app's that shows a state (spec `docs/specs/bbui-ports-wave-2.md` in the Cosmos repo).

## Goals

1. **Four presets:** BlueBanquise (the default), Colorblind-safe, High contrast and Shapes only. Each gives a look to every state of every layer (maintainer).
2. **Each state of each layer can be edited** from its preset, with a live preview (maintainer).
3. **The admin sets the site style** in Settings, Configuration, and `config.json` deploys it. **Each person can replace it** with a style of their own in Settings, Preferences, viewers included (maintainer).
4. **A closed palette:** the ten colors, five fills and three shapes of Cosmos's `NodeGridIntent`, `NodeGridFill` and `NodeGridMark`. Never a free hex (maintainer).
5. **The rule: color is never the only cue.** Two states of one layer told apart by color alone are accepted with a warning that names them. Two states that look the same cannot be saved. The presets always keep the rule (maintainer).
6. **One style per state, wherever the state is drawn:** the map with its legend and tooltip, the partition bars and their swatches, and the badges of a node's state (maintainer).
7. **The approved Slurm look is the default:** Idle hollow, Mixed half, Allocated solid, and "Not a Slurm node" a small dashed outline (maintainer).
8. **BB UI moves to Cosmos 0.14.0.** It has no breaking change (checked in the three changelogs).

## Out of scope

- **The dot of an error under maintenance** on the federated layer. It stays red and is not editable: it sits on top of any state (my call).
- **Badges that do not say a node's state:**
  - the health of a source (Overview source tiles);
  - an alert's severity (Alerts pages, alert detail, host alert list);
  - the "Stale" and "No data" badges.

  They keep their meaning colors (my call).
- **A style per group, per partition or per theme.** One style holds in the four themes: Cosmos picks the step of each color for each theme.
- **Sizes and new shapes.** The marks keep NodeGrid's sizes.
- **The BBUI store.** In phase 2 the site style and the personal style move into the store, with the rest of the configuration and the preferences (maintainer). The store session has the two shapes below (message of 2026-12-15). This spec only keeps them storable as they are.
- **The Operations page (10.x)** draws a node's state with the badge of section 4. Its session has been told. The new host page (9.3) is covered in section 4.

## Anti-goals

- A preset that tells two states of a layer apart by color alone.
- A stored style that breaks a screen. A bad value falls back to the preset's, never to nothing.
- A state drawn one way on the map and another way in a badge or a bar.
- A personal style that changes what anyone else sees, or an admin's save that silently replaces someone's own style.
- A free color, or a color outside Cosmos's palette.
- Edits lost without asking: a preset switch, a tab left, a role switched.

## Before the code

- **Cosmos 0.14.0 is on npm** (theme, react, charts). The first code PR of 8.5 bumps it. Nobody else bumps it (the 9.x session leaves it to 8.5).
- **8.2 adds `Preferences.recentActions`.** 8.5 adds its preference field the same way: a plain field with a validated loader that falls back to its default, `version` staying 1. Whichever lands second merges main.
- **The Operations session adds an "Operations" section** to Configuration, between Slurm and Links, with an `operations` config key. Node map style goes right after Slurm (my call), so the two only meet in `ConfigurationTab.tsx`'s section list.

## Approaches

**Where the style is resolved** (my call).
- **A. One pure module and one React context.** This is the one I chose. The module holds the presets, the state ids, the rule and the validation. A provider resolves the effective style (the personal one, else the site's) once. The map, the bars and the badges read it through a hook.
- **B. The style inside `Config`.** Every reader already has `useConfig()`. But the personal style is not configuration: it would leak into "Download config.json", and "Back to the deployed config" would have to skip it. Rejected.
- **C. Pass the style as props from each page.** Badges sit deep inside table cells, and every page that draws a state would have to pass it on. Rejected.

**What is stored** (my call). Store the preset and only the states edited away from it, not the resolved look of every state.
- The preset card can say "Edited: 2 states".
- Reset knows what the preset says.
- A later release that improves a preset reaches every site that did not edit those states.

**What a personal style is** (maintainer, P1). A whole style of its own, a preset plus edits, not edits laid over the site's. It starts as a copy of the site style when the person picks "My own style", then no longer follows the admin's changes. An admin's save never touches it.

**How a badge carries the style** (maintainer, B2). The badge stays neutral, and its icon becomes the state's mark, painted by `nodeGridStateClass`. The text stays readable whatever color the admin picks, and an admin's change reaches the badges too. B3, a badge tinted with the state's color, needs readable text on 10 colors × 4 themes, and makes a gray state look disabled. B1 leaves the badges as they are, which keeps two looks per state.

## Design

### 1. Layers, states and their ids

The ids are the ones `config.json` uses. Labels and meanings come from the mockup. Layer ids are the layer's name in lower case, and Slurm's states keep Slurm's own short names, as `sinfo` prints them (my call).

| Layer (`id`)                | State `id`, label, meaning                                                                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Federated (`federated`)     | `ok` OK, every pack says OK · `error` Error, a pack reports an error · `maintenance` Maintenance, in maintenance in Supervision · `unknown` Unknown or old data, no fresh data from a pack                                    |
| Supervision (`supervision`) | `ok` OK, the last probes passed · `error` Error, a probe failed · `maintenance` Maintenance, out of production for a while · `unknown` Never probed, no probe has run yet                                                     |
| Power (`power`)             | `on` On, powered on · `off` Off, powered off · `bmc` BMC error, the BMC does not answer · `unknown` Unknown or old data, no fresh data from Operation                                                                         |
| Slurm (`slurm`)             | `idle` Idle, ready, no job running · `mix` Mixed, some CPUs run jobs · `alloc` Allocated, every CPU runs jobs · `drain` Drained, no new job starts · `down` Down, not responding to Slurm · `unknown` Unknown or old data, no fresh data from Slurm · `none` Not a Slurm node, in no partition |
| Alerts (`alerts`)           | `critical` Critical, a critical alert fires · `warning` Warning, a warning fires · `none` No alert, nothing fires                                                                                                             |

`mapLayers.ts` uses `fed` and `sup` for the first two layers today, and `ok`, `error` for Power's On and BMC error and Alerts' Critical. Those internal ids stay. One table maps them to the ids above, used only where a style is read or written: `config.json`, the overrides, the preferences (my call: a rename would reach the layer switch, the legend keys and their tests for no gain). The statuses each state counts under (`STATE_STATUS`) do not change. Nothing else stored uses layer or state ids: saved filters and links carry the federated states (`ok`, `error`, `maintenance`, `unknown`), which stay as they are.

### 2. The presets

Every preset keeps the rule: within a layer, no two states share both their fill and their shape (maintainer). A unit test checks the 4 presets × 5 layers. The Colorblind-safe preset also uses, on each layer, no two colors that Cosmos names as alike under a color deficiency: violet and blue, teal and gray, indigo with blue and violet, pink with gray and red, orange and red.

Notation: color, fill, shape. The colors are named as `MarkStylePicker` names them: Green `success`, Amber `warning`, Red `danger`, Blue `info`, Gray `neutral`, then Teal, Violet, Orange, Pink, Indigo.

| State                  | BlueBanquise            | Colorblind-safe          | High contrast           | Shapes only            |
| ---------------------- | ----------------------- | ------------------------ | ----------------------- | ---------------------- |
| federated, supervision |                         |                          |                         |                        |
| `ok`                   | Green, solid, square    | Blue, solid, square      | Gray, solid, square     | Gray, solid, square    |
| `error`                | Red, solid, diamond     | Orange, solid, diamond   | Red, solid, diamond     | Gray, solid, diamond   |
| `maintenance`          | Blue, hatched, square   | Amber, hatched, square   | Blue, hatched, square   | Gray, hatched, square  |
| `unknown`              | Gray, solid, circle     | Gray, solid, circle      | Pink, solid, circle     | Gray, solid, circle    |
| power                  |                         |                          |                         |                        |
| `on`                   | Green, solid, square    | Blue, solid, square      | Gray, solid, square     | Gray, solid, square    |
| `off`                  | Gray, hollow, square    | Gray, hollow, square     | Gray, hollow, square    | Gray, hollow, square   |
| `bmc`                  | Red, solid, diamond     | Orange, solid, diamond   | Red, solid, diamond     | Gray, solid, diamond   |
| `unknown`              | Gray, solid, circle     | Gray, solid, circle      | Pink, solid, circle     | Gray, solid, circle    |
| slurm                  |                         |                          |                         |                        |
| `idle`                 | Green, hollow, square   | Blue, hollow, square     | Gray, hollow, square    | Gray, hollow, square   |
| `mix`                  | Teal, half, square      | Blue, half, square       | Gray, half, square      | Gray, half, square     |
| `alloc`                | Violet, solid, square   | Blue, solid, square      | Gray, solid, square     | Gray, solid, square    |
| `drain`                | Amber, hatched, square  | Amber, hatched, square   | Amber, hatched, square  | Gray, hatched, square  |
| `down`                 | Red, solid, diamond     | Orange, solid, diamond   | Red, solid, diamond     | Gray, solid, diamond   |
| `unknown`              | Gray, solid, circle     | Gray, solid, circle      | Pink, solid, circle     | Gray, solid, circle    |
| `none`                 | Gray, dashed, square    | Gray, dashed, square     | Gray, dashed, square    | Gray, dashed, square   |
| alerts                 |                         |                          |                         |                        |
| `critical`             | Red, solid, diamond     | Orange, solid, diamond   | Red, solid, diamond     | Gray, solid, diamond   |
| `warning`              | Amber, solid, square    | Amber, solid, square     | Amber, solid, square    | Gray, hatched, square  |
| `none`                 | Gray, hollow, square    | Gray, hollow, square     | Gray, hollow, square    | Gray, hollow, square   |

- **BlueBanquise** is today's map plus the approved Slurm look.
- **Colorblind-safe** puts blue and orange in place of green and red. Slurm's occupancy is one color, told by the fill.
- **High contrast** draws what is fine in gray and only what needs a look in color, so a problem stands out among 488 nodes.
- **Shapes only** draws everything in gray; the fill and the shape carry the state.

The maintainer approved the four as mocked.

### 3. The model

A module next to `mapLayers.ts` (name and place: the builder's) holds:

```ts
import type { MarkStyle } from '@sckyzo/cosmos-react';

export type PresetId = 'bluebanquise' | 'colorblind' | 'contrast' | 'shapes';
/** A preset and the states edited away from it, by layer id and state id (section 1). */
export type NodeMapStyle = {
  preset: PresetId;
  states: { [layer: string]: { [state: string]: MarkStyle } };
};
export const DEFAULT_NODE_MAP_STYLE: NodeMapStyle = { preset: 'bluebanquise', states: {} };
```

- **`PRESETS`**: the table of section 2, with each preset's label and one-line description:
  - BlueBanquise: "The default: colors that mean what they say, a fill or a shape for every state."
  - Colorblind-safe: "Blue and orange in place of green and red. Occupancy in one color, told by the fill."
  - High contrast: "What is fine in gray, only what needs a look in color: a problem stands out."
  - Shapes only: "Everything in gray: the fill and the shape carry the state."
- **Resolve.** The personal style if there is one, else the site's. Then each state gets its edit if it has one, else its preset's look. The result gives the `NodeGridState[]` of a layer (id, label, `...style`) and the `MarkStyle` of one state.
- **Edits.** Saving a draft keeps only the states whose look differs from the preset's. A state edited back to its preset's look is no longer an edit (as in the mockup).
- **The rule.** For a layer, the pairs of states that share fill and shape:
  - **color alone** when their colors differ, with `alike: true` when the two colors are a Cosmos pair (section 2);
  - **identical** when their colors match too.
- **Validation of a stored style** (config.json, the overrides, the preferences), field by field, never throwing:
  - an unknown preset gives `bluebanquise`;
  - an unknown layer or state is dropped;
  - a part of a look (intent, fill or shape) outside Cosmos's lists takes the preset's part for that state;
  - each of these is reported as a problem.

  This is stricter than Cosmos, which paints an unknown fill solid and an unknown shape square: here the fallback stays on the preset's look (my call).
- **An identical pair that comes from storage**, wherever it was written (`config.json`, the overrides, the preferences, the store later), is drawn as written. The validation returns the rule's findings with the style, so `config.json`'s banner can name them, and the editor opens on that style with its red banner, Save blocked until it is fixed. No other screen shows a banner for it (my call).

### 4. Where the style applies

Everything below reads the resolved style through one hook. Nothing else knows about presets.

- **The map** (`ClusterMap`: Overview's map card, the Slurm page's map, any other): `states={…}` from the style. NodeGrid draws the legend, the group counts and the tooltip from the states, so they follow.
- **The Slurm partitions:**
  - The bar segments take `nodeGridStateClass(style)`, as they do today from the fixed states, with `forced-color-adjust-none`.
  - The swatches of the partition cards' lists now draw the shape too. A small `StateMark` component draws a `MarkStyle` at a given size: square, circle, or a diamond with `[--node-grid-hatch-angle:90deg] [--node-grid-half-angle:135deg]`, and a smaller box for `dashed`, as NodeGrid does. It draws all 5 fills × 3 shapes, as NodeGrid does; nothing restricts the picker's combinations. Badges use it too.
  - `StateMark` is a Cosmos candidate: it goes into `docs/cosmos-ports.md` and the README's Known limitations.
- **The badges of a node's state** (maintainer, B2). A `NodeStateBadge({ layer, state })`: Cosmos `Badge` in its neutral intent, its icon the state's `StateMark`, its text the state's label. It replaces:
  - Hosts: the State column (federated layer), Supervision (supervision layer) and Slurm (slurm layer);
  - on the host page, wherever it says a node's state on a layer. 9.3 (the new host page) should land before 8.5.2, so 8.5.2 adopts the badge in the new page: the State card of the Overview tab, and the header where it names a layer's state. The Needs attention band keeps its chips. The old page, moved by 9.3 to `src/pages/host-old/` at `/hosts_oldpage/`, is left as it is: it goes away later. If 8.5.2 lands first, the current page's state tiles take the badge: Supervision, Operation (power layer), Slurm (with "Not a Slurm node" as the slurm `none` badge) and Alerts, where the worst firing severity gives `critical` or `warning` and none firing gives `none`.

  - **The words do not change** (my call: no regression in Hosts, its filters or their tests). A badge says what it says today: "OK", "Error", "Maintenance", "Unknown", "Idle"… Where the map's label is longer, the state has a short badge label: "Unknown" for the `unknown` of every layer, whose map labels are "Unknown or old data" and "Never probed".
  - Hosts' Power column stays plain text. Its Slurm column keeps "—" for a node that is not a Slurm node, and its Supervision column keeps "—" for a host the Supervision pack does not list, as today (my call: no new badge where there was none; the map's `unknown` for such a host predates 8.5). The icons and intents of `SLURM_LOOKS` and of the host page's `POWER` that badges no longer use go, with what reads them, so no dead code is left. `StateBadge` stays for the source tiles only.
- **The 10.x Operations page** uses `NodeStateBadge` in its Now table and its issue panel once 8.5.2 is on main (the Operations session has it in its task briefs).

### 5. Settings, Configuration, Node map style (admin)

A new section right after Slurm: "Node map style", described as "How the maps, their legends, the partition bars and the host badges draw each state, for everyone. Each person can pick their own in Preferences." Only the admin sees it, as the rest of the tab.

- **Preset.** Four cards in a radio group (Cosmos `OptionCard`), each with its label, its one-line description, and the marks of the Slurm and Supervision layers as its preview.
  - The checked card says "Edited: N states" with a "Reset all" button when the style has edits.
  - Picking another preset with edits asks first, in a Cosmos dialog: "Switch to Colorblind-safe? Your 3 edited states go back to its styles. Nothing is saved until you press Save." with "Keep BlueBanquise" and "Switch". Switching drops the edits (maintainer, R1).
- **States** (maintainer, L1).
  - A `SegmentedControl` picks the layer: Federated, Supervision, Power, Slurm, Alerts. A layer with a warning shows it in the option's `badge`.
  - Under it, one `FormRow` per state:
    - the label;
    - the meaning as description, or "Edited · preset: Teal, half, square" once edited;
    - a `MarkStylePicker`;
    - for an edited state, an icon button "Reset Mixed to the preset".
  - Under the rows of an edited layer: "Reset Slurm to the preset".
  - On the federated layer, one line says that the red dot of an error under maintenance stays as it is.
- **The preview**, beside the rows (under them below the `lg` breakpoint), titled "Preview, sample nodes":
  - a NodeGrid of sample nodes for the layer, every state shown at least once, with its legend;
  - on the Slurm layer, two sample partition bars;
  - three sample Hosts rows with their federated, supervision and slurm badges.

  It redraws on every pick. The sample is fixed and deterministic, and shows every state, which the live cluster may not (my call). The preview is labelled as a sample, so it never passes for data.
- **The warning** (maintainer, W1).
  - **Color alone.** An `AlertBanner` (warning) at the head of the layer's rows: "**Mixed and Allocated differ by color alone** (teal and violet, same fill and shape). Someone who does not see colors well tells them apart only in the tooltip. Give one of them another fill or shape." When the two colors are a Cosmos pair, it adds: "These colors also look alike for many people with a color deficiency." Each row concerned shows a warning sign by its label, and the layer's option shows the warning. Save stays enabled (maintainer).
  - **Identical.** The banner is red: "**Mixed and Allocated look the same** (Violet, solid, square). Nobody can tell them apart on the map. Change one of them to save." Save is disabled until it is fixed (maintainer).
  - Several pairs in one layer are listed in one banner, separated by semicolons.
- **The draft.** The section edits the same draft as the rest of the tab (`useConfigDraft`). So Save, Discard, "Unsaved changes", the leave guard, the role-switch guard and "Back to the deployed config" cover it with no new mechanism.
  - The draft can hold the preset and each state's look as text fields, `nodeMapStyle.preset` and `nodeMapStyle.slurm.mix` = `teal half square`. An identical pair is then an error on both fields, which already disables Save. This is a suggestion: the builder may hold it another way, as long as those behaviors hold.
- **The overrides.** `ConfigOverrides` gets `nodeMapStyle`: the whole style as the admin saved it, preset and edits. It replaces the deployed one; it is not merged with it state by state (my call: what the admin saved is what everyone sees). `applyOverrides` validates it like the other keys.
- **Download config.json** writes `nodeMapStyle` with the preset and the edits only.

### 6. Settings, Preferences, Node map style (each person)

A new section before Appearance (my call), for everyone, viewers included (maintainer).

- A radio group:
  - **Site style**, "BlueBanquise, edited by the admin. Follows the admin's changes." It names the site's preset and says "edited" when the site has edits.
  - **My own style**, "For you only, in this browser now, with your account later."
- **My own style** shows the same editor as section 5: presets, layer tabs, rows, preview, warning and resets (maintainer, P1). Picking it copies the site style as its starting point.
- **Save and Discard.** The editor keeps its own draft here too, with a `FormFooter`, and leaving with unsaved changes asks first. The other preferences apply at once. This one does not, because the rule must be able to block a save, and 22 pickers applied one by one would redraw every map mid-edit (my call).
- Going back to **Site style** asks first when an own style exists: "Drop your own style? The maps go back to the site style." Confirming deletes the personal style.
- One editor component serves both sections: what it edits and where it saves are its props.

### 7. Storage

- **The site style, deployed.**
  - It is a `config.json` key, `nodeMapStyle`:

    ```json
    "nodeMapStyle": {
      "preset": "colorblind",
      "states": { "slurm": { "mix": { "intent": "teal", "fill": "half", "shape": "square" } } }
    }
    ```

  - `validateConfig` reads it with the validation of section 3. A problem joins the existing config warning banner, and an unknown key under `nodeMapStyle` is reported as under `links`, `slurm` and `kpis`.
  - An identical pair in a deployed file cannot be refused. The banner says it ("nodeMapStyle draws Mixed and Allocated the same"), and the map draws it as written (my call).
  - The template gains `"nodeMapStyle":{"preset":"${BBUI_NODE_MAP_PRESET}"}`, and the Dockerfile `BBUI_NODE_MAP_PRESET=bluebanquise`.
  - Per-state edits are deployed by mounting a template, as `kpis` are.
- **The site style, edited by the admin:** the overrides of section 5, in `bbui.config` (maintainer).
- **The personal style:** a field of `Preferences`, `nodeMapStyle: NodeMapStyle | null`, null by default, meaning "follow the site". It is loaded with the section 3 validation, and a bad value gives null. `version` stays 1 (maintainer).
- **Phase 2.** The BBUI store takes both as they are: the override in `config_overrides`, the personal style in the preferences document. The store session has been told (maintainer: "normalement tout passe dans store BBUI").

### 8. Roles

| Role     | Site style (Configuration)         | Own style (Preferences) |
| -------- | ---------------------------------- | ----------------------- |
| Viewer   | No (the tab's lock, as today)      | Yes                     |
| Operator | No                                 | Yes                     |
| Admin    | Yes                                | Yes                     |

### 9. Keyboard, screen readers and forced colors

- `MarkStylePicker`, `SegmentedControl`, the option cards and the dialog bring their own keyboard handling and names.
- The preview NodeGrid is named "Preview of the Slurm layer".
- The warning banner is a status: it is read when it appears and is not repeated on every pick.
- Every mark, swatch, bar and badge icon keeps `forced-color-adjust-none`, as NodeGrid's marks do.

### 10. Narrow screens

At 390 px:
- the preset cards go two per line, then one;
- the layer control wraps;
- each state row puts its picker under its label;
- the preview goes under the rows.

Nothing scrolls sideways (8.2's 390 px pass applies).

## Cosmos

- **0.14.0**, used as it is:
  - `NodeGridIntent` (ten colors), `NodeGridFill` (five), `NodeGridMark` (three);
  - `MarkStyle`, `MarkStylePicker`, `nodeGridStateClass`;
  - the category colors' theme variables (BB UI already imports `@sckyzo/cosmos-theme/vars`).
- **No breaking change** between 0.13.0 and 0.14.0 in theme, react or charts.
- **Candidate for Cosmos:** `StateMark`, a mark of a `MarkStyle` at a size, outside NodeGrid. Listed in `docs/cosmos-ports.md`; not ported in 8.5.

## Tests

Each bug fix in the PRs starts with a failing test. New behavior is covered where it can break.

- **Unit:**
  - every preset keeps the rule on every layer, and no layer of the Colorblind-safe preset holds a Cosmos alike pair;
  - resolve: the personal style beats the site's, an edit beats the preset;
  - edits: a state edited back to its preset's look is not kept;
  - the rule: color alone, `alike`, identical, several pairs;
  - validation of `config.json`, the overrides and the preferences, field by field: an unknown preset, layer, state or part, and a non-object;
  - `validateConfig`'s banner for problems, unknown keys and an identical pair;
  - `applyOverrides` with a `nodeMapStyle` override;
  - the preferences loader with `nodeMapStyle`.
- **Component:**
  - a pick redraws the preview and marks the state as edited;
  - the color-alone banner and the row signs, and the identical banner with Save disabled;
  - the three reset levels;
  - a preset switch with edits asks, and Cancel keeps them;
  - Discard and the leave guard cover the section;
  - "Back to the deployed config" clears it;
  - Download writes the edits only;
  - Preferences: own style from the site's, Save, back to the site style asks;
  - a viewer gets Preferences and not Configuration.
- **End to end:**
  - a `config.json` with `"preset": "colorblind"` paints an Allocated mark in the info blue, read from the page;
  - an admin's edit shows on the map, the partition bars and a Hosts badge, and stays after a reload;
  - a personal style beats the site's for that browser only (in 8.5.4, set through the Preferences section; 8.5.2 covers the preference's resolution with unit tests);
  - the runtime image renders `BBUI_NODE_MAP_PRESET`;
  - at 390 px, no sideways scroll on both sections.
- **Seeded figures:** no new random draw anywhere. The preview's sample is a fixed list.

## Files

| File                                                                     | Change                                                                                                              |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `package.json`, `pnpm-lock.yaml`                                         | Cosmos 0.14.0                                                                                                       |
| `src/components/mapLayers.ts`                                            | State ids and labels without their look; the look comes from the style                                              |
| new: style module, its provider and hook, `StateMark`, `NodeStateBadge`  | Sections 3 and 4                                                                                                    |
| `src/components/ClusterMap.tsx`, `src/pages/slurm/Partitions.tsx`        | Read the style                                                                                                      |
| `src/pages/Hosts.tsx`, the host page's State card and header (9.3)       | `NodeStateBadge`; `src/pages/host-old/` untouched                                                                   |
| `src/components/SlurmBadge.tsx`, `src/components/slurmLooks.ts`          | What the badges no longer use goes                                                                                  |
| `src/config.ts`, `src/app/configOverrides.ts`, `src/app/preferences.ts`  | The key, the override, the preference                                                                               |
| `src/pages/settings/`                                                    | The shared editor, the Configuration section, the Preferences section, `useConfigDraft`                             |
| `docker/config.json.template`, `Dockerfile`                              | `BBUI_NODE_MAP_PRESET`                                                                                              |
| `README.md`, `docs/cosmos-ports.md`                                      | Section below; `StateMark` as a candidate                                                                           |

## The README

- **Configuration:**
  - `BBUI_NODE_MAP_PRESET` in the variables table;
  - a short "Node map style" part: the presets, the `nodeMapStyle` key with an example, the ids of section 1, and per-state edits by mounting a template, as for `kpis`.
- **The BlueBanquise rules the UI keeps:** "status is never color alone" now says how the rule holds when the style is editable: the presets keep it, an edit that breaks it shows a warning, and two identical states cannot be saved.
- **Known limitations:** `StateMark` as a Cosmos candidate. In the demo, both styles live in the browser, like the other overrides and preferences.

## Delivery

Four PRs, in this order. Each is reviewed, and merged once its CI is green.

| PR    | Title                                                       | Content                                                                                                                                                                                                                       | Needs |
| ----- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 8.5.1 | `chore: adopt Cosmos 0.14.0 and draw the approved Slurm look` | The bump. The Slurm layer takes the approved look (fixed, as today's states are). `StateMark` for the partition swatches, since `half` and `dashed` need their shape there. The 9.x session is told when it lands. | —     |
| 8.5.2 | `feat(map): draw each state from a style with presets`      | Sections 1 to 4 and 7: the model and presets, the `config.json` key and `BBUI_NODE_MAP_PRESET`, the override and the preference fields (no UI yet), the provider, the map, the bars, `NodeStateBadge`. README configuration. | 8.5.1 |
| 8.5.3 | `feat(settings): set the node map style of the site`        | The shared editor and the Configuration section (section 5). README rules.                                                                                                                                                  | 8.5.2 |
| 8.5.4 | `feat(settings): choose my own node map style`              | The Preferences section (section 6).                                                                                                                                                                                         | 8.5.3 |

8.5.1 is small and can land while 8.5.2 is built on its branch. 8.5.3 and 8.5.4 are built one after the other, since they share the editor. The plan says which tasks within them run in parallel.

## Left to the builder

- Where the style module, the provider and `StateMark` live, and their names.
- How `mapLayers.ts` comes to the ids of section 1 (rename or map).
- How the draft holds the style (section 5 suggests text fields).
- How the warning sign sits by a row's label, with Cosmos means.
- The sample nodes of the preview, as long as every state of the layer shows.
- The exact sizes of `StateMark` in a badge and in a partition list, taken from NodeGrid's.

## My calls

1. The error-under-maintenance dot stays fixed.
2. Badges that are not a node's state (source health, alert severity, stale) keep their colors.
3. The approaches: one module and one context; the preset plus edits stored, not the resolved looks.
4. Readable ids in `config.json`, Slurm's own short names for its states.
5. A bad part of a stored look falls back to the preset's part, not to Cosmos's solid square. An identical pair from storage is drawn as written; `config.json`'s banner and the editor name it.
6. Internal layer and state ids stay; one table maps them to the public ids.
7. Badges keep today's words ("Unknown" as the short label of every `unknown`), and Hosts keeps "—" where it has it today.
8. The admin's override replaces the deployed style whole.
9. An identical pair in a deployed `config.json` is reported, not refused.
10. The preview draws a fixed sample that shows every state, labelled as a sample.
11. Hosts' Power column stays text, and Slurm keeps "—" for a node that is not a Slurm node.
12. Node map style comes right after Slurm in Configuration, and before Appearance in Preferences.
13. The personal editor has its own Save, unlike the other preferences.
14. Four PRs as listed.

## The maintainer's answers (2026-12-15)

After the mockup, by multiple choice:

1. **Presets:** the four as mocked.
2. **Listing:** L1, one tab per layer, the preview beside the rows.
3. **Warning:** W1, a banner at the head of the layer, a sign on each row, a mark on the layer's tab. Save stays enabled.
4. **Identical states:** Save is blocked.
5. **Badges:** B2, neutral, with the state's mark as their icon.
6. **Preferences:** P1, the same editor as the admin's.
7. **Reset:** R1, per state, per layer and all; a preset switch with edits asks first.
8. **Storage:** like the other settings (`config.json`, the overrides, the preferences). The BBUI store session is told to take them in.
