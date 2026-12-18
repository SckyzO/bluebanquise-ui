# Settings and Profile split Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split today's Settings page into Profile (`/profile`, everyone, applied at once) and Settings (`/settings`, admin only, one draft and one Save in the header), both in the same 960 px frame with underline tabs, add custom sidebar links, and swap the hand-made controls for the Cosmos 0.15.0 components.

**Architecture:** Five parts, in four branches plus a blocked one:
- **A** (shared groundwork and the fixes that ride along) merges first.
- **B** (Profile) and **C** (Settings) run in parallel, in two sessions, on disjoint files, both built on A.
- **D** (custom links) follows C.
- **E** (link icons) waits for a Cosmos release with `IconPicker`.

Both pages read the open tab from `?tab=` through one helper (`src/pages/tabParam.ts`, Part A). Every draft lives at page level, above the `Tabs`, because a closed `Tabs.Panel` is not rendered. `LeaveGuard` asks on a change of page, never on a change of tab. Settings keeps `useConfigDraft` as its single draft. The draft now also returns `changed`, and a pure module maps each field to its tab.

**Tech Stack:** React 19, React Router 7 (data router, `Navigate`, `useBlocker`, `useSearchParams`), TypeScript, Cosmos 0.15.0 (`Tabs.Trigger dirty`, `NumberInput unit controlWidth`, `AppearanceSettings systemSwitch`, `AvatarUploader cropTo onCropped`, `NodeStateBar`, `Repeater`, `StatefulSaveButton`, `UnsavedIndicator`, `SectionCard icon action`, `Sidebar footer`), lucide-react 1.90.0, Vitest + RTL, Playwright. Containers only.

**Spec:** docs/superpowers/specs/2026-12-18-settings-profile-ux-design.md

## Global Constraints

- Containers only: `./devctl run pnpm vitest run <file>` for one file, `./devctl run pnpm tsc -b --noEmit` to typecheck. Never pnpm or node on the host.
- Heavy runs: `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make check`. `make test-e2e` takes `/tmp/bbui-e2e.lock` itself: never wrap it in a second flock on that file.
- Commits: Conventional Commits, in English. Write the message to a file and run `git commit -F <file>`. Never amend. No trailer, and no mention of any tool or assistant.
- A bug fix comes with a test that fails before it. No dead code. End-to-end tests wait on conditions, never on sleeps.
- Cosmos stays at 0.15.0 for A to D. E bumps it only once the `IconPicker` release is out and I have approved the bump.
- Storage keys and shapes do not change: `bbui.preferences`, `bbui.appearance`, `bbui.config`, `bbui.sources`, `bbui.notified`, `bbui.slurm.partitionsLayout`. One new key: `bbui.avatar`.
- Frame for both pages: `PageContainer` at its default width (960 px), then `PageHeader as="h1"`, then underline `Tabs` with an icon on each tab, the open tab in `?tab=`.
- A tab change replaces the history entry and keeps the other query parameters.
- Profile tabs: `account` Account `UserRound`, `appearance` Appearance `Palette`, `preferences` Preferences `SlidersHorizontal`, `node-map` Node map `LayoutGrid`, `saved-filters` Saved filters `Bookmark`, `browser-data` Browser data `HardDrive`. Fallback: `account`.
- Settings tabs: `general` General `Settings2`, `pages` Pages `PanelsTopLeft`, `node-map` Node map `LayoutGrid`, `operations` Operations `Gauge`, `data` Data & deployment `Database`. Fallback: `general`.
- Redirects, all with `replace`:
  - `/settings?tab=preferences` goes to `/profile?tab=preferences`;
  - `/settings?tab=configuration` goes to `/settings?tab=general`;
  - the anchors `#links`, `#operations` and `#node-map-style` pick General, Operations and Node map; any other anchor gives the default tab;
  - the other query parameters are kept.
- Settings is for the admin only. A viewer or an operator who opens it is sent to `/profile` (`<Navigate replace>`).
- Save reasons: `SAME_LOOK_REASON` when only style fields are wrong. Otherwise "Fix the fields in red to save", and "Fix the fields in red on {Tab} to save" once a Save has opened that tab.
- No sticky bar over the content: neither the Settings `FormFooter` nor the own-style `FormFooter` is sticky.
- Avatar: `AvatarUploader cropTo={128} maxSizeMB={2}`, a PNG data URL under `bbui.avatar`.
- Saved filter names: trimmed, not empty, at most `NAME_MAX` (60), unique per page with case ignored.
- Operations fields: `NumberInput` with `min` and `max` from `OPERATIONS_RANGES`, `unit` `min` (or `%` for `stormRackPercent`), and `controlWidth="w-44"`.
- Custom links:
  - each one is `{ name, url, icon?, operatorsOnly? }`;
  - the name is trimmed, 1 to 40 characters;
  - the URL is `http:` or `https:`, checked by `new URL().protocol`;
  - at most 20 links (`CUSTOM_LINKS_MAX`), default `[]`;
  - a new row is `{ name: '', url: 'https://', icon: 'link' }`.
- Before each PR:
  - `flock … make check` and `make test-e2e` are green;
  - screenshots of the changed pages, at 1440 px, are compared with the mockup in `../bluebanquise-ui-batch/.superpowers/mockups/settings-profile/`.
- After each merge, the merging session rebuilds the demo with `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock /home/sckyzo/Dev/work/apps_repo/monitoring-stacks/bluebanquise-ui-batch/.superpowers/handoffs/demo-rebuild.sh`.

## Review Focus

Five ways the spec can bite a user that no other task test covers. Each one has its test in the task named in brackets.

1. **Enter in an Operations field holding a value it did not commit.** Cosmos `NumberInput` passes a value only while it is in range, and clamps it on blur. Enter fires before any blur. So "0", or "7.5" (`parseFloat` passes decimals), could save the previous value, or a non-integer that `validateConfig` then refuses. What is saved must be what the field shows after the clamp and the rounding. [C5]
2. **`bbui.avatar` unreadable or unwritable.** `useAvatar` runs in the Shell, on every page.
   - A `getItem` that throws (blocked storage) must not break the app.
   - A `setItem` that throws (quota) keeps the previous photo, with a toast.
   - A photo changed in another browser tab reaches the user menu. [B2, B6]
3. **A malformed custom link.** The cases:
   - an item that is not an object;
   - a name that is only spaces, or 41 characters long;
   - `operatorsOnly: "yes"`;
   - a hand-edited `bbui.config` with `javascript:alert(1)`.

   None of them reaches the sidebar, and none of them shows to a viewer. `operatorsOnly` must be a boolean when present: anything else drops the item, so that a link meant for operators never leaks to a viewer. [D1, D2, D3]
4. **A role switch away from admin while on Settings.**
   - With a dirty draft, it asks first, and Discard lands on `/profile`.
   - With a clean draft, it lands on `/profile` at once.
   - "Keep editing" stays on Settings with the draft. [C3]
5. **Rename to the same name in another case** ("Critical" to "critical"), or to a name that a filter of another page uses: both are allowed.
   - A refused name followed by Escape gives back the old name.
   - `id`, `page`, `search` and `createdAt` do not change. [B1, B8]

---

## Who does what

| Part | Owner | Branch | Starts | Merges |
|---|---|---|---|---|
| A, groundwork and the fixes that ride along | settings-refacto | `fix/settings-groundwork` | now, from main | first |
| B, Profile | Bluebanquise UI | `feat/profile` | once A is merged | before C |
| C, Settings | settings-refacto | `feat/settings-admin` | once A is merged | after B: merge main into it first (Task C8) |
| D, custom links | settings-refacto | `feat/custom-links` | once C is merged | after C |
| E, link icons | settings-refacto | `feat/link-icons` | **blocked**: the Cosmos `IconPicker` release, and my go-ahead for the bump | last |

Part A is larger than the spec's list of three fixes. It also holds what B and C both need before they can run in parallel:
- the `?tab=` helper;
- `LeaveGuard` taking a set of tabs;
- the card icons;
- the `StateBar` wrapper over `NodeStateBar` and the preview's extra room, which touch the preview that both B and C show.

Otherwise C would break the guard for tab switches until B merged.

## File ownership

The rule: B adds, C removes or moves. When a file is in more than one part, the later branch merges main and integrates. History is never rewritten: no rebase, no force push. Until C ships the sidebar footer link, the user menu keeps its Settings item, so an admin always has a way in.

| File | A | B | C | D | E |
|---|---|---|---|---|---|
| `src/index.css` | font imports | | | | |
| `src/pages/tabParam.ts` (new) | creates | uses | uses | | |
| `src/pages/settings/oldTabs.ts` (new) | creates | uses (`PreferencesTab`) | deletes | | |
| `src/pages/settings/LeaveGuard.tsx` | `tabs` and `within` props | | | | |
| `src/pages/settings/LeaveGuard.test.tsx` | rewrites "the tab the guard sits on" | adds the Profile cases | moves the fixture to `?tab=general` | | |
| `src/pages/settings/SettingsSection.tsx` | icon map (today's ids) | `action` slot, ids `account` and `browser-data` | ids `grouping`, `ages`, `reset` | id `custom-links` | |
| `src/pages/slurm/Partitions.tsx`, `src/pages/Slurm.test.tsx` | `StateBar` over `NodeStateBar` | | | | |
| `src/pages/settings/nodeMapStyle/*` | preset preview, container query, preview room | | | | |
| `src/app/routes.tsx` | | adds `profile` | | | |
| `src/app/Shell.tsx` | | avatar on the trigger, Profile menu item | removes the Settings menu item, adds the sidebar footer link, changes the Admin hint | custom links under Tools | their icons |
| `src/app/Palette.tsx`, `Palette.test.tsx` | | adds Profile | Settings for the admin only | | |
| `src/app/App.test.tsx` | | adds the Profile and avatar tests | replaces "opens Settings from the user menu", changes the Admin hint | adds the sidebar link tests | |
| `src/app/shortcuts.ts` | | drops `short` | | | |
| `src/app/savedFilters.ts`, `src/app/avatar.ts` (new) | | owns | | | |
| `src/pages/Profile.tsx`, `src/pages/Profile.test.tsx`, `src/pages/profile/*` (new) | | owns | | | |
| `src/pages/settings/{Time,Notifications,Keyboard,SavedFilters,NodeMapStyle}Section.tsx`, `NodeMapStyleSection.test.tsx`, `PreferenceSections.test.tsx` (new) | | edits (they stay in this folder) | | | |
| `src/pages/settings/PreferencesTab.tsx` | | passes the lifted draft | deletes | | |
| `src/pages/settings/AppearanceSection.tsx`, `SettingsLayout.tsx`, `sections.ts` | | | deletes | | |
| `src/pages/Settings.tsx` | uses `tabParam` | | rewrites | | |
| `src/pages/Settings.test.tsx` | | drops "Most used is a readable caption…" | rewrites (Test map below) | adds the custom links tests | adds the picker test |
| `src/pages/settings/ConfigurationTab.tsx`, `OperationsSection.tsx` | | | moves into `SettingsForm.tsx` and `tabs/*` | | |
| `src/pages/settings/useConfigDraft.ts`, its test | | | `changed`, the Operations check | the `customLinks` field | |
| `src/config.ts`, `config.test.ts`, `src/app/configOverrides.ts`, its test | | | | own | |
| `tests/e2e/helpers.ts` | | | adds `openSettings` | | |
| `tests/e2e/settings.spec.ts` | | | rewrites, and removes what B moved | adds the links tests | |
| `tests/e2e/profile.spec.ts` (new) | | owns | | | |
| `tests/e2e/phone.spec.ts` | | adds the `profile-*` visits | replaces the `settings-*` visits | | |
| `tests/e2e/node-map-style-editor.spec.ts` (new) | creates | moves its URL to `/profile?tab=node-map` | | | |
| `tests/e2e/fonts.spec.ts` (new) | creates | | | | |
| `README.md` | | Profile paths | Settings paths, roles table | the `customLinks` section | |
| `docs/cosmos-ports.md` | `StateBar` row | | rows for `StatefulSaveButton` and `SettingsLayout` | | |
| `src/app/linkIcons.ts`, `tests/build/icon-chunk.sh`, `Makefile`, `package.json` | | | | | own |

The host rework (PR 5 and PR 6) and Operations 10.4 also touch `routes.tsx` and `README.md`: whoever merges second integrates.

---

## Test map

### `src/pages/Settings.test.tsx`, by current test

The legend:
- **P** moves to `Profile.test.tsx`, Part B, rendered at `/profile?tab=<tab>`;
- **S** stays in `Settings.test.tsx`, Part C, adapted to the tab and the header Save;
- **R** is replaced by the named test;
- **D** is dropped, with the reason.

`describe('the Settings page')`

| Line | Test | Fate |
|---|---|---|
| 196 | opens on Preferences, and on Configuration with ?tab=configuration | R: C3 "opens on General, and each tab from its ?tab=", and B5 "opens on Account, and each tab from its ?tab=" |
| 206 | falls back to Preferences for ?tab=nope | R: C3 "falls back to General for ?tab=nope", and B5 "falls back to Account for ?tab=nope" |
| 211 | switching tabs replaces the history entry and keeps the other parameters | S (C3, General to Pages), and a copy as P (B5) |
| 223 | the Preferences tab lists Time, Notifications, Keyboard, Saved filters, Node map style, Appearance, in that order | R: B5 "the Preferences tab holds Time, Notifications and Keyboard, in that order" |
| 236 | Time holds the times and the default chart range | P |
| 243 | Open Customize opens the Customize drawer | P (B7) |
| 253 | the section list lists the sections, and a button jumps to its section | D: the section list goes. Each tab from its URL covers the reach (C3) |
| 274 | the section list marks the section being read | D: the section list goes |
| 318 | there is no appearance control on the Settings page | R: B7 "Appearance holds AppearanceSettings with System first and its switch" |
| 325 | Times switches the zone | P |
| 334 | Charts sets the default range | P |
| 346 | Keyboard switches the single-key shortcuts, and Show all opens the list | P |
| 369 | switching from admin to viewer on Configuration shows the lock | R: C3 "a switch away from admin lands on /profile, at once when clean" |
| 377 | a viewer sees the lock and no form | R: C3 "a viewer or an operator who opens /settings lands on /profile" |
| 385 | shows the demo banner to an admin | S, as "shows the demo banner on every tab" |
| 390 | the sections are rows in the frame of Preferences, with their own list | R: C3 "each tab holds its cards, in order" |
| 414 | the footer shows only while the draft differs | R: C4 "Unsaved changes and Discard show in the header only while the draft differs" |
| 426 | an edit changes the draft, and Save applies it | S |
| 439 | Save keeps the focus on the field last edited, and announces the save | S |
| 450 | Save and Discard move the focus to the first section when no field was edited | S: to the first card heading of the open tab |
| 465 | Discard keeps the focus on the field last edited | S |
| 474 | Enter in a field saves, as the form is a form | S |
| 482 | Enter does nothing while a field is in error | R: C4 "Enter with a field in error saves nothing and focuses the first field in red" |
| 490 | Discard restores the applied values | S |
| 498 | an invalid link shows its error, disables Save, and is not applied | R: C4 "an invalid link shows its error, and Save leaves it unapplied" |
| 506 | Save is described by the reason it is disabled | R: C4 "Save is described by the reason, which names the tab once Save opened it" |
| 520 | names the style as the reason Save is disabled when only the style is in error | S (C4): the reason is `SAME_LOOK_REASON`, and Save opens Node map |
| 547 | tells an admin with a personal style that the site style is not on their maps | S: the text names "Profile, Node map" |
| 561 | trims a URL when it is saved | S |
| 574 | refuses a Cards limit above 999 and saves one of 999 | S (Pages) |
| 586 | never blocks the form on a deployed value it did not edit | S |
| 601 | another tab saving updates a clean form, and keeps what is typed in a dirty one | S |
| 622 | announces a source latency in a status that is there before the test runs | S (Data) |
| 630 | puts the Test result under the field, so that the row keeps its width | S |
| 638 | Test checks the value in the field, saved or not | S |
| 653 | clears a Test result once the field is edited | S |
| 666 | a field is named by its row and described by its description, with no hidden copy | S |
| 676 | Download config.json waits for a save, and says so | S |
| 690 | Back to the deployed config says that the unsaved changes go too, and looks like it | S (Reset card) |
| 709 | every section button of both tabs leads to a section | D: no section list. C1 "an old anchor picks its tab" covers the old targets |
| 729 | writes a description of two sentences with its periods, and a phrase without | S over the five tabs (C3), and P over the six Profile tabs (B5) |
| 750 | Time says how times are shown and which range charts open with | P |
| 757 | Most used is a readable caption that names its list | D (B3): the spec drops the Most used list |
| 764 | Back to the deployed config asks first, clears the overrides and keeps the sources | S |
| 794 | Download config.json produces the saved config | S |
| 808 | has no Test button when the data does not come from the simulator | S |
| 813 | the data sources card says phase 2 and simulated | S |

`describe('the Tile expressions section')`, lines 832, 844, 856, 865, 876, 884 and 899: all S, on the Data tab. Line 865, "a blank row shows an error and blocks Save", now means that Save leaves the override unapplied and opens Data.

`describe('the Operations thresholds')`

| Line | Test | Fate |
|---|---|---|
| 938 | shows the five fields with their defaults, in the order of the spec | R: C5 "Grouping then Age colours: five NumberInputs with their unit, range in words and defaults" |
| 959 | the admin edits Operations and saves | S |
| 970 | says under the amber age that it stays below the red one | S: "From 1 to 1440 minutes, below the red age" |
| 979 | keeps Save disabled while the amber age is not below the red one | R: C5 "Save with the amber age at or above the red one opens Operations and applies nothing" |
| 988 | Download config.json carries the saved thresholds | S |
| 1002 | an operator sees the lock | R: C3 redirect test (line 377 above) |

`describe('leaving the Configuration tab with unsaved changes')` becomes `describe('leaving Settings with unsaved changes')`.

| Line | Test | Fate |
|---|---|---|
| 1024 | through the palette asks first, and Keep editing keeps the draft | S |
| 1042 | through g a asks first, and Discard leaves | S |
| 1053 | switching to Preferences while dirty asks first | R: C3 "switching tabs while dirty asks nothing, keeps the draft and dots the tab" |
| 1067, 1074, 1083, 1092, 1107, 1115 | a clean form leaves without a question; a hash on the same page is not a leave…; another parameter on the same page is not a leave; Back asks first, and Keep editing stays; the question looks like the risk it is…; a reload or a closed tab asks through the browser | S |

The other describes:
- `describe('the Notifications section')`, lines 1153 to 1349, all fifteen tests: P, on the Preferences tab. "Send a test" now sits in the card header, and is found by its name as before.
- `describe('the Saved filters section')`, lines 1393, 1402, 1413, 1422, 1429 and 1436: P, on the Saved filters tab.
- `describe('the Host page setting')`:
  - 1450 (shows its three options and its help text to an admin) and 1464 (stores the choice on Save): S, on Pages;
  - 1471 (is not shown to someone who is not an admin): R, by the C3 redirect test.

B copies the P tests into `Profile.test.tsx` and does not delete them from `Settings.test.tsx`, where the old Preferences tab still exists. C deletes them when it removes that tab (C8).

### `tests/e2e/settings.spec.ts`

Every test that stays opens the page with `openSettings(page, tab)` (C8), not with `page.goto('/settings?tab=configuration')`.

| Line | Test | Fate |
|---|---|---|
| 3 | an admin's Grafana link reaches the Open in Grafana toast | S (`general`) |
| 20 | an admin saves a new cluster name, and the sidebar shows it | S |
| 35 | Enter in a field saves, says so, and the focus stays on the field | S |
| 48 | Keep editing after the palette gives the focus back to the field that had it | S |
| 69 | a palette jump stopped by unsaved changes puts the focus in the question | S |
| 89 | a field focused under the sticky footer scrolls clear of it | D: the footer goes. R: C4 "with a dirty draft, the last row of the preview table is not covered" |
| 118 | leaving Settings with unsaved changes asks first | S |
| 134 | a role switch with unsaved changes asks, and the focus returns to the user menu | S |
| 161 | Open Customize opens the drawer, and the section list jumps to a section | R: B10 `profile.spec.ts` "Open Customize opens the drawer", and C8 "each tab opens from its URL, and an old link lands on its tab" |
| 184 | the rack losing power gives one notification, named after the rack, in a hidden tab | P: `profile.spec.ts`, at `/profile?tab=preferences` |
| 249 | an admin's style override shows on the map, the partitions and a Hosts badge after a reload | S (`node-map`) |
| 298 | a colorblind config.json paints Allocated in blue | S |
| 330 | a personal style shows after a reload, and a fresh browser context still has the site style | P: `profile.spec.ts`, at `/profile?tab=node-map` |
| 361 | leaving Settings with an unsaved own style asks first | P, as "leaving Profile with an unsaved own style asks first, and a tab switch does not" |
| 432 | an admin gives Mixed another look, saves, and the Slurm map shows it | S (`openStyleSection` calls `openSettings(page, 'node-map')`) |
| 446 | two identical states disable Save | R: "two identical states: Save says why and leaves the style unsaved" |
| 458 | leaving Settings with an unsaved style asks first | S |
| 470 | a role switch with an unsaved style asks first | S |
| 485 | the node map style section does not scroll sideways at 390 px with a picker open | S |
| 495 | the own style editor does not scroll sideways at 390 px with a picker open | P: `profile.spec.ts` |
| 508 | Reset a layer keeps the focus on the layer menu | S |
| 517 | Download config.json holds the style's edits | S |

The P tests: B copies them into `profile.spec.ts`, and C deletes them from `settings.spec.ts`.

### `tests/e2e/phone.spec.ts`

- `settings-preferences` is replaced by `profile-account`, `profile-appearance`, `profile-preferences`, `profile-node-map`, `profile-saved-filters` and `profile-browser-data` (B10), for both roles, by `page.goto`.
- `settings-configuration` is replaced by `settings-general`, `settings-pages`, `settings-node-map`, `settings-operations` and `settings-data` (C8). These are reached through `openSettings` and run for Admin only: a visit gets an optional `go(page)` and `adminOnly: true`.

### Other test files

- **`Palette.test.tsx`**: line 192, "lists Settings, and opens /settings with it", is replaced by B5 "lists Profile for every role, and opens /profile" and by C7 "lists Settings for an admin only". Line 500 stays.
- **`App.test.tsx`**:
  - line 37, the role hints: S, with the Admin hint "Operator, plus Settings" (C7);
  - line 94, "opens Settings from the user menu": R, by C7 "shows Settings at the bottom of the sidebar for an admin only, and no Settings item in the user menu", and by B6 "opens Profile from the user menu".
- **`LeaveGuard.test.tsx`**:
  - lines 107 to 164 stay. Their fixture becomes `/settings?tab=general` (C3);
  - `describe('the tab the guard sits on')`, lines 176 to 208, is rewritten in A6 for the `within` prop;
  - B5 adds "on /profile, a tab switch asks nothing and leaving asks".
- **`NodeMapStyleSection.test.tsx`**:
  - lines 139 and 149 move to `Profile.test.tsx` (B4) as page tests: "leaving Profile with an unsaved own style asks first", and "switching Profile tabs keeps the draft, dots Node map, and asks nothing";
  - the rest stay, rendered through a wrapper that calls `useOwnStyleDraft`.
- **`useConfigDraft.test.ts`**:
  - line 149, "refuses a value out of range, and a text that is not a whole number", is dropped (C2, spec: `NumberInput` passes only valid values). The C5 clamp and round tests replace it;
  - C2 adds "changed lists the fields that differ from what is applied";
  - D3 adds the `customLinks` cases;
  - the rest stay.
- **`src/config.test.ts`** (D1), the `customLinks` cases:
  - missing gives `[]` and no warning;
  - `[]`;
  - `"x"` gives `[]` and "customLinks must be a list";
  - `javascript:alert(1)`, `ftp://x` and `not a url` are each dropped, with `customLinks[0].url must be an http(s) URL`;
  - `''`, `'   '` and 41 characters are each dropped, with `customLinks[0].name must be 1 to 40 characters`;
  - `null` is dropped, with `customLinks[0] must be an object`;
  - `operatorsOnly: "yes"` is dropped, with `customLinks[0].operatorsOnly must be true or false`;
  - 21 links keep 20, with "customLinks has more than 20 links: the rest are dropped";
  - `icon: 'no-such-icon'` is kept, with no warning;
  - an old `config.json` with no `customLinks` (today's template) loads with `warning === null`.
- **`configOverrides.test.ts`** (D2): `customLinks` round-trips through `saveOverrides` and `loadOverrides`. A list with an invalid item falls back to the deployed list. `configFile` writes `customLinks`.
- **`savedFilters.test.ts`** (B1): the `renameFilter` cases in B1.

---

## Part A: groundwork and the fixes that ride along (owner settings-refacto, branch `fix/settings-groundwork`)

### Task A1: load the four optional fonts

**Owner:** settings-refacto
**Files:** Modify `src/index.css`. Test: create `tests/e2e/fonts.spec.ts`.
**Interfaces:** Consumes: the `@sckyzo/cosmos-theme/fonts/{inter,plex,montserrat,open-sans}` exports. Produces: nothing new.

- [ ] Failing test: `test.describe('fonts')`, then `for (const [id, family] of [['inter','Inter Variable'],['plex','IBM Plex Sans Variable'],['montserrat','Montserrat Variable'],['open-sans','Open Sans Variable']])`, then `test(\`${id} loads ${family}\`)`.
  - `addInitScript` sets `localStorage['bbui.appearance'] = JSON.stringify({ font: id })`, and the test does `goto('/')`.
  - It expects `await page.evaluate(async (f) => { await document.fonts.ready; return [...document.fonts].some((x) => x.family.replace(/"/g, '') === f && x.status === 'loaded'); }, family)` to be `true`.
- [ ] Run `make test-e2e`. Expected: FAIL, four times. No such FontFace exists before the imports.
- [ ] Implement: after `@import '@sckyzo/cosmos-theme/fonts';`, add `@import '@sckyzo/cosmos-theme/fonts/inter';`, then `/plex`, `/montserrat` and `/open-sans`, with a one-line comment.
- [ ] Run `make test-e2e`. Expected: PASS.
- [ ] Commit: `fix(appearance): load Inter, IBM Plex Sans, Montserrat and Open Sans`

### Task A2: the preset preview fits its 40 px card

**Owner:** settings-refacto
**Files:** Modify `src/pages/settings/nodeMapStyle/NodeMapStyleEditor.tsx` (`PresetPreview`). Test: create `tests/e2e/node-map-style-editor.spec.ts`.
**Interfaces:** Produces `openOwnStyleEditor(page: Page): Promise<Locator>` in that spec. It goes to `/settings`, picks "My own style" and returns the section. B changes its URL to `/profile?tab=node-map`.

- [ ] Failing test: `for (const width of [390, 1440]) test(\`each preset preview stays inside its card at ${width} px\`)`. For each `role="radio"` in the `Preset` radiogroup, the preview box (the radio's first `span` child that holds `StateMark`s) satisfies `inner.right <= card.right + 0.5 && inner.bottom <= card.bottom + 0.5`.
- [ ] Run `make test-e2e`. Expected: FAIL at both widths.
- [ ] Implement: `PresetPreview({ preset })` draws the six Slurm states `idle`, `mix`, `alloc`, `drain`, `down`, `unknown` as `StateMark`s in a `grid grid-cols-3 gap-0.5`, with no `p-2`.
- [ ] Run `make test-e2e`. Expected: PASS.
- [ ] Commit: `fix(node-map-style): fit the preset preview in its card`

### Task A3: the editor's columns follow its container

**Owner:** settings-refacto
**Files:** Modify `NodeMapStyleEditor.tsx`. Test: `tests/e2e/node-map-style-editor.spec.ts`.

- [ ] Failing test: `test('in a 768 px column at 1440 px, the preview sits under the state list')`. With the viewport at 1440 × 900, open the own style editor. Expect the top of the `Preview` section to be at or below the bottom of the last state row.
- [ ] Run `make test-e2e`. Expected: FAIL, because `lg:` gives two columns.
- [ ] Implement: wrap the grid in `<div className="@container">`, and replace `lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]` with `@5xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]`.
- [ ] Run `make test-e2e`. Expected: PASS. Run `./devctl run pnpm vitest run src/pages/settings/nodeMapStyle`. Expected: PASS.
- [ ] Commit: `fix(node-map-style): switch the editor's columns on its own width`

### Task A4: `StateBar` over Cosmos `NodeStateBar`

**Owner:** settings-refacto
**Files:** Modify `src/pages/slurm/Partitions.tsx` and `docs/cosmos-ports.md`. Test: `src/pages/Slurm.test.tsx`.
**Interfaces:** Produces `StateBar({ states, lookOf, fill }: { states: PartitionRow['states']; lookOf: (id: string) => MarkStyle; fill?: boolean })`. It renders `<NodeStateBar states={states.map((e) => ({ id: e.key, label: e.label, ...lookOf(e.key) }))} counts={Object.fromEntries(states.map((e) => [e.key, e.count]))} className={fill ? undefined : 'max-w-72'} />`.

- [ ] Rewrite the three tests that read the old segment DOM against `NodeStateBar`'s output: line 408 ("draws each state as the node map draws it, in the bar and in the legend"), line 482 ("draws each bar segment with exactly the look of its state") and line 507 ("draws the table bar with the look of its state"). Then add the failing test `it('keeps a single Down node among 384 visible, at least 4 px')`: the Down segment's inline width (or `min-width`) resolves to `>= 4px`. Line 525, "names only the non-zero states of a bar", stays as it is: the accessible name does not change.
- [ ] Run `./devctl run pnpm vitest run src/pages/Slurm.test.tsx`. Expected: FAIL.
- [ ] Implement the signature above. The bar stays 12 px high, and its accessible name does not change. Replace the row "Slurm partition bar is hand-made" in `docs/cosmos-ports.md` with "closed in 0.15.0, `NodeStateBar`", or add that row if it is missing.
- [ ] Run it again. Expected: PASS. Then `./devctl run pnpm vitest run src/pages/settings/nodeMapStyle`. Expected: PASS.
- [ ] Commit: `refactor(slurm): draw the partition bar with NodeStateBar`

### Task A5: the node map preview gets more room

**Owner:** settings-refacto
**Files:** Modify `src/pages/settings/nodeMapStyle/NodeMapStylePreview.tsx`. Test: `NodeMapStylePreview.test.tsx`.

- [ ] Failing tests:
  - `it('frames the preview and says the nodes are a sample')`: the heading is `Preview`, and there is the text `Sample nodes, not live data`;
  - `it('draws the grid as a card')`;
  - `it('lets the partition bars take the full width')`: no bar has the `max-w-72` class, and each row shows `{total} nodes`.
  - Update line 12, "is labelled as a sample", to the new heading.
- [ ] Run `./devctl run pnpm vitest run src/pages/settings/nodeMapStyle/NodeMapStylePreview.test.tsx`. Expected: FAIL.
- [ ] Implement:
  - the section gets `rounded-xl border p-6 gap-6`;
  - an `h3` reads Preview, with a `Badge` "Sample nodes, not live data";
  - `SectionLabel`s read "Node map, {layer} layer", "Partitions" and "Hosts table badges";
  - `NodeGrid card groupLayout="stack"`;
  - the partitions sit in a framed `ul`, whose rows are `grid-cols-[6rem_minmax(0,1fr)_5rem]` with `StateBar fill`;
  - the table drops `density="compact"`.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `style(node-map-style): give the preview more room`

### Task A6: one helper for `?tab=`, and a guard that knows its tabs

**Owner:** settings-refacto
**Files:** Create `src/pages/tabParam.ts`, `src/pages/tabParam.test.tsx` and `src/pages/settings/oldTabs.ts` (`export const OLD_TABS = defineTabs(['preferences', 'configuration'])`, in its own module so that a section does not import the page; C deletes it). Modify `src/pages/Settings.tsx`, `src/pages/settings/LeaveGuard.tsx`, `ConfigurationTab.tsx` and `NodeMapStyleSection.tsx`. Test: `LeaveGuard.test.tsx`.
**Interfaces:**
```ts
export type TabSet<K extends string> = { keys: readonly K[]; of: (param: string | null) => K };
export function defineTabs<const K extends string>(keys: readonly [K, ...K[]]): TabSet<K>; // unknown or missing gives keys[0]
export function useTabParam<K extends string>(tabs: TabSet<K>): [K, (next: K) => void]; // replace: true, other params kept
// LeaveGuard
export function LeaveGuard(props: {
  dirty: boolean;
  onDiscard: () => void;
  tabs: TabSet<string>;
  /** The tabs the draft lives on; default: all of `tabs.keys`. */
  within?: readonly string[];
}): JSX.Element;
// leaves = pathname changes, or tabs.of(next ?tab=) is not in `within`
```

- [ ] Failing tests:
  - `tabParam.test.tsx`:
    - "of gives the first key for null and for an unknown value";
    - "the setter replaces the entry and keeps range=1h".
  - `LeaveGuard.test.tsx` rewrites `describe('the tab the guard sits on')`:
    - "asks on a ?tab= outside within";
    - "lets a ?tab= inside within through";
    - "with no within, a tab change never asks, a page change does".
- [ ] Run `./devctl run pnpm vitest run src/pages/tabParam.test.tsx src/pages/settings/LeaveGuard.test.tsx`. Expected: FAIL, as the module and the props do not exist yet.
- [ ] Implement the signatures:
  - `Settings.tsx` uses `OLD_TABS` and `useTabParam`;
  - `ConfigurationTab` passes `tabs={OLD_TABS} within={['configuration']}`;
  - `NodeMapStyleSection` passes `tabs={OLD_TABS} within={['preferences']}`.

  The behaviour does not change.
- [ ] Run `./devctl run pnpm vitest run src/pages`. Expected: PASS.
- [ ] Commit: `refactor(settings): share the tab parameter and let the guard know its tabs`

### Task A7: an icon on each card

**Owner:** settings-refacto
**Files:** Modify `src/pages/settings/SettingsSection.tsx`. Test: `Settings.test.tsx`.
**Interfaces:** `const SECTION_ICONS: Record<string, [ComponentType<{ className?: string }>, SectionCardIconTone]>`, passed as `icon` and `iconTone` to `SectionCard`. Today's ids:

| id | icon | tone |
|---|---|---|
| `time` | `Clock` | blue |
| `notifications` | `Bell` | amber |
| `keyboard` | `Keyboard` | violet |
| `saved-filters` | `Filter` | gray |
| `node-map-style` | `LayoutGrid` | green |
| `appearance` | `Palette` | violet |
| `cluster` | `Settings2` | brand |
| `slurm` | `SquareStack` | blue |
| `host-page` | `Server` | red |
| `operations` | `Gauge` | amber |
| `links` | `Link` | blue |
| `tile-expressions` | `Sigma` | violet |
| `data-sources` | `Database` | green |
| `config-file` | `FileJson` | gray |

- [ ] Failing test: `it('gives each card its icon, hidden from assistive technology')`. Every `h2`'s card holds one `svg[aria-hidden="true"]` before the title.
- [ ] Run `./devctl run pnpm vitest run src/pages/Settings.test.tsx`. Expected: FAIL.
- [ ] Implement the map. If the description test (line 729) breaks, fix the test's description lookup (`[id$="-desc"]`), not the card.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `style(settings): give each card its icon`

- [ ] **A done:** run `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make check`, then `make test-e2e`. Take screenshots of `/settings` and `/settings?tab=configuration` at 1440, compared with `settings-*.png` for the cards and the preview. Open the PR `fix(settings): groundwork for the Settings and Profile split`. Merge once it is green, then rebuild the demo.

---

## Part B: Profile (owner Bluebanquise UI, branch `feat/profile`, from main once A is merged)

### Task B1: `renameFilter`

**Owner:** Bluebanquise UI
**Files:** Modify `src/app/savedFilters.ts`. Test: `src/app/savedFilters.test.ts`.
**Interfaces:**
```ts
export type RenameResult = { list: SavedFilter[] } | { error: 'empty' | 'long' | 'duplicate' };
export function renameFilter(list: readonly SavedFilter[], id: string, name: string): RenameResult;
```

- [ ] Failing tests in `describe('renameFilter')`:
  - `'  Critical  '` gives `name 'Critical'`, and `id`, `page`, `search` and `createdAt` do not change;
  - `''` and `'   '` give `{ error: 'empty' }`;
  - `'x'.repeat(61)` gives `long`, and `'x'.repeat(60)` is accepted;
  - the name of another Alerts filter, in other case, gives `duplicate`;
  - the filter's own name in other case (`'critical'`) is accepted;
  - the name of a Hosts filter is accepted for an Alerts filter;
  - an unknown id gives the list unchanged.
- [ ] Run `./devctl run pnpm vitest run src/app/savedFilters.test.ts`. Expected: FAIL.
- [ ] Implement beside `addFilter`, with `sameName` and `NAME_MAX`. The filter itself is left out of the duplicate check.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(saved-filters): rename a saved filter`

### Task B2: the avatar store

**Owner:** Bluebanquise UI
**Files:** Create `src/app/avatar.ts` and `src/app/avatar.test.tsx`.
**Interfaces:**
```ts
export const AVATAR_KEY = 'bbui.avatar';
export function loadAvatar(): string | null;            // null when storage throws
export function saveAvatar(dataUrl: string | null): boolean; // null removes; false on a storage error, nothing changes
export function useAvatar(): string | null;             // useSyncExternalStore: saveAvatar and another tab's `storage` event
```

- [ ] Failing tests:
  - save, then `useAvatar` returns the data URL, and `null` removes the key;
  - "a getItem that throws reads as no photo" (`vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); })`);
  - "a setItem that throws returns false and keeps the previous photo";
  - "a storage event for bbui.avatar from another tab updates the hook".
- [ ] Run `./devctl run pnpm vitest run src/app/avatar.test.tsx`. Expected: FAIL.
- [ ] Implement the signatures, with a module-level `Set` of listeners and a `window` `storage` listener while subscribed.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(profile): keep the profile photo in this browser`

### Task B3: card header actions, Notifications and Keyboard

**Owner:** Bluebanquise UI
**Files:** Modify `SettingsSection.tsx` (the `action` prop, and the ids `account` `UserRound` brand and `browser-data` `HardDrive` gray), `NotificationsSection.tsx`, `KeyboardSection.tsx` and `src/app/shortcuts.ts` (drop `short`). Test: create `src/pages/settings/PreferenceSections.test.tsx`; `Settings.test.tsx` (drop line 757). The moved tests go to `Profile.test.tsx` in B5.
**Interfaces:** `SettingsSection({ …, action?: ReactNode })` passes `action` to `SectionCard`.

- [ ] Failing tests, in `PreferenceSections.test.tsx`:
  - "Send a test sits in the card header": the button is inside the card's header, before the first row;
  - "Keyboard has no Most used list": `queryByRole('list', { name: 'Most used' })` is null.
- [ ] Run `./devctl run pnpm vitest run src/pages/settings/PreferenceSections.test.tsx`. Expected: FAIL.
- [ ] Implement:
  - the Send a test `Button` moves to `action`;
  - `SHORT_LIST` and its `ul` go, and so does `short` in `shortcuts.ts`, which nothing else reads;
  - delete line 757's test (D, spec).
- [ ] Run `./devctl run pnpm vitest run src/pages src/app/shortcuts.test.tsx`. Expected: PASS.
- [ ] Commit: `refactor(preferences): put Send a test in its card header and drop the Most used list`

### Task B4: the own-style draft moves up to the page

**Owner:** Bluebanquise UI
**Files:** Create `src/pages/profile/useOwnStyleDraft.ts`. Modify `NodeMapStyleSection.tsx` and `PreferencesTab.tsx`. Test: `NodeMapStyleSection.test.tsx`.
**Interfaces:**
```ts
export type OwnStyleDraft = {
  choice: 'site' | 'own'; draft: NodeMapStyle; dirty: boolean; blocked: boolean;
  setDraft: (next: NodeMapStyle) => void; pick: (next: string) => void;
  save: () => boolean; discard: () => void;
  askBack: boolean; confirmBack: () => void; cancelBack: () => void;
};
export function useOwnStyleDraft(): OwnStyleDraft; // today's state and the "another tab wrote" rule, moved as is
export function NodeMapStyleSection(props: SectionIdentity & { own: OwnStyleDraft }): JSX.Element;
```

- [ ] Failing test: `it('draws its Save bar in the flow, not sticky')`. The own-style `FormFooter` has no sticky class. Rewrite the file's `render` through a wrapper that calls `useOwnStyleDraft()`. Lines 139 and 149 leave this file: B5 rewrites them as page tests.
- [ ] Run `./devctl run pnpm vitest run src/pages/settings/NodeMapStyleSection.test.tsx`. Expected: FAIL.
- [ ] Implement:
  - `LeaveGuard` leaves the section;
  - `PreferencesTab` calls `useOwnStyleDraft()`, passes `own`, and renders `<LeaveGuard dirty={own.dirty} onDiscard={own.discard} tabs={OLD_TABS} within={['preferences']} />` until C deletes the file;
  - the focus after Save and Discard (the checked radio) stays in the section;
  - `FormFooter` loses `sticky`.
- [ ] Run `./devctl run pnpm vitest run src/pages`. Expected: PASS.
- [ ] Commit: `refactor(node-map-style): lift the own style draft to the page`

### Task B5: the Profile page, its route, tabs, palette item and guard

**Owner:** Bluebanquise UI
**Files:** Create `src/pages/Profile.tsx`, `src/pages/profile/profileTabs.ts` and `src/pages/Profile.test.tsx`. Modify `src/app/routes.tsx`, `src/app/Palette.tsx`, `Palette.test.tsx` and `LeaveGuard.test.tsx`.
**Interfaces:**
```ts
export type ProfileTab = 'account' | 'appearance' | 'preferences' | 'node-map' | 'saved-filters' | 'browser-data';
export const PROFILE_TABS: TabSet<ProfileTab>;
export function Profile(): JSX.Element; // route { path: 'profile', element: <Profile />, handle: titled('Profile') }
```

- [ ] Failing tests in `Profile.test.tsx`:
  - "opens on Account, and each tab from its ?tab=";
  - "falls back to Account for ?tab=nope";
  - "switching tabs replaces the history entry and keeps the other parameters";
  - "the Preferences tab holds Time, Notifications and Keyboard, in that order";
  - the description rule (copy of line 729) over the six tabs;
  - "leaving Profile with an unsaved own style asks first";
  - "switching Profile tabs keeps the own style draft, dots Node map, and asks nothing": the `tab` named "Node map Unsaved changes";
  - every P test from the Test map, at its tab.

  In `Palette.test.tsx`: "lists Profile for every role, and opens /profile". In `LeaveGuard.test.tsx`: "on /profile, a tab switch asks nothing and leaving asks".
- [ ] Run `./devctl run pnpm vitest run src/pages/Profile.test.tsx src/app/Palette.test.tsx src/pages/settings/LeaveGuard.test.tsx`. Expected: FAIL.
- [ ] Implement:
  - `Profile` is `PageContainer` > `PageHeader` (title Profile, description "Your account and your preferences, saved in this browser. They apply at once.") > `Tabs` (`variant` underline, `icon` from the Global Constraints, `dirty={own.dirty}` on `node-map`);
  - the panels are Preferences (`TimeSection`, `NotificationsSection`, `KeyboardSection`), Node map (`NodeMapStyleSection own={own}`) and Saved filters (`SavedFiltersSection`), with Account, Appearance and Browser data as placeholders filled in by B6, B7 and B9 in this branch;
  - `useOwnStyleDraft()` and `<LeaveGuard dirty={own.dirty} onDiscard={own.discard} tabs={PROFILE_TABS} />` are page-level;
  - the palette item is `UserRound`, `value="page Profile"`, `meta="/profile"`.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(profile): add the Profile page with its tabs`

### Task B6: Account, and the photo in the user menu

**Owner:** Bluebanquise UI
**Files:** Create `src/pages/profile/AccountTab.tsx`. Modify `Profile.tsx` and `src/app/Shell.tsx` (the trigger's `avatarSrc`, and a `UserMenu.Item icon={UserRound}` "Profile" after the separator, which leaves the Settings item to C). Test: `Profile.test.tsx` and `App.test.tsx`.

- [ ] Failing tests:
  - "Account shows the uploader, the username jdoe read only, and the role as Viewer, Operator, Admin";
  - "the role control is the role menu's: switching it here changes the badge";
  - "a cropped photo is stored under bbui.avatar and shows in the user menu" (call `onCropped` through the uploader's file input with a stubbed canvas, or mock `AvatarUploader` to expose `onCropped`);
  - "Remove deletes bbui.avatar";
  - "a storage error on save shows a toast and keeps the old photo";
  - "the role switch with an unsaved own style asks first";
  - App: "opens Profile from the user menu", and "the Shell renders when localStorage.getItem throws".
- [ ] Run `./devctl run pnpm vitest run src/pages/Profile.test.tsx src/app/App.test.tsx`. Expected: FAIL.
- [ ] Implement:
  - `AvatarUploader src={avatar} name={USER} cropTo={128} maxSizeMB={2} onCropped={(url) => { if (!saveAvatar(url)) toast.error('The photo could not be saved in this browser'); }} onRemove={() => void saveAvatar(null)}`;
  - Username in `FormRow` with a `font-mono` text;
  - `SegmentedControl` Viewer, Operator, Admin on `useRole`, with the description "Set by an admin. Demo only: switch it here to see what each role sees.";
  - `UserMenu.Trigger avatarSrc={avatar ?? undefined}`.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(profile): the Account tab, with a photo in the user menu`

### Task B7: Appearance

**Owner:** Bluebanquise UI
**Files:** Create `src/pages/profile/AppearanceTab.tsx`. Modify `Profile.tsx`. Test: `Profile.test.tsx`.

- [ ] Failing tests:
  - "Appearance holds AppearanceSettings with System first and its switch, four theme columns";
  - "turning System on keeps the stored systemThemes, else DEFAULT_APPEARANCE.systemThemes";
  - "a change applies at once to bbui.appearance";
  - "Open Customize opens the Customize drawer" (line 243, moved).
- [ ] Run `./devctl run pnpm vitest run src/pages/Profile.test.tsx`. Expected: FAIL.
- [ ] Implement:
  - `AppearanceSettings themes={THEMES} systemSwitch systemThemes={appearance.systemThemes ?? DEFAULT_APPEARANCE.systemThemes} themeColumns={4}`, plus theme, accent, font, density, textSize and motion, each `onXChange` doing `setAppearance({ ...appearance, x })`;
  - then a "More" `FormRow`, "Corners and the layout are in Customize", holding a Button "Open Customize" with `useCustomizer().openCustomizer`.

  `AppearanceSection.tsx` stays for the old tab: C deletes it.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(profile): set the appearance in Profile`

### Task B8: Rename in place

**Owner:** Bluebanquise UI
**Files:** Modify `src/pages/settings/SavedFiltersSection.tsx`. Test: `Profile.test.tsx`.

- [ ] Failing tests:
  - "Rename turns the name into a field; Enter saves it, trimmed";
  - "blur saves";
  - "Escape cancels and gives the focus back to Rename";
  - "a duplicate keeps the field open with 'This name is already used'";
  - "a blank name keeps the field open with 'Enter a name'";
  - "Escape after a refused name gives back the old name";
  - "renaming to its own name in another case is accepted".
- [ ] Run `./devctl run pnpm vitest run src/pages/Profile.test.tsx`. Expected: FAIL.
- [ ] Implement:
  - one row is edited at a time (`editing: string | null`);
  - the `Input` has `maxLength={NAME_MAX}`, is named `Name of {old name}` and takes `autoFocus`;
  - its errors map `{ empty: 'Enter a name', long: \`Use at most ${NAME_MAX} characters\`, duplicate: 'This name is already used' }`;
  - it saves through `setPreference('savedFilters', (cur) => …renameFilter…)`.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(profile): rename a saved filter in place`

### Task B9: Browser data

**Owner:** Bluebanquise UI
**Files:** Create `src/pages/profile/BrowserDataTab.tsx`. Modify `Profile.tsx`. Test: `Profile.test.tsx`.
**Interfaces:** `BrowserDataTab({ onReset }: { onReset: () => void })`. `Profile` passes `own.discard`, so that a reset also closes an open own-style draft.

- [ ] Failing tests:
  - "Reset my preferences asks first, then restores times, notifications, keyboard, charts, recentActions and nodeMapStyle, and the appearance, and keeps the saved filters and bbui.avatar";
  - "Reset with an unsaved own style drops the draft and its dot";
  - "Clear browser data asks first, then removes bbui.notified and bbui.slurm.partitionsLayout, and keeps bbui.config and bbui.sources";
  - "Cancel changes nothing".
- [ ] Run `./devctl run pnpm vitest run src/pages/Profile.test.tsx`. Expected: FAIL.
- [ ] Implement:
  - one `SettingsSection id="browser-data"` with two `FormRow`s, each with a Button and a `Modal.Alert intent="danger"`;
  - Reset calls `setPreference` per key from `DEFAULT_PREFERENCES`, `setAppearance(DEFAULT_APPEARANCE)` and `onReset()`, then toasts "Preferences back to their defaults";
  - Clear does a `localStorage.removeItem` of the two keys in a `try`, then toasts "Browser data cleared".
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(profile): reset the preferences and clear the browser data`

### Task B10: end to end, phone, README, PR

**Owner:** Bluebanquise UI
**Files:** Create `tests/e2e/profile.spec.ts`. Modify `tests/e2e/phone.spec.ts` (add the `profile-*` visits), `tests/e2e/node-map-style-editor.spec.ts` (URL) and `README.md` (a Profile bullet beside Settings in the pages list, and each "Settings, Preferences, X" becoming "Profile, X").

- [ ] Copy the P end-to-end tests, and add:
  - "Open Customize opens the drawer";
  - "a photo uploaded in Account shows in the user menu after a reload" (`setInputFiles` with a small PNG fixture);
  - "Rename a saved filter, and the palette finds it by its new name".
- [ ] Run `make test-e2e`. Expected: FAIL before the README and phone changes only where the new visits are missing, then PASS.
- [ ] Run `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make check`. Expected: PASS. Take screenshots of the six tabs at 1440 and compare them with `profile-account.png`, `profile-appearance.png` and `profile-appearance-system.png`.
- [ ] Commit: `test(profile): cover Profile end to end and at 390 px`, then `docs(readme): say where the preferences live now`.
- [ ] Open the PR `feat(profile): a Profile page for each person's account and preferences`. Merge once it is green, rebuild the demo, then tell settings-refacto that C can merge main. The PR body says that until C merges, the preferences show in two places: Profile and the old Settings tab.

---

## Part C: Settings (owner settings-refacto, branch `feat/settings-admin`, from main once A is merged)

### Task C1: tabs, fields and redirects, as pure functions

**Owner:** settings-refacto
**Files:** Create `src/pages/settings/settingsTabs.ts` and `settingsTabs.test.ts`.
**Interfaces:**
```ts
export type SettingsTab = 'general' | 'pages' | 'node-map' | 'operations' | 'data';
export const SETTINGS_TABS: TabSet<SettingsTab>;
export const SETTINGS_TAB_LABELS: Record<SettingsTab, string>; // General, Pages, Node map, Operations, Data & deployment
export function tabOfField(field: string): SettingsTab;
export function firstErrorTab(errors: Readonly<Record<string, string>>): SettingsTab | null; // in tab order
export function settingsRedirect(search: string, hash: string): string | null; // the URL to replace with
```

- [ ] Failing tests:
  - `tabOfField`:
    - `clusterName`, `links.grafana`, `customLinks` and `customLinks.0.url` give general;
    - `slurm.partitionsCardsMax` and `hosts.verdictColor` give pages;
    - `nodeMapStyle.preset` gives node-map;
    - `operations.ageRedMin` gives operations;
    - `kpis.cpuAllocated` and `sources.prometheus` give data.
  - `firstErrorTab({ 'kpis.x': 'e', 'links.grafana': 'e' })` gives general, and `{}` gives null.
  - `settingsRedirect`:
    - `('?tab=preferences&range=1h', '')` gives `/profile?tab=preferences&range=1h`;
    - `('?tab=configuration', '#operations')` gives `/settings?tab=operations`;
    - `('?tab=configuration', '')` gives `/settings?tab=general`;
    - `('', '#links')` gives `/settings?tab=general`;
    - `('', '#node-map-style')` gives `/settings?tab=node-map`;
    - `('', '#time')` gives null;
    - `('?tab=pages', '#links')` gives null.
- [ ] Run `./devctl run pnpm vitest run src/pages/settings/settingsTabs.test.ts`. Expected: FAIL.
- [ ] Implement. A known `?tab=` wins over the hash. An anchor picks the tab only when the tab is missing or old. The hash is dropped by a redirect.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(settings): map each field and each old link to a tab`

### Task C2: the draft says what changed, and drops the range check

**Owner:** settings-refacto
**Files:** Modify `useConfigDraft.ts`. Test: `useConfigDraft.test.ts`.
**Interfaces:** `useConfigDraft()` also returns `changed: string[]`. For the `operations.*` fields, `check` keeps only the amber-below-red rule.

- [ ] Failing test: "changed lists the fields that differ from what is applied". Delete the test at line 149 (D, spec).
- [ ] Run `./devctl run pnpm vitest run src/pages/settings/useConfigDraft.test.ts`. Expected: FAIL.
- [ ] Implement:
  - return `changed`;
  - remove the `OPERATIONS_PREFIX` branch of `check`;
  - `normalize` keeps `String(Number(text))` for Operations.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `refactor(settings): return the changed fields and leave the ranges to the inputs`

### Task C3: the Settings page: admin gate, redirects, five tabs

**Owner:** settings-refacto
**Files:** Rewrite `src/pages/Settings.tsx`. Move `ConfigurationTab.tsx` to `src/pages/settings/SettingsForm.tsx` (`git mv`). Create `src/pages/settings/fields.tsx` and `src/pages/settings/tabs/{GeneralTab,PagesTab,NodeMapTab,DataTab}.tsx`. Test: `Settings.test.tsx` and `LeaveGuard.test.tsx` (fixture `?tab=general`).
**Interfaces:**
```ts
export type SettingsFields = {
  draft: Record<string, string>; errors: Record<string, string>;
  edit: (field: string, value: string) => void;   // remembers the field for the focus
  pick: (field: string, value: string) => void;   // a choice control: forgets it
  text: (field: string, width?: string, expression?: boolean) => ReactNode;
};
export function Settings(): JSX.Element;
// order: settingsRedirect, then role !== 'admin' gives <Navigate to="/profile" replace />.
// useConfigDraft() and LeaveGuard sit above the gate.
export function SettingsForm(props: { configDraft: ReturnType<typeof useConfigDraft> }): JSX.Element;
```
The cards, by tab:
- General: `cluster`, then `links`, titled Services, described "The tools the UI links to, alerts and queries included".
- Pages: `slurm`, `host-page`.
- Node map: `node-map-style`. The own-style note reads "(Profile, Node map)".
- Operations: filled in by C5.
- Data: `tile-expressions`, `data-sources`, `config-file` (Download only), `reset`.

The header has the title Settings and the description "The site configuration, for everyone who uses this UI". The demo `AlertBanner` sits once, between `Tabs.List` and the panels. Each `Tabs.Trigger` gets `dirty={changed.some((f) => tabOfField(f) === key)}`.

- [ ] Failing tests:
  - "opens on General, and each tab from its ?tab=";
  - "falls back to General for ?tab=nope";
  - "each tab holds its cards, in order";
  - "shows the demo banner on every tab";
  - "a viewer or an operator who opens /settings lands on /profile";
  - "/settings?tab=preferences lands on /profile?tab=preferences, for every role";
  - "/settings?tab=configuration#operations opens Operations";
  - "a switch away from admin lands on /profile, at once when clean";
  - "with a dirty draft, a switch away from admin asks; Keep editing stays, Discard lands on /profile";
  - "switching tabs while dirty asks nothing, keeps the draft and dots the tab";
  - the S tests, moved to their tabs.

  The test router adds a `/profile` stub route.
- [ ] Run `./devctl run pnpm vitest run src/pages/Settings.test.tsx src/pages/settings`. Expected: FAIL.
- [ ] Implement the interfaces. `LeaveGuard` gets `tabs={SETTINGS_TABS}`. The Save and Discard footer stays as it is until C4.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(settings): Settings for the admin, in five tabs`

### Task C4: Save and Discard in the header

**Owner:** settings-refacto
**Files:** Create `src/pages/settings/SaveControls.tsx`. Modify `SettingsForm.tsx`, `Settings.tsx` and `docs/cosmos-ports.md`. Test: `Settings.test.tsx` and `tests/e2e/settings.spec.ts`.
**Interfaces:**
```ts
export function SaveControls(props: {
  dirty: boolean; state: SaveState; reason: string | null;
  onSave: () => void; onDiscard: () => void;
}): JSX.Element; // [reason | UnsavedIndicator] [Discard while dirty] [StatefulSaveButton]
```
Pinned:
- The state is `saved` after a successful save, until the next edit; `error` after a Save with an invalid draft, until the next edit; `dirty` while dirty; `idle` otherwise. `labels={{ retry: 'Save Changes' }}`, so the error state does not read "Try again".
- `StatefulSaveButton` takes no `aria-describedby`. A `useLayoutEffect` on its `ref` sets `aria-describedby="save-reason"` while `reason !== null`, and removes it otherwise. Add a row to `docs/cosmos-ports.md`.
- Save with an invalid draft: `setTab(firstErrorTab(errors))`. Once the panel renders, the focus goes to its first `[aria-invalid="true"]`, else to its first `h2`. The reason becomes "Fix the fields in red on {label} to save", or `SAME_LOOK_REASON` when the errors are style fields only.
- `StatefulSaveButton` is `type="button"`, so Enter needs a handler. `onKeyDown` on the `<form>`: Enter on an `HTMLInputElement`, not while composing, calls `preventDefault` and then the same Save. A `Textarea` keeps its newline.
- `FormFooter` and its `sticky` go.

- [ ] Failing tests:
  - "Unsaved changes and Discard show in the header only while the draft differs";
  - "Enter with a field in error saves nothing and focuses the first field in red";
  - "an invalid link shows its error, and Save leaves it unapplied";
  - "Save is described by the reason, which names the tab once Save opened it";
  - "Save from the Data tab with a bad Grafana URL opens General and focuses that field";
  - "Save reads Saved after a save, and Save Changes after the next edit";
  - e2e: "with a dirty draft, the last row of the preview table is not covered".
- [ ] Run `./devctl run pnpm vitest run src/pages/Settings.test.tsx`. Expected: FAIL.
- [ ] Implement.
- [ ] Run it again. Expected: PASS. Then run `make test-e2e`.
- [ ] Commit: `feat(settings): save and discard from the page header`

### Task C5: Operations, two cards of NumberInputs

**Owner:** settings-refacto
**Files:** Create `src/pages/settings/tabs/OperationsTab.tsx`. Delete `OperationsSection.tsx`. Modify `SettingsSection.tsx` (`grouping` `Workflow` amber, `ages` `Hourglass` amber) and `SettingsForm.tsx`. Test: `Settings.test.tsx`.
**Interfaces:** `OperationsTab({ fields }: { fields: SettingsFields })`. The cards:
- Grouping: `stormWindowMin` "Group the same cause within" `min`, and `stormRackPercent` "Name a group by its rack past" `%`.
- Age colours: `ageAmberMin` "Age turns amber at" `min`, with the rule "below the red age"; `ageRedMin` "Age turns red at" `min`; and `noUpdateMin` "No update after" `min`.

The description reads `From ${min} to ${max} minutes`, or `percent of the rack`, followed by `, ${rule}` when the field has a rule. `NumberInput id={\`config-${field}\`} value={Number(draft[field])} min max unit controlWidth="w-44" error={errors[field] !== undefined} onChange={(v) => fields.edit(field, String(Math.round(v)))}`. An error shows in the row's description.

Enter in a NumberInput: the form's Enter handler first calls `flushSync(() => input.blur())`, which clamps and commits, then queues the Save in a `useState` flag. A `useEffect` runs it on the next render, so that it reads the committed draft.

- [ ] Failing tests:
  - "Grouping then Age colours: five NumberInputs with their unit, range in words and defaults";
  - "a value over the range is clamped on blur and saved: 999 in Group the same cause within saves 60";
  - "Enter on 0 in Group the same cause within saves 1, and the field shows 1";
  - "7.5 saves 8";
  - "Enter in a NumberInput saves";
  - "Save with the amber age at or above the red one opens Operations and applies nothing";
  - S: 959, 970 and 988.
- [ ] Run `./devctl run pnpm vitest run src/pages/Settings.test.tsx`. Expected: FAIL.
- [ ] Implement.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(settings): the Operations thresholds as bounded numbers in two cards`

### Task C6: the Reset card

**Owner:** settings-refacto
**Files:** Modify `tabs/DataTab.tsx` and `SettingsSection.tsx` (`reset` `RotateCcw` red). Test: `Settings.test.tsx`.

- [ ] Failing test: "Back to the deployed config is its own red card, last on Data". Its heading is `Reset`, its card icon tone is red, and it comes after `config.json`. Tests 690 and 764 stay.
- [ ] Run `./devctl run pnpm vitest run src/pages/Settings.test.tsx`. Expected: FAIL.
- [ ] Implement: the "Back to the deployed config" `FormRow` and its `Modal.Alert` move out of `config-file` into `SettingsSection id="reset" title="Reset"`.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(settings): put Back to the deployed config in a Reset card`

### Task C7: the sidebar footer, the user menu, the palette

**Owner:** settings-refacto
**Files:** Modify `src/app/Shell.tsx`, `src/app/Palette.tsx` and `README.md` (roles table line 220, "the Configuration tab of Settings" becoming "Settings"). Test: `App.test.tsx` and `Palette.test.tsx`.

- [ ] Failing tests:
  - App: "shows Settings at the bottom of the sidebar for an admin only, and no Settings item in the user menu";
  - App line 37: the Admin hint reads "Operator, plus Settings";
  - Palette: "lists Settings for an admin only".
- [ ] Run `./devctl run pnpm vitest run src/app/App.test.tsx src/app/Palette.test.tsx`. Expected: FAIL.
- [ ] Implement:
  - `Sidebar footer={role === 'admin' ? <Sidebar.Item icon={Settings} label="Settings" href="/settings" active={isActive('/settings', pathname)} /> : undefined}`;
  - remove the Settings `UserMenu.Item`;
  - change `ROLES` hint for admin;
  - `showSettings = role === 'admin' && 'settings'.includes(text)`.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(settings): reach Settings from the sidebar, for the admin only`

### Task C8: merge main (with B), remove the old tab, end to end, PR

**Owner:** settings-refacto
**Files:** Delete `PreferencesTab.tsx`, `AppearanceSection.tsx`, `SettingsLayout.tsx`, `sections.ts` and `oldTabs.ts`. Modify `tests/e2e/helpers.ts`, `tests/e2e/settings.spec.ts`, `tests/e2e/phone.spec.ts`, `README.md` (the Settings bullet, lines 19, 77 and 145) and `docs/cosmos-ports.md` (the `StickyScrollNav` row).
**Interfaces:** `export async function openSettings(page: Page, tab: 'general' | 'pages' | 'node-map' | 'operations' | 'data'): Promise<void>`. It goes to `/`, opens the role menu (button `jdoe`, then the menuitem `/^Admin:/`), clicks `a[href="/settings"]`, waits for the heading Settings, clicks the `tab` by its label and expects `aria-selected="true"`.

- [ ] Wait until B is merged. Run `git fetch -q && git merge origin/main` (a merge commit, never a rebase). On the modify/delete conflict, `PreferencesTab.tsx` stays deleted (`git rm`).
- [ ] Delete the P tests from `Settings.test.tsx` and `settings.spec.ts`.
- [ ] Add the e2e test "each tab opens from its URL, and an old link lands on its tab". Every S test opens the page through `openSettings`. Line 446 becomes "two identical states: Save says why and leaves the style unsaved".
- [ ] Replace the phone `settings-*` visits as in the Test map.
- [ ] Run `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make check`, then `make test-e2e`. Expected: PASS.
- [ ] Take screenshots of the five tabs at 1440, compared with `settings-general.png`, `settings-pages.png` and `settings-operations-dirty.png`.
- [ ] Commit: `test(settings): open Settings as an admin through the sidebar`, then `docs(readme): describe Settings as the admin's page`.
- [ ] Open the PR `feat(settings): Settings for the admin, in five tabs with one Save`. Merge once it is green, then rebuild the demo.

---

## Part D: custom links (owner settings-refacto, branch `feat/custom-links`, from main once C is merged)

### Task D1: `customLinks` in the config

**Owner:** settings-refacto
**Files:** Modify `src/config.ts`. Test: `src/config.test.ts`.
**Interfaces:**
```ts
export type CustomLink = { name: string; url: string; icon?: string; operatorsOnly?: boolean };
export const CUSTOM_LINKS_MAX = 20;
export const CUSTOM_LINK_NAME_MAX = 40;
export function isCustomLinkName(name: string): boolean; // 1 to 40 once trimmed
// Config gains `customLinks: CustomLink[]` after `links`; DEFAULT_CONFIG.customLinks = []
```

- [ ] Failing tests: the `config.test.ts` cases in the Test map, with their exact warnings.
- [ ] Run `./devctl run pnpm vitest run src/config.test.ts`. Expected: FAIL.
- [ ] Implement a block after `links` in `validateConfig`, writing its warnings to `problems`:
  - the name is stored trimmed;
  - an `icon` that is a non-empty string is kept as it is, since the fallback to `link` is drawn in E;
  - any other `icon` is left out;
  - `operatorsOnly` is kept when it is a boolean;
  - 21 or more links keep the first 20.

  Nothing else is reordered.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(config): read custom links from config.json`

### Task D2: the overrides and the downloaded file

**Owner:** settings-refacto
**Files:** Modify `src/app/configOverrides.ts`. Test: `configOverrides.test.ts`.
**Interfaces:** `ConfigOverrides.customLinks?: CustomLink[]`.
- `loadOverrides` keeps the key when it is an array.
- `applyOverrides` passes it to `validateConfig` and keeps the validated list. When the override had any item dropped, it keeps `config.customLinks` instead.
- `configFile` writes `customLinks` after `links`.

- [ ] Failing tests: the D2 cases in the Test map, and "an override with javascript:alert(1) never replaces the deployed list".
- [ ] Run `./devctl run pnpm vitest run src/app/configOverrides.test.ts`. Expected: FAIL.
- [ ] Implement.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(config): carry custom links in the overrides and config.json`

### Task D3: the draft field and the Repeater card

**Owner:** settings-refacto
**Files:** Modify `useConfigDraft.ts`, `tabs/GeneralTab.tsx` and `SettingsSection.tsx` (`custom-links` `ListPlus` blue). Test: `useConfigDraft.test.ts` and `Settings.test.tsx`.
**Interfaces:**
- `export const CUSTOM_LINKS = 'customLinks';`
- The draft text is `JSON.stringify` of the list, each item normalised to `{ name, url, icon: icon ?? 'link', operatorsOnly: operatorsOnly ?? false }`.
- The errors are `customLinks.${i}.name`, which reads "Enter a name" when blank and "Use at most 40 characters" past 40, and `customLinks.${i}.url`, which reads "Enter an http or https URL".
- `save` writes `overrides.customLinks`. Its branch comes before the final `else`, which today treats every unknown field as a link.

The card is a `Repeater` with:
- `value` parsed from the draft;
- `create={() => ({ name: '', url: 'https://', icon: 'link' })}`;
- `rowLabel={(l, i) => l.name.trim() || \`Link ${i + 1}\`}`;
- `max={CUSTOM_LINKS_MAX}`;
- the labels "Add a link", and for the empty state "No custom link. The sidebar shows the services only.".

Each row holds Name and URL as `Input`s, with ids `config-customLinks-${i}-name` and `-url`, their errors from `errors`, and a `Toggle` "Operators only". The card description is "More links for the Tools of the sidebar: a wiki, a ticketing tool. http and https only."

- [ ] Failing tests:
  - draft: "a new row makes the draft dirty and invalid until it has a name and a URL";
  - "adding then removing a row leaves the draft clean";
  - "save writes overrides.customLinks, names trimmed";
  - Settings: "the Custom links card adds up to 20 rows, then Add a link is disabled";
  - "a row's errors show under its fields, and Save opens General";
  - "the empty state says the sidebar shows the services only".
- [ ] Run `./devctl run pnpm vitest run src/pages/settings/useConfigDraft.test.ts src/pages/Settings.test.tsx`. Expected: FAIL.
- [ ] Implement.
- [ ] Run it again. Expected: PASS.
- [ ] Commit: `feat(settings): edit the custom links in General`

### Task D4: the sidebar, the README, end to end, PR

**Owner:** settings-refacto
**Files:** Modify `src/app/Shell.tsx`, `README.md` (the configuration section: mount a `config.json` to set `customLinks`, with an example) and `tests/e2e/settings.spec.ts`. Test: `App.test.tsx`.

- [ ] Failing tests:
  - App: "lists the custom links under Tools, after the five services, in their order";
  - "a click shows Would open {url} and does not navigate";
  - "an operatorsOnly link is hidden from a viewer";
  - e2e: "an admin adds a link in General, saves, and the sidebar shows it".
- [ ] Run `./devctl run pnpm vitest run src/app/App.test.tsx`. Expected: FAIL.
- [ ] Implement: after the `TOOLS` items, `config.customLinks.filter((l) => canAct || !l.operatorsOnly).map((l, i) => <Sidebar.Item key={\`custom-${i}\`} icon={Link} label={l.name} onClick={() => toast(l.name, { description: \`Would open ${l.url}\` })} />)`. `docker/config.json.template` does not change.
- [ ] Run it again. Expected: PASS. Then run `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make check` and `make test-e2e`. Take a screenshot of General at 1440, compared with `settings-custom-links.png`.
- [ ] Commit: `feat(shell): show the custom links under Tools`, then `docs(readme): set custom links in config.json`.
- [ ] Open the PR `feat(settings): custom links in the sidebar`. Merge once it is green, then rebuild the demo.

---

## Part E: link icons (owner settings-refacto, branch `feat/link-icons`). BLOCKED

E is blocked until two things are true: a Cosmos release ships `IconPicker`, with the API from the spec (`value`, `onChange(name)`, `icons: Record<string, ComponentType>`, `loadMore?: () => Promise<Record<string, ComponentType>>`, `labels`, `className`, `disabled`), and I have approved the bump. If the released API differs, update E1 to E3 to it before starting.

### Task E1: bump Cosmos (BLOCKED)

**Owner:** settings-refacto
**Files:** Modify `package.json` and `pnpm-lock.yaml`, all three `@sckyzo/cosmos-*` packages to the release, and `CLAUDE.md`'s version line.

- [ ] With my go-ahead only, run `./devctl run pnpm up @sckyzo/cosmos-react@<v> @sckyzo/cosmos-theme@<v> @sckyzo/cosmos-charts@<v>`. Do not weaken `strictDepBuilds`, `minimumReleaseAge` or `blockExoticSubdeps`.
- [ ] Run `flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make check`. Expected: PASS, with no other change.
- [ ] Commit: `chore(deps): bump Cosmos to <v> for IconPicker`

### Task E2: the icon list and the lazy full set (BLOCKED)

**Owner:** settings-refacto
**Files:** Create `src/app/linkIcons.ts`, `src/app/linkIcons.test.tsx` and `tests/build/icon-chunk.sh`. Modify the `Makefile` (`test-build` runs both scripts).
**Interfaces:**
```ts
export const DEFAULT_LINK_ICON = 'link';
export const LINK_ICONS: Record<string, LucideIcon>; // the 30 icons of the spec, keyed by lucide's kebab-case names
export function loadAllIcons(): Promise<Record<string, ComponentType>>; // dynamic import(), its own chunk
export function useLinkIcon(name: string | undefined): ComponentType;
// short list at once; else Link until the full set arrives, then that icon; unknown gives Link
```

- [ ] Failing tests:
  - "LINK_ICONS has the 30 names, link first";
  - "useLinkIcon gives the short-list icon at once";
  - "a full-set name shows Link, then its icon once loaded";
  - "an unknown name stays Link".

  `icon-chunk.sh` fails when the entry chunk (the module `script` of `dist/index.html`) contains `a-arrow-down`.
- [ ] Run `./devctl run pnpm vitest run src/app/linkIcons.test.tsx`. Expected: FAIL.
- [ ] Implement. Choose `dynamicIconImports` or the `icons` export only after checking the lucide-react 1.90 docs. Every chunk also stays under the 500 kB of `chunk-size.sh`. Check each kebab name against lucide: `BarChart3` is an alias there.
- [ ] Run it again. Expected: PASS. Then run `flock … make check`, which includes `test-build`.
- [ ] Commit: `feat(shell): a short list of link icons, and the full set on demand`

### Task E3: the picker in the rows, the icon in the sidebar (BLOCKED)

**Owner:** settings-refacto
**Files:** Modify `tabs/GeneralTab.tsx` and `src/app/Shell.tsx`. Test: `Settings.test.tsx`, `App.test.tsx` and `tests/e2e/settings.spec.ts`.

- [ ] Failing tests:
  - "each row has an icon button named Icon, {row}, and a pick changes the draft";
  - "the sidebar draws each link with its icon, and Link for an unknown name";
  - e2e: "All icons loads the full set and a picked full-set icon shows in the sidebar after Save".
- [ ] Run `./devctl run pnpm vitest run src/pages/Settings.test.tsx src/app/App.test.tsx`. Expected: FAIL.
- [ ] Implement:
  - `IconPicker value={row.icon ?? DEFAULT_LINK_ICON} icons={LINK_ICONS} loadMore={loadAllIcons} onChange={(icon) => update((c) => ({ ...c, icon }))}`, named `Icon, ${label}` through its labels;
  - the sidebar item `icon={useLinkIcon(l.icon)}`, through a small `CustomLinkItem` component, since a hook cannot sit in a `map`.
- [ ] Run it again. Expected: PASS. Then run `flock … make check` and `make test-e2e`, and take a screenshot of General at 1440.
- [ ] Commit: `feat(settings): pick an icon for each custom link`. Open the PR `feat(settings): icons for the custom links`.
