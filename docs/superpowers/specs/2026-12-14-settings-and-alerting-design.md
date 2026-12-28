# Settings, browser notifications, linked alerts, shortcuts, saved filters, a global time range

Date: 2026-12-14. Status: approved.

Mockups (local, git-ignored): `.superpowers/brainstorm/*/content/settings-layout.html` (layout A chosen) and `time-picker.html` (placement A chosen). They fix the structure and the content, not the pixels: the pages use Cosmos components.

## Why

The UI is still a demo on the simulator. Before the user guide, I want it to feel like a tool someone would keep open all day:

- a place for each person's preferences, and for the admin, a place that shows what a deployment configures;
- alerts that reach you when the tab is in the background, without forty notifications when a rack goes down;
- the alerts that go together, from one alert;
- a keyboard path through the alert list;
- filters you set up once;
- charts over the window you care about, not a fixed 15 or 30 minutes.

Most of it is item 1 of the ideas report (`.superpowers/sdd/2026-12-12-idees-bbui.md`, rows 2, 3, 5 and 6, after notificator), plus settings and the global time range. The order after this batch: the Zensical user guide, then the Overview card layout and phase 2.

It is a demo, so the batch is half real, half simulated. The rule: **what the browser can do is real; what needs a server is simulated and says so on screen.** Notifications, sound, linked alerts, shortcuts, saved filters and the chart windows are real. The data-source URLs and their connection test are simulated. Settings live in the browser, which a deployment would not do for the admin part; the page says that too.

## Goals

1. A Settings page: preferences for everyone, configuration for the admin.
2. Browser notifications and sound for new alerts, off by default, one per burst.
3. An alert detail panel on the Alerts page, with the alerts that share a rack, a group, a partition or the alert name.
4. Keyboard shortcuts on the alert list, between pages, and a help dialog; all single-key shortcuts can be turned off.
5. Saved filters on Alerts, Hosts and Logs.
6. One time range for Overview, Host and Logs, from 5 minutes to 7 days, with a pause.

## Non-goals

- Reordering or resizing the Overview cards (item 2) and real sources (item 4, phase 2): later.
- The user guide: right after this batch.
- Server-side settings, accounts, preferences shared between browsers.
- Absolute time ranges (a from/to calendar). Relative ranges only.
- InfiniBand switches as a linked-alert label: the model has none, and the simulator does not get one for this.
- An "acknowledge" on alerts: Alertmanager has none. Supervision's acknowledge stays on the host page.

## Anti-goals

- A notification or a sound nobody turned on. Both are off by default.
- Forty notifications for one rack.
- A control that does nothing without saying so. Every simulated control is labelled as simulated.
- Losing what users already stored. The appearance keeps its storage key, `bbui.appearance`.
- A shortcut that fires while the user types, or that takes a key from the Director (Shift + D, →, Page Down) or from a widget that uses arrows.
- A generated history that cannot be told from the measured one. A note on the chart says where it starts.

## Constraints

- Cosmos 0.12 components and tokens only. A gap goes to the README "Known limitations", not to CSS aimed at Cosmos internals.
- The simulator stays deterministic. No `Date.now`, `Math.random` or timers in `src/sim/` outside `index.ts`. The generated history is a pure function of the series and the time, seeded from the world seed.
- Data goes wire format, then `normalize/`, then the model. The range query answers a Prometheus `query_range` matrix, read by the existing metrics normalizer. The Director stays the one simulator-only API: anything only the demo has (the start of measured history, the result of a connection test) goes through it, never through `DataSource`.
- No dead code. Each Settings section ships in the PR of the feature it controls.
- Browser rules, checked in MDN:
  - The Notifications API exists only in secure contexts (HTTPS or localhost).
  - `Notification.requestPermission()` must run in a user gesture.
  - An `AudioContext` created outside a gesture starts suspended, and needs `resume()` in a gesture.
- WCAG 2.1.4: single-character shortcuts can be turned off.
- Every bug fix has a test that fails before it. End-to-end tests wait on page conditions, never on sleeps.

## Approaches

**Where preferences live.**
- Chosen: one preferences module. One typed, versioned record in `localStorage` under `bbui.preferences`, validated field by field on load (an invalid field falls back to its default, as `loadAppearance` does). A React context shares it. One place to read, validate and reset.
- The appearance keeps `bbui.appearance` and joins the same provider.
- The admin's configuration overrides go under `bbui.config` and are merged over `config.json` where the config is loaded.
- Rejected: one key and one loader per feature. Less coupling, but five copies of the validation and no single reset.

**How charts get hours or days.**
- Chosen: a range query on `DataSource`, after Prometheus `/api/v1/query_range`, the way `queryLogs` follows Loki. Charts ask with `start`, `end` and `step`. The simulator answers from its measured 5-second samples where it has them (30 minutes for the cluster series, 15 for a host) and from a generated history before that. In phase 2 the same call goes to Prometheus or Thanos.
- Rejected: carrying the range in the snapshot. It grows with the range, and in phase 2 it would ask Prometheus for 7 days every second.
- Rejected: per-minute averages from the start only. Real, but "6 hours" stays empty until the demo has run for 6 hours.

**Delivery.** One PR per goal, in the order of the goals. Shortcuts come after the detail panel, because Enter opens it. Each PR adds its own Settings section.

## Design

### 1. Settings

**Route and entry points.**
- Route `/settings`, page title "Settings", reached from the user menu and the command palette. The sidebar is unchanged (my call: it lists monitoring pages and tools).
- Two Cosmos `Tabs`: Preferences and Configuration. The tab is in the URL (`?tab=configuration`); the default is Preferences.
- Sections are cards, two columns from `lg`, one below.

**Preferences tab.** For everyone, saved in this browser, applied at once.
- Appearance: Cosmos `AppearanceSettings`, bound to the same state as the top bar's Customize panel. Both edit one value, saved under `bbui.appearance` as today.
- Times: Local or UTC, default Local.
  - Every displayed date or time goes through one helper that reads it: the bell, the Logs footer, the power chart axis, and the Cosmos `DateTime` and `LogViewer` uses, through their `timeZone` prop.
  - Relative times ("3 min ago") do not depend on it.
  - The chart axis labels follow the range from PR 6: `HH:MM:SS` up to 1 h, `HH:MM` for 6 and 24 h, weekday and `HH:MM` for 7 days.
- The later sections are added by their PRs: Notifications (2), Keyboard (4), Saved filters (5), Charts (6).

**Configuration tab.** Editable by the admin.
- A viewer or an operator sees an `EmptyState` built like `RequireOperator`: "Configuration needs the admin level", "Switch to the admin role from the user menu."
- An admin sees a warning banner: "Demo · Saved in this browser only. A real deployment reads `config.json`: download it when you are done."
- Real, because the UI already reads them from `config.json`: the cluster name, the Slurm partitions layout and its card limit, and the five links (Grafana, Explore, Alertmanager, Prometheus, Thanos). Links are validated as http or https, as `config.ts` does.
- Simulated: a "Data sources" card, labelled "phase 2", that shows what phase 2 will configure:
  - Prometheus API, Alertmanager API, Loki API, and the Supervision, Operation and Slurm (slurmrestd) endpoints, with defaults on `mg1` and the same validation.
  - Each has a Test button. The Director answers it with a latency drawn from the seed, and the row says "simulated".
  - The values are saved in this browser, apart from the config overrides. They stay out of `Config`, `config.json`, the downloaded file and the Docker image: nothing reads them before phase 2 (maintainer's decision).
- Buttons:
  - "Download config.json": the deployed config with the overrides applied, in the shape the image's template renders.
  - "Back to the deployed config": clears the overrides.
- The overrides apply in the config context. The whole UI sees them, in this browser only.

**Module.**
- `src/app/preferences.ts`: the record, its defaults, load and save (no throw on blocked or full storage).
- A provider and a hook (`usePreferences`, and a setter per slice).
- Version 1 holds `times`. Each later PR adds its slice with its defaults; a record without it gets the defaults.

### 2. Browser notifications and sound

**Settings section "Notifications".**
- Browser notifications, a switch, off by default.
  - Turning it on calls `requestPermission()` in the click.
  - The row shows the browser's answer: allowed, blocked by the browser, "needs HTTPS" (when `isSecureContext` is false), or not supported.
- Sound, a switch, off by default.
  - Turning it on creates or resumes the `AudioContext` in the click.
  - After a reload the context waits for the first click anywhere in the page; until then the row says "Sound starts after your first click on the page".
- From: Critical, or Warning and up. Default Critical.
- Group bursts, a switch, on by default.
- "Send a test": a sample notification and the sound, whatever the tab's visibility.

**What notifies.**
- An alert whose state is `firing`, at or above the chosen severity, and not notified before.
- Pending, silenced and inhibited alerts do not notify.
- Only alerts notify, never job results. That matches what a viewer already gets in the bell.

**When.**
- The browser notification goes out only when the tab is hidden (`document.visibilityState === 'hidden'`). When it is visible, the existing toast says it.
- The sound plays in both cases, when it is on.

**Bursts.**
- With grouping on, the first new alert opens a 10-second window, and one notification and one sound go out when it closes (my call: a fixed window is simple and testable with fake timers).
- The title names what the alerts share, tried in this order: rack, `fn_` group, `hw_` group, Slurm partition. Example: "40 alerts · rack r12".
- Without a common value it counts racks: "40 alerts on 3 racks".
- One alert gives its name and host.
- The body counts severities: "38 critical, 2 warning".
- With grouping off, every alert gets its own notification and sound.

**Memory.**
- An alert is remembered by its fingerprint and its start time, under `bbui.notified`, and pruned after 24 hours. A reload does not notify again.
- An alert that fires again later has a new start time, so it notifies.
- The alerts already firing when the page loads count as notified, as the toasts already do, so a first load gives no burst.
- After a reload or a Director reset, the simulator's alerts get new start times from the real clock, so the `rack` scenario notifies every time it is played.

**Click.** Focuses the window and opens the Alerts page. From PR 5 it opens the page filtered on the burst.

**Sound.**
- Generated with Web Audio, no file.
- Critical: two short high tones. Warning: one lower tone. A burst plays the tone of its worst severity.

**Placement.**
- A hook mounted in the shell next to the bell.
- The burst grouping and the title are pure functions with their own tests.
- The Director's `rack` scenario is the demo of a burst.

### 3. Alert detail and linked alerts

**Opening it.**
- A click on an alert row, or Enter on a focused row, opens a Cosmos `Drawer` on the right.
- The alert is in the URL (`?alert=<fingerprint>`), so a reload or a shared link reopens it (my call).
- Closing the drawer gives focus back to the row.

**Content.**
- Header: alert name and host, severity and state badges, the summary, and "since" as a date (Times preference) and as a relative time.
- Labels, from the alert and the host: alertname, severity, host, rack, `fn_` group, `hw_` group, `os_` group, partitions.
- Actions, operator only, the same calls as the row buttons: silence this alert 2 h, silence the host 2 h. Then links: the host page, and the alert in Alertmanager.
- A viewer gets the drawer without actions or host link, as the list does today.

**Related alerts.**
- Sections by shared label, each with its count:
  - same rack;
  - same `fn_` group;
  - same `hw_` group;
  - same partition;
  - same alert on other hosts.
- An empty section is left out.
- A label carried by 90 % or more of the firing alerts is left out: it says nothing.
- Each section lists up to 5 alerts; a click opens that alert in the same drawer. From PR 5, "Show all" opens the Alerts page filtered on that label.
- `relatedAlerts(alert, alerts, hostsByName)` is a pure function with its own tests.

**An alert that is gone.** When `?alert=` names an alert that no longer exists, or the open alert resolves, the drawer shows "This alert is no longer active" and a Close button. A Director reset hits this often.

### 4. Keyboard shortcuts

**Settings section "Keyboard".**
- "Single-key shortcuts", a switch, on by default. Off disables every shortcut below; Ctrl + K (the palette) and the Director keys stay.
- A short list, and "Show all".

**Help dialog.** `?`, "Show all" or the palette open a "Keyboard shortcuts" dialog that lists every shortcut with Cosmos `Kbd`.

**Alert list.**
- `j` / `k`: next or previous visible row, across groups. Collapsed groups are skipped.
- Enter: opens the detail.
- `s`: silences the alert 2 h. `Shift + S`: silences the host 2 h. Both are operator only, and do what the row buttons do.
- `x`: collapses or expands the focused row's group.

**List pages.** `/` focuses the filter on Alerts, Hosts and Logs.

**Navigation.**
- `g` then, within 1.5 s: `o` Overview, `a` Alerts, `h` Hosts, `s` Slurm, `l` Logs.
- Pages a viewer cannot open are ignored, as the palette does.

**Guards.**
- The Director keys' rules: nothing while typing in a field or with Ctrl, Meta or Alt held.
- `j` / `k` stay with a composite widget.
- An event already handled is left alone.
- The typing and widget checks of `useDirectorKeys` move to a shared module, and both hooks use it.

### 5. Saved filters

**Filters in the URL first.**
- Alerts: severities, state and the search.
- Logs: host, group, unit, levels, the text, and the range.
- Hosts: the states, as today, and the table search, through `DataTable`'s controlled `searchValue` and `onSearchChange`.
- Default values stay out of the URL. Logs' pause is not a filter.
- Logs' range is the `range` parameter, with today's values. PR 6 keeps that name, adds `30m` and shares it between pages. Opening a saved Logs filter sets the range, which becomes the session's range.

**A saved filter.**
- `{ id, page: 'alerts' | 'hosts' | 'logs', name, search, createdAt }`. `search` is the query string; the Logs range in it stays relative ("last hour").
- Stored in the preferences, at most 50 per page (my call; the 51st asks to delete one).

**Where.**
- A "Save filter" button on each page opens a small dialog for the name, prefilled from the filters.
- A "Saved" menu on the page lists that page's filters.
- A "Saved filters" group in the palette.
- The Settings section lists them all, with Open and Delete.

**Follow-ups in this PR.**
- The burst notification opens the Alerts page filtered on the burst.
- The detail's "Show all" opens the Alerts page filtered on its label.

### 6. Global time range

**Ranges.**
- 5 min, 15 min, 30 min, 1 h, 6 h, 24 h, 7 days: Logs' current list plus 30 min, so Logs loses nothing.
- Settings section "Charts": "Default range", 30 min unless changed (my call, the window of the measured cluster history).
- Host metrics and Logs, which open at 15 min today, open at the default.

**Placement.**
- Top right of the page header on Overview, Host and Logs, where Logs has its own today. It replaces Logs' control.
- One value: changing it on one page carries to the others.
- The URL keeps it (`?range=6h`). Without the parameter, a page takes the last range picked in the session, then the default.

**Pause.**
- A Pause / Resume button next to the range freezes `end` for the charts of the page, and on Logs stops the tail as today.
- The pause belongs to the page: it does not carry to other pages, and it lifts when you leave the page (maintainer's decision). Only the range is shared.

**What follows the range.**
- The Overview power chart and every Host metric card.
- The KPI sparklines keep their 7-minute "right now" trend, from the snapshot.

**Data.**
- `DataSource.queryRange(q)` with `q = { metric, host?, start, end, stepMs }`.
  - It answers the Prometheus matrix, normalized by `normalize/metrics.ts`.
  - `metric` names a series that follows the range: the cluster power and the host metric keys.
  - The CPU allocation and the powered-on count stay in the snapshot, for the KPI sparklines.
  - The Host metric cards read `queryRange` only, at every range. If `HostDetail.metrics` then has no reader left, it goes.
- Step: the smallest multiple of 5 s that keeps the range at 360 points or fewer. That gives 5 s for 30 min, 1 min for 6 h and 4 min for 24 h.
- While not paused, a chart asks again every `max(pace, step)`. The pace is the source's, for each metric: 5 s in the demo; on a live site 15 s, or 1 min for the power of a host and of the cluster, which comes from the BMCs (#419).

**Generated history.**
- Before the samples the world holds, the simulator computes each point from the series and the bucket time with a hash-seeded generator: a daily shape plus noise, on the series' own scale.
- The last generated minutes blend into the oldest sample of the series' own buffer (30 minutes back for the cluster, 15 for a host), so there is no step.
- The boundary is the start of the run: the page load, or the last Director reset. The 30 minutes `backfillMetrics` writes at `createWorld` are generated too, so they fall before it.
- Nothing is stored beyond a small cache.
- Scenario events exist only in the measured part.

**The note.**
- The Director exposes the start of the run.
- When the range reaches before it, the chart shows a small info mark with the tooltip "Before HH:MM: generated history (demo)".
- Without the Director (phase 2), no note.

## Delivery and tests

| PR | Content | Tests that pin it |
|---|---|---|
| 1 | Settings page, preferences module, Times, Configuration tab, simulated data sources, config download | Preferences load with corrupt and partial records; overrides merge; the non-admin state; Times applied to a sample of each format; an e2e test editing a link that the "Open in…" toast then shows |
| 2 | Notifications and sound | Burst grouping and titles; threshold and states; hidden versus visible tab; 24-hour memory; permission states, with a fake `Notification`; the Director `rack` scenario giving one notification |
| 3 | Detail drawer, related alerts | `relatedAlerts`, including the 90 % rule; drawer content per role; `?alert=` reopening; focus back to the row |
| 4 | Shortcuts and help dialog | Each key; guards (typing, modifiers, widgets, Director keys); the off switch; `g` + letter timing, with fake timers; viewer-only pages ignored |
| 5 | URL filters, saved filters | Round trip of each page's filters through the URL; save, open and delete; the 50 limit; the palette group |
| 6 | Time range, `queryRange`, generated history | Step choice; the seam between generated and measured values; determinism (same answer twice); the range carried between pages; a pause that stays on its page; the note only with the Director |

Every PR updates the README where it lists what the UI does, and adds any Cosmos gap to "Known limitations".

## Left to the builder

- File layout inside `src/app/` and `src/pages/`, the names of hooks and components.
- The exact tones of the sounds, and the exact daily shape and noise of the generated history, within "plausible on the series' scale".
- How the Settings sections lay out at each breakpoint, within two columns from `lg`.
- Copy not fixed above, in the UI's existing tone.
