# Cosmos ports

The UI is built on Cosmos 0.14.0. Where Cosmos had no component or prop for something, I built it in the app, or worked around it, and wrote the gap down. This page lists each one, with what 0.13.0 and 0.14.0 closed. The short version is in the README, "Known limitations".

Every entry was checked against the code: the workaround it names is gone, or it was never needed. Fifteen gaps and two candidate components are still open, one new prop goes unused, and a bug in 0.13.0 has a workaround of its own. They are under "Still open".

## Components the app built

| Gap | Status | In BB UI |
| --- | --- | --- |
| No skip link in `Shell` | Closed in 0.13.0 | `Shell` draws its own skip link. The `SkipLink` component and its target wrapper in `src/app/Shell.tsx` are gone. |
| No bordered 40 px icon button for a top bar | Closed in 0.13.0 | `IconButton` takes `variant="outline"`. The `TOPBAR_ICON_BUTTON` classes are gone, and the Customize button in `src/app/Shell.tsx` is an `IconButton`. |
| `Menu.Trigger` is an unstyled button | Closed in 0.13.0 | `Menu.Trigger` takes `variant`, `size` and `icon`. `src/components/menuTrigger.ts` is gone, and `SavedFilters.tsx` and `PowerMenu.tsx` use the trigger as is. |
| `KpiCard.label` is a string | Closed in 0.13.0 | `KpiCard` takes `labelTrailing`. The Simulated badge and the help now sit right after the label, in `src/pages/overview/Kpis.tsx`. `ExpressionNote` stays: it holds the expression logic. |
| No grid for a row of four or five KPI cards | Closed in 0.13.0 | `KpiGrid`. `src/components/KpiRow.tsx` is gone, and the Overview and the Slurm page use `KpiGrid` in `src/pages/overview/Kpis.tsx` and `src/pages/slurm/Kpis.tsx`. |
| The stale mark is a dot with a Tooltip | Closed in 0.13.0 | `StaleBadge` is exported and takes `staleAfter`. The dot, its Tooltip, `freshnessName` and `freshnessText` are gone; `freshness()` stays for the Power tile and the host page. |
| No single-key shortcut hook | Closed in 0.13.0 | `useShortcut` is exported. The app's own hook is gone, and `src/app/shortcuts.ts` calls the one from Cosmos. The alert list keeps its roving focus: it is the app's own list. |
| No relative time-range control | Closed in 0.13.0 | `TimeRangeSelect`. `src/components/TimeRangeControls.tsx` stays as the app's binding (shared range, URL sync) around it, with the app's labels. |
| `TooltipHelp` draws a `?` | Closed in 0.13.0 | `TooltipHelp` takes `icon="info"`. `HistoryNote` passes it. |

## Missing props and attributes

| Gap | Status | In BB UI |
| --- | --- | --- |
| `SectionCard` takes no `id` | Closed in 0.13.0 | `SectionCard` takes `id`. The wrapper `div` in `src/pages/settings/SettingsSection.tsx` is gone. |
| No scroll-spy list down the side | Closed in 0.13.0 | `StickyScrollNav` takes `orientation="vertical"`. `src/pages/settings/SettingsLayout.tsx` uses it, and the home-built scroll is gone. |
| `FormFooter` is not sticky and its submit button takes no `aria-describedby` | Closed in 0.13.0 | `FormFooter` takes `sticky` and `submitDescribedBy`. `ConfigurationTab.tsx` passes both, and the children and the sticky classes are gone. |
| `FormRow` links its description only to Cosmos controls | Closed in 0.13.0 | `FormRow` links its description to the field it wraps. The repeated hidden text and the `aria-describedby` on the plain `Input` in `ConfigurationTab.tsx` are gone. |
| `Modal.Alert` does not link its message with `aria-describedby` | Closed in 0.13.0 | `Modal.Alert` links its message. There was nothing to remove. |
| `Modal` has no `initialFocus` and its trap overrides `autoFocus` | Closed in 0.13.0 | `Modal` takes `initialFocus` and `returnFocus`. `ReasonDialog.tsx` passes `initialFocus` only, and `SavedFilters.tsx` passes both. The effects that moved the focus, and the old `restoreFocus` in `src/app/focus.ts`, are gone. `focusIfLost` stays as a last resort, for an opener that a confirmed action disables. |
| `CommandPalette` drops the focus to `<body>` on close | Closed in 0.13.0 | `CommandPalette` gives the focus back to its opener. The record of the focused element in `src/app/Palette.tsx` is gone. The next row is a bug that is still open. |
| `SearchInput` and `DataTable` forward no `data-*` attributes | Closed in 0.13.0 | Both forward them. The three wrapper `div`s are gone, and `data-shortcut-filter` sits on `SearchInput` and `DataTable` themselves (`LogFilters.tsx`, `AlertFilters.tsx`, `Hosts.tsx`). |
| `DataTable` keeps its page number when `searchValue` changes from outside | Closed in 0.13.0 | `DataTable` goes back to page 1 when the search changes. There was nothing to remove. |
| `LineAreaChart` has no y-axis domain | Closed in 0.13.0 | `LineAreaChart` takes `min` and `max`. BB UI does not use them, see below. |
| `LogViewer` has no click on a line | Closed in 0.13.0 | `LogViewer` takes `onLineClick`. `src/pages/Logs.tsx` opens the detail from a click on a line, and the expand step is gone. |
| `Toggle` puts its description in the `<label>` | Closed in 0.13.0 | `Toggle` names the switch by its label alone and describes it with `aria-describedby`. There was nothing to remove. |

## Drawn wrong or not at all

| Gap | Status | In BB UI |
| --- | --- | --- |
| `NodeGrid` draws group names in capitals | Closed in 0.13.0 | `NodeGrid` takes `groupLabelCase="asWritten"`. `src/components/ClusterMap.tsx` passes it, and the maps write `fn_compute`. |
| `NodeGridFill` has no partial fill | Closed in 0.14.0 | `NodeGridFill` takes `half` and `dashed`. On the Slurm map Idle is hollow, Mixed half and Allocated solid, and Not a Slurm node is a small dashed outline (`src/components/mapLayers.ts`). The partition cards draw the same marks, shapes included, with `StateMark`, see below. |
| `HelpOverlay` shows `PageDown` as typed and draws a letter key in capitals | Closed in 0.13.0 | `HelpOverlay.Shortcut` keeps the case of a letter and draws `PageDown` as a key cap. The text in `src/app/shortcuts.ts` was right already. |

## Still open

- `StateMark` (`src/components/StateMark.tsx`) draws one state of the node map as a small mark, with its color, fill and shape, for a legend or a list. It is built on `nodeGridStateClass`, which draws the color and fill only: the size, the shape and the turned diamond's angles are the app's. A candidate for Cosmos, next to `NodeGrid`.
- `StepMark` (`src/components/StepMark.tsx`) draws the mark of a step in a checklist: a 24 px circle with its number, a green tick once done, filled with the accent for the next step, red for a failure, dashed for an idea. `Stepper` draws steps done in order (`current`) and cannot say that step 2 is done before step 1, and `StackedList`'s `rank` is a bare number. The Back to production card uses it for its steps and its facts. A candidate for Cosmos, next to `Stepper`.
- `StackedList` has no ordered variant and no compact density. It is a `<ul>`, and every item that is not a triage row has `py-row-20` (1.25 rem) above and below and a semibold title, where the mockup's checklist has 8 px and a regular title. The Back to production card (`src/pages/host/BackToProduction.tsx`) draws its own rows: an `<ol>` of steps, so a screen reader says the position of each, and a `<ul>` of facts, both with the dividers of a `StackedList`. Each step's title starts with a visually hidden "Step N, state: ", as the mark only draws the state. The proposal is `as="ol"` and `density="compact"`, which the Needs attention band would take too.
- `Spinner` has no decorative mode: it is always a `role="status"` "Loading". Beside a text that already says what runs, that is a second live region. The run's line in the Needs attention band (`src/pages/host/RunLine.tsx`) and the step in flight of the Back to production card (`src/pages/host/BackToProduction.tsx`) wrap it in `aria-hidden`. The proposal is a `decorative` prop that drops the role and the name.
- `LogViewer` and `LogEntryDetail` write their times without the zone. In UTC, the Logs status line and the host Logs tab say "Times in UTC." once (`src/pages/Logs.tsx`, `src/pages/host/HostLogs.tsx`), and the drawer's header says "Time in UTC" (`src/pages/logs/LogDetail.tsx`). The proposal is `showZone` on both, as `DateTime` has; the sentences then go.
- `LineAreaChart` takes `min` and `max` now, and the app does not use them. The Cluster power chart in `src/pages/overview/PowerChart.tsx` keeps the automatic domain, as BB UI has no rated power to end the axis at.
- `SegmentedControl` has no fallback for a narrow width: at 390 px it is cut at the card's edge. `MapCard` swaps in a `Select` below `sm` (`src/pages/overview/MapCard.tsx`), and so does `NodeMapStyleEditor` (`src/pages/settings/nodeMapStyle/NodeMapStyleEditor.tsx`); the proposal is a built-in fallback to a menu.
- `Modal.Alert` has no `returnFocus`, as `Modal` has. The host page's Power off and Power reset confirmations (`src/pages/host/HostActionDialogs.tsx`) rely on the Cosmos return chain, which works from a menu item; a band button that opened one would have no way to name where the focus goes.
- `Modal.Header` does not link its description to the dialog (no id, no `aria-describedby`), so a `ReasonDialog`'s text is not its accessible description.
- `PageHeader` has no slot after the title. The host page's production pill (`src/pages/host/HostPageHeader.tsx`) sits first in the meta row, not next to the `h1`. The proposal is a `badge` slot beside the title.
- `Timeline` has no `info` intent. The host page's Timeline (`src/pages/host/ShortTimeline.tsx`) draws the events with the looks of the activity feed (`src/components/eventLooks.ts`), where a maintenance start is `info`, and gives it `brand`. The proposal is `info` in `TimelineIntent`, as `Badge` and `ActivityFeed` have it.
- `StackedList` keeps `trailing` beside the text at every width, and has no slot for a badge before the title: `badge` follows the title, and wraps under it on a phone, and the leading slots, `avatar` and `rank`, are sized for an image and a number. At 390 px the host page's Needs attention band (`src/pages/host/NeedsAttention.tsx`) keeps each action beside its row, whose text narrows to about 170 px, and draws each chip under its title. Spec section 12 wants the action under the reason at full width, and the chip first. The proposal is a `trailing` that wraps under the text below `sm`, and a slot before the title.
- `Menu.Group`'s `label` is a string. The mockup draws an icon before each group's name in the host's Actions menu (a door for Production, a shield for Supervision, a chip for Slurm, layers for Inventory); `src/pages/host/ActionsMenu.tsx` names the groups without one. The proposal is an `icon` prop on `Menu.Group`.
- `Tooltip` opens on the focus a `Menu` gives back to its trigger, and stays over the `Modal` that opens next. Pick "Take out of production…" in the host's Actions menu (`src/pages/host/ActionsMenu.tsx`): the menu gives the focus back to its button, the button's tooltip opens on it, and it stays above the dialog's backdrop. Any menu item that opens a dialog does the same under a trigger with a tooltip. The proposal is a tooltip that opens on `:focus-visible` only, and closes when a modal opens.
- `RelativeTime` has no style. It writes "2 hours ago" and "15 minutes ago" where the mockup writes "2 h ago" and "15 min ago", and "now" under a second, so a check that failed in the last pass reads "still fails, now" in the Back to production card (`src/pages/host/BackToProduction.tsx`). The band, the card and the run's dialog (`NeedsAttention.tsx`, `BackToProduction.tsx`, `HostActionDialogs.tsx` in `src/pages/host/`) use it as it is. The proposal is `style="short" | "narrow"`, the option of `Intl.RelativeTimeFormat`, then `style="short"` across the host page.
- `AlertBanner` has a fixed `role="alert"`, with no polite or `status` option. The node map style editor wants its warnings read once when they appear, not on every pick: its banners sit in a `role="status"` region, and a layout effect removes the banners' own `alert` role (`src/pages/settings/nodeMapStyle/NodeMapStyleEditor.tsx`). It holds only while the role stays a constant prop. The proposal is a `role` or `live` prop. It also puts its children in a `<p>`. The host page's Needs attention band, left with no row after a run, would be an `AlertBanner` holding the run's line, but that line is a live region with a Stop button, and it must stay the same node when the last row goes. `src/pages/host/NeedsAttention.tsx` tints its own line with the surfaces of `AlertBanner`'s intents instead. The proposal adds a `children` that is not wrapped.
- `OptionCard` cannot hold an action. The preset card of the node map style editor would carry "Edited: N states" and "Reset all" on the checked card; they sit under the picker instead.
- `FormRow`'s `label` is a string. A warning sign beside a state's label cannot sit in it: the editor draws it next to the row and links it to the picker's description.
- A bug in Cosmos 0.13.0: a `Modal` that opens in the same update that closes the `CommandPalette` loses the focus. The palette's Radix focus trap pulls it back, then the palette hands the focus to its opener, which sits behind the dialog. In Cosmos, in `DialogFromPaletteChecks` (`CommandPalette.stories.tsx`), assert after `findByRole('dialog', { name: 'Settings' })` that the active element is inside that dialog: it is the "Open palette" button. BB UI waits until the palette has closed before it opens what an item asks for (Drain, Start maintenance, Power reset, the keyboard help): `afterClose` in `src/app/Palette.tsx`. It goes once Cosmos fixes the order.

## Not gaps

- `Sparkline` takes `min` and `max`, and `src/pages/host/Metrics.tsx` uses them. Only `LineAreaChart` lacked a domain.
- "DataTable keyboard PageDown": `DataTable` does nothing with PageDown. What I saw was `HelpOverlay` listing the key raw, which is the last row above.
