---
icon: lucide/component
---

# Cosmos gaps

The UI is built with [Cosmos](https://github.com/SckyzO/cosmos), my design system, in version 0.22.0. This page lists what Cosmos lacks and what the UI does instead, so that you do not take a workaround for a mistake.

When a new version of Cosmos closes a gap, remove the workaround and its line here.

## Still open

| Component         | What is missing                                                                                                                             | What the UI does                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Button`          | It cannot be a link                                                                                                                         | `operations/ItemsTable.tsx` copies its classes onto a link                                                                          |
| `Clipboard`       | It is silent when the copy fails, as it does over plain http                                                                                | `CopyButton`, in `components/CopyButton.tsx`, has another way to copy and says when it fails                                        |
| `CodeBlock`       | Its button copies all the code shown, not a text of our choice, and shows on hover only                                                     | `components/probes/CopyBlock.tsx` puts a `CopyButton` over its header                                                               |
| `DataTable`       | The error and empty states are centered on the whole table, so a narrow window cuts them                                                    | `hosts/HostsTab.tsx` and `hosts/GroupsTab.tsx` draw the error in place of the table                                                 |
| `DataTable`       | The header and the selection bar do not stay in view when the page scrolls                                                                  | Nothing                                                                                                                             |
| `DataTable`       | It does not count the selected rows that a filter hides                                                                                     | `hosts/shownBy.ts` applies the filters again to count them                                                                          |
| `DataTable`       | Its paging follows the width of the window, not its own, so in a drawer or a narrow card its last buttons go out of the frame               | `components/table/AppTable.tsx` lets it wrap                                                                                        |
| `DataTable`       | As cards on a phone, it has no "Select all"                                                                                                 | Nothing                                                                                                                             |
| `DataTable`       | It does not go back to the top on a new page, sort or filter, and a focused row can hide under the header                                   | `hosts/HostsTab.tsx` finds the box that scrolls, and does both                                                                      |
| `Drawer.Header`   | It gives no ref on its title                                                                                                                | `operations/IssuePanel.tsx` finds the title by its `aria-labelledby`                                                                |
| `EventCalendar`   | Its title is always an `h3`, and axe wants an `h2` before it                                                                                | `operations/PlannedTab.tsx` puts a hidden one there                                                                                 |
| `HealthCheckList` | A row cannot be highlighted                                                                                                                 | `host/Probes.tsx` sorts the checks itself and marks the rows by position                                                            |
| `HealthCheckList` | A long target is cut, and nothing shows the rest                                                                                            | The card beside the list has it whole                                                                                               |
| `KpiCard`         | `labelTrailingPosition="end"` never wraps under the label                                                                                   | `host/SystemTiles.tsx` keeps it inline and spreads the line                                                                         |
| `KpiGrid`         | On a phone it puts one tile in a row, and nothing sets how many a row has                                                                   | `overview/Kpis.tsx` has rows of its own                                                                                             |
| `LineAreaChart`   | Its legend has no values                                                                                                                    | `host/GpuLegend.tsx` is a legend of its own                                                                                         |
| `ProgressBar`     | With `segments`, it has no color for an idle node or a GPU, no least width for a part, and marks of one shape                               | `overview/TileBar.tsx` draws the bars of the Overview's tiles                                                                       |
| `DonutChart`      | Its legend always shows, it writes a total in the hole, and it is made for 280 px                                                           | `overview/TileRing.tsx` draws the rings of the Overview's tiles                                                                     |
| `Sparkline`       | It draws one series, and the tile of the jobs has two                                                                                       | `overview/TileCurves.tsx` draws both on one scale                                                                                   |
| `OptionCard`      | A screen reader never says the line under its label, and its slot is 40 px wide ([cosmos#844](https://github.com/SckyzO/cosmos/issues/844)) | `overview/DisplayButton.tsx` describes the group with those lines, and the drawings of `overview/LookThumb.tsx` run out of the slot |
| Chart colors      | The palette that follows the accent is not exported                                                                                         | `host/gpus.ts` has a copy of the names and the colors                                                                               |
| `Menu`            | An open menu is outside every landmark, which axe reports                                                                                   | `tests/e2e/axe.ts` leaves that rule out for menus                                                                                   |
| `Tooltip`         | The same, even while it is hidden                                                                                                           | The same, for tooltips                                                                                                              |
| `Tooltip`         | A closed one stays in the page, so hundreds of tiles would hold hundreds                                                                    | `RackTile.tsx`, `HostTiles.tsx` and `Dots.tsx` of `components/maps/` mount one only while it shows                                  |
| `Modal.Alert`     | On a phone, the horizontal layout has no padding beside the text                                                                            | `operations/TakeOverDialog.tsx` and `StartNowDialog.tsx` add it to their message                                                    |
| `NodeGrid`        | Its red and blue marks are under 3:1 on its own tooltip, in a dark theme                                                                    | `components/TipRows.tsx` draws them one shade lighter there                                                                         |
| `NodeGrid`        | It has no tile that stands for a whole rack                                                                                                 | `components/maps/RackTile.tsx` is a tile of its own, with a mark or a count                                                         |
| `NodeGrid`        | It has an element per node, too many for 10,000 nodes                                                                                       | `components/maps/Dots.tsx` draws them on a canvas                                                                                   |
| `Table`           | It always draws its border and its corners                                                                                                  | `host/GpuTable.tsx` removes them with a class                                                                                       |
| `Tabs.Panel`      | It cannot stay without its tabs                                                                                                             | `Hosts.tsx` draws the panel itself                                                                                                  |
| `TagInput`        | It does not say that a text is typed and not entered, and keeps an old error                                                                | `components/probes/WhereFields.tsx` reads the field after each event                                                                |
| `TagInput`        | Its open list does not follow the field when it moves ([cosmos#868](https://github.com/SckyzO/cosmos/issues/868))                           | Nothing                                                                                                                             |

A path starts at `src/pages/`, or at `src/` for `components/`.

## Kept by choice

Cosmos has these. The UI does without them, on purpose.

| In Cosmos                                                                     | Why the UI does without                                                                                     |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `StateMark`                                                                   | The UI's own has the proportions of the node map at every size                                              |
| `min` and `max` of `LineAreaChart`, on the Overview's Power                   | BBUI does not know the rated power, so nothing says where the axis should end                               |
| A disabled option in `SegmentedControl`, to choose how long a silence lasts   | Seven durations do not fit on one line, and the reason would show only in a tooltip. Radio buttons write it |
| `intent` of `Card` and `bodyAs` of `AlertBanner`, for the next step of a host | Their amber surface stands out too much in a dark theme                                                     |
| `unitDisplay` of `RelativeTime`                                               | Its short form is "2 hr. ago", and I wanted "2 h ago". The UI writes "2 hours ago"                          |
| `appearance="text"` of `StaleBadge`                                           | No page writes the age of old data in a line of text                                                        |
| `minCardWidth` of `KpiGrid`, on a host's page                                 | No width gives both one row on a tablet and one column on every phone                                       |
| `views` of `EventCalendar`, on Planned                                        | Planned keeps the month and the day beside the week                                                         |
| `initialFocus="title"` of `Drawer`, on an issue                               | It draws a focus ring on the title, which is not a control                                                  |
| `intent` of `SectionLabel`, in a host's Journal                               | It lacks two of the colors that tell the sources apart                                                      |
