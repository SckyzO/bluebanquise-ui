# Cosmos ports

The UI is built on Cosmos 0.12.0. Where Cosmos had no component or prop for something, I built it in the app, or worked around it, and wrote the gap down. This page lists each one with what the app does today, the Cosmos API I would propose, and whether the workaround can go once that API exists. The short version is in the README, "Known limitations".

Every entry was checked against the code and the 0.12.0 type declarations. Two things I first listed turned out not to be gaps, and are at the end.

## Components the app built

| Gap | Workaround, in this repo | Proposed in Cosmos | Workaround goes? |
| --- | --- | --- | --- |
| No skip link in `Shell` | `SkipLink` in `src/app/Shell.tsx`: first tab stop, visible on focus, moves the focus to the content wrapper | `Shell` renders a skip link by default, with a `labels.skipToContent` text and an `id` for the target | Yes, the component and its wrapper |
| No bordered 40 px icon button for a top bar | `TOPBAR_ICON_BUTTON` classes in `src/app/Shell.tsx`, copied from the frame of `NotificationsPanel.Trigger` | `IconButton` with `variant="outline"` and a 40 px `size` (`Button` stops at 36 and 44; `PageActionIconButton` is filled) | Yes |
| `Menu.Trigger` is an unstyled button | `MENU_TRIGGER` classes in `src/components/menuTrigger.ts`, used by `SavedFilters.tsx` and `PowerMenu.tsx` | `Menu.Trigger` takes the `variant`, `size` and `icon` of `Button`, or `asChild` | Yes, the file goes |
| `KpiCard.label` is a string | `SimulatedBadge` in `src/components/ExpressionNote.tsx` sits beside the value, not the label | `label: ReactNode`, with the string kept as the accessible name | Partly: the badge moves to the label, `ExpressionNote` stays |
| No grid for a row of four or five KPI cards | `KpiRow` in `src/components/KpiRow.tsx`: the grid classes, with a six-column trick for five cards from `xl` | `KpiGrid` that lays out `count` cards and never leaves an empty cell | Yes, `KpiRow` goes |
| `StaleBadgeLabels` is exported, `StaleBadge` is not | `HealthDot` plus a text built in `src/components/freshness.ts`, drawn by `src/pages/overview/SourceTiles.tsx` | Export `StaleBadge` (fresh, stale, never answered, with the time of the data) | Yes, if it takes the 3 × refresh rule as a prop |
| No single-key shortcut hook | `useShortcut` and the roving focus of the alert list in `src/app/shortcuts.ts` and `src/pages/alerts/AlertGroups.tsx` | A `useShortcut` hook, and export `matchesHotkey` and `isTypingTarget`, which exist in Cosmos (`ui/hotkey`) but are not exported. `useShortcut` itself is the app's own hook | The hook goes, the alert list's roving focus stays |
| No relative time-range control | `TimeRangeControls` in `src/components/TimeRangeControls.tsx`: a `Select` and a pause `Button` | `TimeRangeSelect` with `ranges`, `value` and an optional pause | Yes |
| `TooltipHelp` draws a `?` | `HistoryNote` in `src/components/HistoryNote.tsx` uses it for a note about generated history, where an info mark reads better | An `icon` prop on `TooltipHelp` (`help` or `info`) | The component stays, a prop moves in |

## Missing props and attributes

| Gap | Workaround, in this repo | Proposed in Cosmos | Workaround goes? |
| --- | --- | --- | --- |
| `SectionCard` takes no `id` | `div#id` around the card in `src/pages/settings/SettingsSection.tsx`, which the section list jumps to | `id` on `SectionCard`, on the root | Yes, the wrapper goes |
| No scroll-spy list down the side (`StickyScrollNav` is a row) | `VerticalNavigation` with anchor links and a home-built scroll, in `src/pages/settings/SettingsLayout.tsx`, with no active state | `StickyScrollNav` with `orientation="vertical"` and an active item | Yes, the scroll code goes |
| `FormFooter` is not sticky and its submit button takes no `aria-describedby` | The Discard and Save buttons are passed as children, and the frame is made sticky through `className`, in `src/pages/settings/ConfigurationTab.tsx` | `sticky` and `submitDescribedBy` on `FormFooter` | Yes, the children and the classes go |
| `FormRow` links its description only to Cosmos controls | The description is repeated, hidden, and the plain `Input` points at it with `aria-describedby`, in `src/pages/settings/ConfigurationTab.tsx` | `FormRow` clones `aria-labelledby` and `aria-describedby` onto any single child, or gives the ids through a render prop | Yes, the repeated text goes |
| `Modal.Alert` does not link its message with `aria-describedby` | None. A screen reader reads the title only. Used in `src/pages/settings/LeaveGuard.tsx`, `ConfigurationTab.tsx` and `src/app/Palette.tsx` | `aria-describedby` from the dialog to `message` | Nothing to remove |
| `Modal` has no `initialFocus` and its trap overrides `autoFocus` | An effect focuses the field and another returns the focus to the opener, in `src/components/ReasonDialog.tsx` and `SavedFilters.tsx`, with `restoreFocus` in `src/app/focus.ts` | `initialFocus` (a ref) and `returnFocus` on `Modal` | Yes, the effects go |
| `CommandPalette` drops the focus to `<body>` on close | `src/app/Palette.tsx` records what had the focus and restores it, also when the dialog an action opened closes | `CommandPalette` returns the focus to the element that had it | Yes |
| `SearchInput` and `DataTable` forward no `data-*` attributes | Wrapper `div`s with `data-shortcut-filter` around `SearchInput` in `src/pages/logs/LogFilters.tsx` and `AlertFilters.tsx`, and around `DataTable` in `Hosts.tsx`. The `data-row` markers in `AlertGroups.tsx` sit on the app's own `<li>`, so they are not a workaround | Spread the rest props, or a `data-*` pass-through, on both | The three wrappers go |
| `DataTable` keeps its page number, clamped to the last page, when `searchValue` changes from outside | None. A filter opened from the Saved menu can land on a later page. `DataTable` 0.12 takes a controlled `page` and `onPageChange`, so `src/pages/Hosts.tsx` could reset the page itself today. I left it: the app would then own the page state of the table for one edge case, which the Cosmos change removes | Go back to page 1 when `searchValue` or `filters` change, unless `page` is controlled | Nothing to remove |
| `LineAreaChart` has no y-axis domain | None. `src/pages/overview/PowerChart.tsx` takes the automatic domain. `RealtimeChart` has `min` and `max` | `min` and `max` on `LineAreaChart` | Nothing to remove |
| `LogViewer` has no click on a line | `onOpenLine` opens the detail from an expanded line only, in `src/pages/Logs.tsx` | `onLineClick` on a collapsed line | The expand step goes |
| `Toggle` puts its description in the `<label>` | None. The switch is named "Sound Two short tones for…", in `src/pages/settings/NotificationsSection.tsx` | The description in `aria-describedby`, the label alone as the name | Nothing to remove |

## Drawn wrong or not at all

| Gap | Workaround, in this repo | Proposed in Cosmos | Workaround goes? |
| --- | --- | --- | --- |
| `NodeGrid` draws group names in capitals (`FN_COMPUTE`, where everywhere else it is `fn_compute`) | None: the group id is a BlueBanquise identifier and shows in capitals on the maps (`src/components/ClusterMap.tsx`) | Drop `text-transform: uppercase`, or a `groupLabel` formatter in `NodeGridLabels` | Nothing to remove |
| `NodeGridFill` has no partial fill | Slurm Idle, Mixed and Allocated differ by color only in `src/components/mapLayers.ts` and `slurmLooks.ts`. Danger states are diamonds and unknown ones circles | `fill: 'half'` (and a quarter, a three-quarter), drawn as a pattern | Yes, the shapes can be dropped for Slurm |
| `HelpOverlay` shows `PageDown` as typed and draws a letter key in capitals (`s` shows as "S", `g` then `o` as "G" then "O") | The shortcut list in `src/app/shortcuts.ts` says "PageDown" and relies on the Shift key it draws for Shift + S | `HelpOverlay.Shortcut` keeps the case of a single letter and renders `PageDown` as a key cap | Nothing to remove, the text is right once Cosmos draws it |

## Not gaps

- `Sparkline` takes `min` and `max`, and `src/pages/host/Metrics.tsx` uses them. Only `LineAreaChart` lacks a domain.
- "DataTable keyboard PageDown": `DataTable` does nothing with PageDown. What I saw was `HelpOverlay` listing the key raw, which is the last row above.
