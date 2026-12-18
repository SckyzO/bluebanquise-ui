# Settings and Profile: two pages, tabs, Cosmos 0.15

Date: 2026-12-18. Status: approved.

Mockup (local, git-ignored): `../bluebanquise-ui-batch/.superpowers/mockups/settings-profile/`. It holds the screenshots, the throwaway spike as a patch on `cc4a6ec` (`spike.patch`, with `Profile.tsx` and `avatar.ts`), and the Slurm bar before and after. The spike runs on Cosmos 0.15.0 with the real components. It fixes the structure, the content and the look. It has no tests and none of its code is meant to be kept as it is.

## Why

Settings is one page with two tabs today: Preferences, for everyone, and Configuration, for an admin. Each tab is one long column with a section list beside it. Four things are wrong with it:

- What a person sets for themselves and what an admin sets for the whole site share one page. A viewer opens Settings and finds a tab they cannot use.
- Configuration is a single scroll of eleven cards. Finding the Operations thresholds means scrolling past the services, the node map style and the tile expressions.
- The Save bar is sticky at the bottom and covers the end of what is above it, the preview table of the node map style first.
- Some controls are hand-made where Cosmos now has the component: the System theme, the number fields, the dirty state of a tab, the photo crop, the partition bar, a list of rows.

Rackscope splits the two: a Profile page for the person and a Settings page for the admin. I want the same split, built on Cosmos, with both pages drawn the same way.

## Goals

1. **Profile**, a new page for everyone, at `/profile`: the account and every personal preference, applied as soon as it changes.
2. **Settings**, for the admin only, at `/settings`: the site configuration in five tabs, with one draft and one Save for the whole page.
3. Both pages share one frame: the default `PageContainer` width (960 px), a `PageHeader`, underline `Tabs` with an icon on each tab, and the open tab in the URL (`?tab=`).
4. Settings moves from the user menu to the bottom of the sidebar. The user menu gets Profile instead.
5. Custom links: an admin adds links (a wiki, a ticketing tool) that the sidebar shows under Tools. Each link has a name, a URL, an icon and an "operators only" flag.
6. The hand-made controls give way to the Cosmos 0.15.0 components, plus one new one, `IconPicker`.

## Non-goals

- Accounts, server-side preferences, preferences shared between browsers. Everything stays in this browser, as today.
- A real role. The Role control in Profile is a demo switch, as the role menu is today.
- A new setting other than custom links. The Host page card already exists (`hosts.verdictColor`, #91): it moves, it does not change.
- An environment variable for custom links. A deployment sets them in a mounted `config.json`, or an admin sets them in Settings.
- Corners and the shell layout in Profile. They stay in the Customize drawer, which Profile opens.

## Anti-goals

- Losing what a browser already stored. No storage key is renamed and no stored shape changes. New things go under new keys.
- Breaking an old `config.json`. A file without `customLinks` loads as it does today, with no warning.
- A link that runs script. A custom link is `http:` or `https:` only, checked with `new URL()`, when the config is read.
- A Save button that hides what it saves. No sticky bar over the content.
- A dead link to the old tabs. `/settings?tab=preferences` and `/settings?tab=configuration` keep working, through redirects.

## Constraints

- Cosmos 0.15.0 (main `cc4a6ec`). `IconPicker` needs a new Cosmos release: its merge and its release wait for my go-ahead, and the BB UI part that uses it waits for that release (see Order).
- The rules in `CLAUDE.md` hold. No dead code. A bug fix comes with a test that fails before it. End-to-end tests wait on conditions, never on sleeps.
- Every `localStorage` key and shape stays: `bbui.preferences`, `bbui.appearance`, `bbui.config`, `bbui.sources`, `bbui.notified`, `bbui.slurm.partitionsLayout`. One new key, `bbui.avatar`.
- The node map style rule stays. Two states with the same look block Save, with `SAME_LOOK_REASON` written next to the Save button.
- `LeaveGuard` stays. It asks before leaving Settings with unsaved changes, and before a role switch with unsaved changes. Switching tabs does not ask, in Settings or in Profile: a closed `Tabs.Panel` is not rendered, so every draft lives at the page level and survives a tab switch.
- Screenshots of the built pages are compared with the mockup, at the same width, before merge.

## Approaches

For the page split:

- **A. Two pages, both with tabs (chosen).** Profile and Settings each get a 960 px frame and underline tabs with icons. Each page gets shorter, the tab is in the URL, and both pages look alike.
- B. Two pages, Profile as one column with no menu. It is simpler, but Profile has six groups and the column was long. I tried it in the spike first and dropped it so the two pages look the same.
- C. One page, three tabs (Profile, Preferences, Configuration). This keeps today's route, but it does not fix the main problem: a viewer still lands on a page that is half for someone else.

For Save in Settings:

- **One draft for the whole page (chosen).** You switch tabs freely, a tab with changes shows a dot, and one Save in the header saves everything. The draft hook already works this way. Only the frame changes.
- One draft per tab, saved per tab. It is clearer for each tab, but it means four Save buttons and the question of what happens to the other tabs on Save.

For custom links in `config.json`:

- **A new top-level key, `customLinks` (chosen, my call).** `Config['links']` stays a record of five URL strings. The code walks its keys in several places (`validateConfig`, `appliedValues` and `applyOverrides` in `useConfigDraft`, `links.ts`), and a list among those strings would break each of them.
- `links.custom`, as first written in the brainstorming. It reads better, but it changes the type every one of those loops relies on.

## Profile

Route `/profile`, for every role. The user menu has a Profile item, and so does the palette. Tabs, in this order, with `?tab=`. A missing or unknown value opens Account.

| Tab | `?tab=` | Icon | Content |
|---|---|---|---|
| Account | `account` | `UserRound` | Photo, Username, Role (demo) |
| Appearance | `appearance` | `Palette` | Cosmos `AppearanceSettings`, then "Open Customize" |
| Preferences | `preferences` | `SlidersHorizontal` | Time, Notifications, Keyboard |
| Node map | `node-map` | `LayoutGrid` | My own style (today's section) |
| Saved filters | `saved-filters` | `Bookmark` | The list, Rename, Delete |
| Browser data | `browser-data` | `HardDrive` | Reset my preferences, Clear browser data |

Every control applies as soon as it changes and is stored as today. No Save, except in "My own style", which keeps its own Save. Its draft moves up to the Profile page, so it survives a tab switch. The Node map tab shows `Tabs.Trigger dirty` while that draft has changes, and its `LeaveGuard` asks only when the person leaves Profile, or switches role, with the draft unsaved. `LeaveGuard` today reads `?tab=` as `preferences` or `configuration`. It learns the Profile and Settings tabs instead, and its tests follow.

- **Account.** One `SectionCard`:
  - The photo is a Cosmos `AvatarUploader` with `cropTo={128}`. `onCropped` stores the PNG data URL under `bbui.avatar`, and Remove deletes the key.
  - The user menu trigger shows the photo (`UserMenu.Trigger avatarSrc`). An image over 2 MB, or one the browser can't read, gets the uploader's own error.
  - `useAvatar` reads the key through `useSyncExternalStore`, so the user menu updates at once. A storage error (quota, blocked) shows a toast and keeps the previous photo.
  - Username is read only.
  - Role is a `SegmentedControl` (Viewer, Operator, Admin), described as "Set by an admin. Demo only". It is the same state as the role menu, through `useRole`, and the same `LeaveGuard` question applies.
- **Appearance.**
  - `AppearanceSettings` with `themes={THEMES}` (System first), `systemSwitch`, `systemThemes` from the stored appearance (else `DEFAULT_APPEARANCE.systemThemes`), and `themeColumns={4}`.
  - It shows the theme, accent, font, density, text size and motion. The System switch acts on the theme only.
  - Then a "More" row with an "Open Customize" button, for corners and the layout.
- **Preferences.** Time, Notifications and Keyboard, as today, with two changes:
  - Notifications: "Send a test" moves into the card header (`SectionCard action`).
  - Keyboard: the toggle and "Show all" stay. The "Most used" list goes.
- **Node map.** Today's personal style section. Its preview gets more room: `p-6`, `gap-6`, `NodeGrid card`, and the partitions in a framed panel whose bars take the full width.
- **Saved filters.** The list and Delete, as today, plus Rename in place:
  - An `Input` replaces the name. Enter or blur saves, Escape cancels.
  - The name follows the rules `addFilter` already applies in `savedFilters.ts`: trimmed, not empty, at most `NAME_MAX` (60), and no other filter of the same page with the same name, case ignored. A new `renameFilter` beside `addFilter` returns the list or an error, and is unit-tested. A name that breaks the rules keeps the field open with its error.
- **Browser data.** One card with two rows. Each row has a button and a `Modal.Alert` to confirm.
  - Reset my preferences puts back the defaults of `times`, `notifications`, `keyboard`, `charts`, `recentActions` and `nodeMapStyle` (personal) in `bbui.preferences`, and of `bbui.appearance`. Saved filters and the photo stay.
  - Clear browser data removes `bbui.notified` and `bbui.slurm.partitionsLayout`. Those are the technical keys a person would want gone when something looks stuck. It does not touch the site configuration (`bbui.config`, `bbui.sources`), which is an admin's.

## Settings

Route `/settings`, for the admin only.

- A viewer or an operator who opens it is sent to `/profile` (`<Navigate replace>`).
- The palette item is admin only. Profile is in the palette for everyone.
- The link sits at the bottom of the sidebar, in the Cosmos `Sidebar` `footer`. Non-admins don't see it.

The header holds the title and the description, and on its right the Save state. That is a `StatefulSaveButton` (idle, dirty, saved, error) with `UnsavedIndicator` before it. While the draft is invalid, the reason replaces the indicator:

- `SAME_LOOK_REASON` when only style fields are wrong;
- "Fix the fields in red to save" otherwise.

The button is described by that reason (`aria-describedby`). Save with an invalid draft opens the first tab that holds an error, in tab order, and puts the focus on its first field in red. The reason then names that tab ("Fix the fields in red on General to save"). No Cosmos change. Enter in a text field saves, as today. Discard stays in reach: a secondary "Discard" button next to Save while the draft is dirty. The spike has none; this is my call, since the sticky bar that held Discard goes away. Save and Discard move the focus as today, to the last field edited, else to the first heading.

Tabs, with `?tab=`. A missing or unknown value opens General.

| Tab | `?tab=` | Icon | Cards |
|---|---|---|---|
| General | `general` | `Settings2` | Cluster; Services (the five URLs); Custom links |
| Pages | `pages` | `PanelsTopLeft` | Slurm; Host page (`hosts.verdictColor`) |
| Node map | `node-map` | `LayoutGrid` | Node map style (site), with its preview |
| Operations | `operations` | `Gauge` | Grouping; Age colours |
| Data & deployment | `data` | `Database` | Tile expressions (Phase 2 badge); Data sources (Phase 2 badge); config.json; Reset |

- **One draft.** `useConfigDraft` keeps its single draft and also returns `changed`, the list of fields that differ from what is applied. A field belongs to one tab: `links.*`, `clusterName` and `customLinks` to General; `slurm.*` and `hosts.*` to Pages; the style fields to Node map; `operations.*` to Operations; the rest to Data. Each tab with a changed field gets `Tabs.Trigger dirty`. The dot is `aria-hidden`, and the tab name gets "Unsaved changes" through the `tabs.dirty` label.
- **Operations.** Two cards, Grouping (`stormWindowMin`, `stormRackPercent`) and Age colours (`ageAmberMin`, `ageRedMin`, `noUpdateMin`).
  - Each field is a Cosmos `NumberInput` with `min` and `max` from `OPERATIONS_RANGES`, a short unit inside (`min`, `%`) and `controlWidth="w-44"`, so all five line up.
  - The row description says the range in words ("From 1 to 60 minutes"), plus the rule where there is one ("below the red age").
  - A `NumberInput` passes only valid values and brings a value back into range on blur, so the range error ("Enter a whole number from X to Y") cannot show any more. It goes, and so do its tests. Tests that the value is clamped to its range replace them. The amber-below-red rule and its error stay as today. Enter in one of these fields still saves, with a test.
- **Reset** is its own card at the end of Data, red (`RotateCcw`), with "Back to the deployed config" and its confirmation, as today.
- **Card icons.** `SettingsSection` gets an `action` slot. Its icon map gains grouping (`Workflow`, amber), ages (`Hourglass`, amber), custom-links (`ListPlus`, blue) and reset (`RotateCcw`, red). The Host page card keeps `Server`, red.
- The demo banner ("Changes are saved in this browser only…") stays at the top of every tab.

### Redirects

- `/settings?tab=preferences` goes to `/profile?tab=preferences`.
- `/settings?tab=configuration` goes to `/settings?tab=general`.
- Both use `replace`, and the other query parameters are kept.
- The old section anchors (`#links`, `#operations`…) are dropped. A link that had one opens the right tab if the anchor names a card: `#links` → General, `#operations` → Operations, `#node-map-style` → Node map. Any other anchor opens the default tab.

## Custom links

### Config

```ts
type CustomLink = {
  name: string;          // trimmed, 1 to 40 characters (my call: a sidebar label)
  url: string;           // http: or https:, by new URL().protocol
  icon?: string;         // an icon name from the picker; missing means "link"
  operatorsOnly?: boolean; // missing means false: everyone sees it
};
// Config gains, in its own block after `links`:
customLinks: CustomLink[]; // default []
```

- `validateConfig` reads `customLinks` in its own block, after `links`, using `isHttpUrl`. Nothing in `Config`, the overrides type, `loadOverrides`, `applyOverrides` or `configFile` is reordered.
  - A missing key gives `[]` with no warning.
  - Something that is not an array gives `[]` and the warning `customLinks must be a list`.
  - An item with a bad name or URL is dropped with its own warning (`customLinks[2].url must be an http(s) URL`); the others are kept.
  - An unknown icon name falls back to `link`, with no warning: a newer picker may know icons this build doesn't.
  - At most 20 links (my call: the sidebar stays readable). Past 20, the rest are dropped, with one warning.
- The overrides (`bbui.config`) and the downloaded `config.json` carry `customLinks` like any other field.
- No `BBUI_*` variable. `docker/config.json.template` does not change. The README's configuration section says to mount a `config.json` to set them, and shows an example.

### Sidebar

Under Tools, after the five services, in their order. In the demo a custom link does what the services do: a toast, "Would open {url}" (`Shell.tsx`), and no navigation. Opening for real comes with the services in phase 2. It will need `target` and `rel="noopener noreferrer"` on Cosmos `Sidebar.Item`, which has neither today. A link with `operatorsOnly` shows only to an operator or an admin, as Loki does today (`canAct`).

### Settings card

The Custom links card in General is a Cosmos `Repeater`:

- `create` gives `{ name: '', url: 'https://', icon: 'link' }`;
- `rowLabel` gives the name, else "Link N";
- `max={20}`;
- labels: "Add a link", and for the empty state, "No custom link. The sidebar shows the services only."

Each row has an `IconPicker` button (the icon only, named "Icon, {row}"), Name, URL, and an "Operators only" `Toggle`. The draft holds the list as one field, `customLinks`, serialized as JSON. It is dirty when the JSON differs and invalid when any row fails the rules above, each with its error under its field.

### IconPicker (new Cosmos component)

A generic picker that knows nothing of lucide's full list. The app hands it the icons.

- Props:
  - `value: string`, `onChange(name)`.
  - `icons: Record<string, ComponentType>`, the short list: 20 to 50 icons.
  - `loadMore?: () => Promise<Record<string, ComponentType>>`: when given, a "+" or "All icons" at the end of the grid loads the rest and adds them to the grid.
  - `labels`, plus the usual `className` and `disabled`.
- The trigger is an `IconButton` that shows the chosen icon. It opens a `Popover` with a search field and a grid.
- Search filters by name, on the short list and, once loaded, on the rest. No results reads as such.
- The keyboard works as a grid: arrows move, Enter picks, Escape closes and gives the focus back to the trigger.
- It comes with a story and tests, like any Cosmos component, and follows the Cosmos repo's rules (signed commits, `make check-quick`, visual diff, `make counts`).

In BB UI:

- The short list is one module, `src/app/linkIcons.ts`, about 30 lucide icons: Link, BookOpen, Ticket, LifeBuoy, Server, Database, Terminal, GitBranch, FileText, Calendar, Cloud, Shield, Wrench, Cpu, HardDrive, Network, Activity, BarChart3, Bell, Mail, MessageSquare, Users, Globe, Folder, Package, Gauge, Map, Clock, Search, ExternalLink.
- `loadMore` imports the full lucide set in a dynamic `import()`, its own chunk, loaded on demand. `tests/build/` gets a check that this chunk is not in the entry chunk.
- The sidebar uses the same module to draw the icon. A name from the full set loads that set on first render, and the short-list `Link` icon shows until it arrives.
- How to load the full set is the builder's call, after checking the current lucide-react docs (`dynamicIconImports` or the `icons` export). The constraint is the chunk check above.

## Cosmos components that replace hand-made ones

All are in 0.15.0, except IconPicker:

| Where | Today / in the spike | Becomes |
|---|---|---|
| Profile, Appearance | separate System toggle, dimmed by a `:has()` class | `AppearanceSettings systemSwitch systemThemes` |
| Settings, Operations | `NumberInput width`, unit in the description | `NumberInput unit controlWidth` |
| Settings tabs | a styled `span` as badge | `Tabs.Trigger dirty` |
| Profile, Account | `resizeAvatar` on a canvas | `AvatarUploader cropTo onCropped` |
| Slurm partitions, both previews | BB UI `StateBar` (flex segments) | `NodeStateBar` |
| Custom links | rows written by hand | `Repeater` |
| Custom links, icon | none | `IconPicker` (new) |

`StateBar` stays as a thin BB UI wrapper over `NodeStateBar` with the same props (`states`, `lookOf`, `fill`). It maps each state to `{ id, label, ...lookOf(id) }` and the counts to a record. That way the Slurm page, the table and the two previews don't change their calls. The visible change, which I approved: each segment keeps at least 4 px, so a state with a single node (one Down among 384) now shows. The size and the accessible name stay the same (192 × 12 in a card, 224 × 12 in the table). The three `Slurm.test.tsx` tests that read the old segment DOM are rewritten against `NodeStateBar`'s output.

## Fixes on main that ride along

Each one is its own commit, with a test that fails before it:

1. **Fonts.** Picking Inter, IBM Plex Sans, Montserrat or Open Sans falls back to `system-ui`, because `src/index.css` does not import them. Add `@import '@sckyzo/cosmos-theme/fonts/<id>'` for each one. Test: a Playwright check that the computed font family is the chosen one.
2. **OptionCard 40 px preset preview** overflows its card in the node map style editor. Test: the preview's box stays inside the card at 390 px and at 1440 px.
3. **Editor grid breakpoint.** The style editor switches columns on the viewport `lg`, not on its container. In the narrower 960 px frame it gets two cramped columns. Use a container query. Test: at 1440 px, inside the 960 px frame, the editor is one column under the container width threshold.
4. **The sticky Save bar covers the end of the preview.** It goes away with the move of Save into the header. The test is that the preview table's last row is visible, not covered, when the draft is dirty.

## Tests that change

- `src/pages/Settings.test.tsx` (1,475 lines) splits into:
  - `Profile.test.tsx`: tabs, `?tab=`, each tab's content, Reset and Clear, Rename, the avatar;
  - `Settings.test.tsx`: admin only, redirects, the five tabs, the dirty dot, Save and Discard with the focus rules, the style reason, LeaveGuard on leaving but not on switching tabs.

  Every behaviour the current file tests is kept or replaced on purpose. The plan lists each `it(...)` and where it goes.
- `tests/e2e/settings.spec.ts` and `phone.spec.ts`:
  - Today they open `/settings?tab=configuration` as an operator, then switch to Admin. With the redirect, an operator lands on `/profile`. A helper, `openSettings(page, tab)`, opens `/`, switches to Admin through the role menu, clicks the sidebar link and then the tab.
  - The phone shots become `profile-*` and `settings-*` for each tab.
  - The test "a field focused under the sticky footer scrolls clear of it" goes with the footer.
  - "the section list jumps to a section" goes with the section list. A test that each tab opens from its URL replaces it.
- `Palette.test.tsx`: Profile for everyone, Settings for the admin only.
- `Shell`: the sidebar footer link, admin only. The user menu: Profile, and no Settings item.
- `config.test.ts`:
  - `customLinks` missing, empty, not a list, a bad URL (`javascript:alert(1)`, `ftp://x`, `not a url`), a bad name, 21 links, an unknown icon;
  - an old `config.json` with no `customLinks` loads with no warning.
- `configOverrides.test.ts` and `useConfigDraft.test.ts`: the `customLinks` field, with its dirty and invalid states.

## Order

The plan starts from `main` as it is when the plan is written, not from `cc4a6ec`. Each session works in its own worktree. Steps 3 and 4 can run in parallel, in two sessions. The Tech Lead gets the file split before any code, and checks it against the open work on the same files (Operations 10.4, host rework PRs).

`IconPicker` has its own short plan, in the Cosmos repo, under that repo's rules. This plan covers the BB UI side.


1. **Cosmos `IconPicker`**, in the Cosmos repo. It goes on in parallel with the BB UI steps 2 to 5. Its merge and release wait for my go-ahead.
2. **The fixes on main** (fonts, OptionCard, editor grid), one PR each or one PR with three commits.
3. **Profile**: the new page, the Profile tabs, avatar, Rename, Browser data, the user menu Profile item. Settings keeps its old Preferences tab until step 4, so nothing is lost in between.
4. **Settings**: admin only, the five tabs, the header Save, the redirects, the sidebar footer link, the Preferences tab removed, `NodeStateBar`.
5. **Custom links**, without the icon: config, validation, overrides, sidebar, the Repeater card, README.
6. **Link icons**, once the Cosmos release with `IconPicker` is out: the dependency bump (waits for my go-ahead), `linkIcons.ts`, the picker in the rows, the icon in the sidebar, the chunk check.

Steps 3 and 4 touch different files apart from `Shell.tsx`, `Palette.tsx` and `routes.tsx`. The plan says who changes those and in which order.

## Left to the builder

- How the full lucide set is loaded, within the chunk constraint.
- The exact text of the descriptions, in the tone of the current ones.
- How to split `Settings.test.tsx`, as long as every current behaviour is accounted for in the plan.
- Whether the three fixes on main go in one PR or three.
