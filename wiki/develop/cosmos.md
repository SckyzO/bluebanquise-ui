---
icon: lucide/component
---

# Cosmos gaps

The UI is built with [Cosmos](https://github.com/SckyzO/cosmos), my design system, in version 0.23.0. This page lists what Cosmos lacks and what the UI does instead, so that you do not take a workaround for a mistake.

When a new version of Cosmos closes a gap, remove the workaround and its line here.

## Still open

| Component            | What is missing                                                                                                                                                                           | What the UI does                                                                                                              |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `Clipboard`          | It has no primary look and no `xs` size ([cosmos#887](https://github.com/SckyzO/cosmos/issues/887))                                                                                       | `CopyButton`, in `components/CopyButton.tsx`, is a `Button` that copies, over plain http too, and says when it fails          |
| `CodeBlock`          | Its button copies all the code shown, not a text of our choice, and shows on hover only                                                                                                   | `components/probes/CopyBlock.tsx` puts a `CopyButton` over its header                                                         |
| `DataTable`          | It counts the selected rows that a filter hides for its bar only, and a screen reader needs that count in a sentence that is there before the bar                                         | `hosts/shownBy.ts` applies the filters again to count them                                                                    |
| `DataTable`          | Its paging follows the width of the window, not its own, so in a drawer or a narrow card its last buttons go out of the frame ([cosmos#876](https://github.com/SckyzO/cosmos/issues/876)) | `components/table/AppTable.tsx` lets it wrap                                                                                  |
| `DataTable`          | It goes back to the top on a new page, sort, search or filter, but not on the new rows of a filter that is not its own                                                                    | `hosts/HostsTab.tsx` finds the box that scrolls, and does it for the state, the group and the node set                        |
| `EventCalendar`      | Its title is always an `h3`, and axe wants an `h2` before it                                                                                                                              | `operations/PlannedTab.tsx` puts a hidden one there                                                                           |
| `KpiCard`            | `labelTrailingPosition="end-wrap"` keeps 12 px between the label and what trails it, so the age of one tile goes under its label at 1440 px while the others stay on one line             | `host/SystemTiles.tsx` keeps it inline and spreads the line                                                                   |
| `KpiCard`            | It has no orange intent for a critical state, only the amber of a warning                                                                                                                 | `overview/tileStyle.ts` gives the critical tiles of the Colorblind-safe style their own values of the red variables           |
| `KpiGrid`            | On a phone it puts one tile in a row                                                                                                                                                      | `overview/Kpis.tsx` has rows of its own                                                                                       |
| `LineAreaChart`      | Its legend takes its height from the curves, and more of it on two lines ([cosmos#889](https://github.com/SckyzO/cosmos/issues/889))                                                      | `host/GpuChartCard.tsx` measures the legend and makes the chart higher by as much                                             |
| `ProgressBar`        | With `segments`, it has marks of one shape                                                                                                                                                | `overview/TileBar.tsx` draws the bars of the Overview's tiles                                                                 |
| `DonutChart`         | Its legend always shows, it writes a total in the hole, and it is made for 280 px                                                                                                         | `overview/TileRing.tsx` draws the rings of the Overview's tiles                                                               |
| `Sparkline`          | It draws one series, and the tile of the jobs has two                                                                                                                                     | `overview/TileCurves.tsx` draws both on one scale                                                                             |
| `OptionCard`         | Its drawing is 40 px high at most: no room for a large one ([cosmos#844](https://github.com/SckyzO/cosmos/issues/844))                                                                    | `profile/NewsSection.tsx` draws cards of its own; `overview/LookThumb.tsx` runs out of the slot                               |
| `OutcomeList`        | It draws every row, too many for 10,000 nodes: only `DataTable` draws the rows in view alone, with rows of one height, which would cut why a node failed                                  | `components/actions/OutcomeRows.tsx` cuts the list in blocks past 500 rows, and draws the ones near the view                  |
| `NotificationsPanel` | It cuts the title of a line, with no way to have it on two lines, so on a phone "Prometheus does not answer" loses its end                                                                | `app/Notifications.tsx` leaves it so: the mark and the badge tell an outage from a return, and a screen reader hears it whole |
| `Tooltip`            | A closed one is drawn by React all the same, so hundreds of tiles would draw hundreds for nothing                                                                                         | `RackTile.tsx`, `HostTiles.tsx` and `Dots.tsx` of `components/maps/` mount one only while it shows                            |
| `NodeGrid`           | It has no tile that stands for a whole rack                                                                                                                                               | `components/maps/RackTile.tsx` is a tile of its own, with a mark or a count                                                   |
| `NodeGrid`           | It has an element per node, too many for 10,000 nodes                                                                                                                                     | `components/maps/Dots.tsx` draws them on a canvas                                                                             |
| `Tabs.Panel`         | Without its tabs, it is a plain box that keeps the padding under them                                                                                                                     | `Hosts.tsx` draws the panel itself                                                                                            |
| `TagInput`           | It says nowhere that it refuses a text, nor a name of a paste, which leaves the field empty                                                                                               | `components/probes/WhereFields.tsx` reads the field after each event                                                          |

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
| `error` of `DataTable`, on Hosts and Groups                                   | It has no title, and "Could not read the groups" would be lost                                              |
