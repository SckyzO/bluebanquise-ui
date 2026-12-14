# Settings and alerting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the six goals of the spec as six pull requests: a Settings page, browser notifications and sound, an alert detail with linked alerts, keyboard shortcuts, saved filters, and a global time range.

**Architecture:**
- One preferences module (`bbui.preferences`) behind a React provider, which also holds the appearance and the admin's config overrides. Each feature adds its slice and its Settings section in its own PR.
- Pure functions carry the logic (burst grouping, related alerts, URL codecs, the generated history), each with unit tests. Hooks and components wire them.
- The time range adds `DataSource.queryRange`, a Prometheus `query_range` answered by the simulator through serialize and `normalize/`.

**Tech Stack:** React 19, react-router 7, TypeScript, Vite, Tailwind 4, Cosmos 0.12 (`@sckyzo/cosmos-react`, `@sckyzo/cosmos-charts`), Vitest with Testing Library, Playwright. Everything runs in Docker through `make` and `./devctl`.

**Spec:** `docs/superpowers/specs/2026-12-14-settings-and-alerting-design.md`. Read it before any task. It holds the copy, the defaults and the reasons this plan does not repeat.

## Global Constraints

**Libraries and data flow**
- Cosmos 0.12 components and tokens only. No CSS aimed at Cosmos internals. A gap goes to the README "Known limitations".
- The simulator stays deterministic. No `Date.now`, `Math.random`, `setTimeout` or `setInterval` in `src/sim/` outside `index.ts`. Randomness comes from `mulberry32` or a hash of the inputs.
- Data goes wire format, then `normalize/`, then the model. The UI never reads simulator internals. The Director (`useDirector()`, null outside the demo) is the only simulator-only API.

**Code rules**
- No dead code. Each Settings section ships with the feature it controls.
- Storage keys, exactly:
  - `bbui.preferences`: the record, `version: 1`;
  - `bbui.appearance`: unchanged;
  - `bbui.config`: the admin overrides;
  - `bbui.sources`: the simulated data sources;
  - `bbui.notified`: the notification memory.
- Reading or writing storage never throws: a blocked or full storage costs persistence, not the UI (the `appearance.ts` pattern).

**Browser rules (MDN)**
- Notifications exist only in secure contexts.
- `Notification.requestPermission()` runs inside a click.
- An `AudioContext` is created or resumed inside a gesture.

**Behaviour**
- WCAG 2.1.4: one switch turns off every single-key shortcut.
- The Director keys (Shift + D, →, Page Down) and Ctrl + K keep working with shortcuts on or off.

**Tests**
- A bug fix comes with a test that fails before it.
- Vitest's timeout is 5 s; give long simulations an explicit timeout.
- End-to-end tests wait on page conditions, never on sleeps.

**Commands**
- Before every commit: `make check`.
- One test file: `./devctl run pnpm vitest run <file>`.
- One end-to-end test on the dev server: `DEV_PORT=0 docker compose run --rm playwright node_modules/.bin/playwright test <spec> -g "<name>" --reporter=line`, then `docker compose --profile e2e down`.
  - That service writes a root-owned `test-results/`. Clean it with `docker run --rm -u 0 --entrypoint sh -v "$PWD/test-results:/t" bluebanquise-ui:latest -c 'rm -rf /t/* /t/.last-run.json'`.

**Commits and pull requests**
- Conventional commits, in English, in the maintainer's voice, with no tool attribution and no trailer.
- One branch per PR, from `main`. Push, pull requests and merges only with the maintainer's go-ahead.
- Squash merges keep `type(scope): subject (#N)` and the commit body.

**UI copy, exactly as the spec gives it**
- "Configuration needs the admin level" / "Switch to the admin role from the user menu."
- "Demo · Saved in this browser only. A real deployment reads `config.json`: download it when you are done."
- "Download config.json", "Back to the deployed config".
- "Sound starts after your first click on the page".
- "This alert is no longer active".
- "Before HH:MM: generated history (demo)".

## Review Focus

1. **Blocked or full storage** (private mode, quota): every new key's load and save. The page keeps working with defaults and no error reaches the console. Pinned in Tasks 1, 3 and 5.
2. **Invalid URL parameters** (`?tab=nope`, `?alert=unknown`, `?severity=bogus`, `?range=3w`): each falls back to its default without a crash. Pinned in Tasks 4, 9, 12 and 15.
3. **A role switch while something role-bound is open**: switching to viewer with the alert drawer open removes its actions at once; switching away from admin on the Configuration tab shows the lock. Pinned in Tasks 4 and 9.
4. **The tab's visibility changing during a burst window**: the browser notification goes out only if the tab is hidden when the window closes. Two open tabs give one system notification, because both use the same `tag`. Pinned in Task 6.
5. **A saved filter name already used on the same page**: the dialog refuses it with "This name is already used", and the existing filter is untouched. Pinned in Task 13.

---

## PR 1: Settings (branch `feat/settings`)

### Task 1: Preferences module and provider

**Files:**
- Create: `src/app/preferences.ts`, `src/app/preferences.test.ts`, `src/app/PreferencesProvider.tsx`, `src/app/PreferencesProvider.test.tsx`
- Modify: `src/app/App.tsx` (mount the provider inside `RoleProvider`), `src/app/Shell.tsx:91-106` (the appearance state moves to the provider)

**Interfaces:**
- Produces:
  - `export type TimeZonePref = 'local' | 'utc'`
  - `export interface Preferences { version: 1; times: TimeZonePref }`. Later tasks add slices.
  - `export const DEFAULT_PREFERENCES: Preferences` (`times: 'local'`)
  - `loadPreferences(): Preferences` and `savePreferences(p: Preferences): void`
  - `PreferencesProvider({ children })`
  - `usePreferences(): { preferences: Preferences; setPreference<K extends Exclude<keyof Preferences, 'version'>>(key: K, value: Preferences[K]): void; appearance: CustomizerValue; setAppearance(v: CustomizerValue): void }`
  - `PreferencesContext`, exported for tests as `RoleContext` is.
  - Outside a provider, `usePreferences()` reads the defaults, and its setters throw `'usePreferences setters need a PreferencesProvider'`. Existing page tests keep rendering without a provider.

- [ ] **Step 1: Write the failing tests** in `preferences.test.ts`:
  - `loads the defaults when nothing is stored`
  - `keeps each valid field and defaults each invalid one`: stored `{version:1,times:'mars'}` gives `times: 'local'`
  - `loads the defaults from corrupt JSON`
  - `loads the defaults when localStorage.getItem throws`
  - `does not throw when localStorage.setItem throws`
  - `ignores unknown fields and a wrong version`: `{version:7,times:'utc'}` gives `times: 'utc'` (fields are read one by one; the version is rewritten as 1)
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/app/preferences.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `preferences.ts`, with field-by-field validation as `loadAppearance` does.
- [ ] **Step 4: Write the failing tests** in `PreferencesProvider.test.tsx`:
  - `setPreference saves and re-renders readers`
  - `setAppearance applies and saves under bbui.appearance`: spy on `applyAppearance`; the stored JSON equals the value
  - `a reader outside the provider gets the defaults`
- [ ] **Step 5: Implement the provider.** Move the Shell's appearance state, its `applyAppearance`/`saveAppearance` effect and its `watchSystemTheme` effect into the provider. The Shell reads `appearance` and `setAppearance` from `usePreferences()`. The Customizer keeps working unchanged.
- [ ] **Step 6: Run** both test files, then `make check`. Expected: PASS, with no change in the other suites.
- [ ] **Step 7: Commit** `feat(settings): keep the preferences in one module`

### Task 2: One time helper, Local or UTC

**Files:**
- Create: `src/app/time.ts`, `src/app/time.test.ts`
- Modify:
  - `src/app/Notifications.tsx:11` (`clock`);
  - `src/pages/Logs.tsx:31` (`clock`), and its `LogViewer` (`timeZone` prop);
  - `src/pages/overview/PowerChart.tsx:9` (`clock`);
  - every `<DateTime` (`src/components/Console.tsx`, `src/pages/host/HostTabs.tsx`; grep for more).

**Interfaces:**
- Consumes: `usePreferences().preferences.times` (Task 1).
- Produces:
  - `timeZoneOf(times: TimeZonePref): string | undefined`: `'UTC'` for utc, `undefined` (the browser's zone) for local.
  - `useTimeZone(): string | undefined`
  - `formatClock(t: number, timeZone: string | undefined): string`: `en-GB`, `timeStyle: 'medium'`, as today.

- [ ] **Step 1: Write the failing tests** in `time.test.ts`:
  - `formatClock(Date.UTC(2026,11,14,8,5,9), 'UTC')` is `'08:05:09'`
  - `timeZoneOf('local')` is `undefined`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** `time.ts`, then replace each module-level `clock` with `formatClock(t, useTimeZone())`. Pass `timeZone={useTimeZone()}` to each `DateTime` and to `LogViewer`.
- [ ] **Step 4: Add a test to `src/app/Notifications.test.tsx`:** `shows the times in UTC when the preference says so`. Render inside a `PreferencesContext` value with `times: 'utc'`, then check that a notification time equals `formatClock(n.ts, 'UTC')`.
- [ ] **Step 5: Run** `make check`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(settings): show times in the local zone or in UTC`

### Task 3: Config overrides, config file, simulated sources

**Files:**
- Create: `src/app/configOverrides.ts`, `src/app/configOverrides.test.ts`, `src/app/ConfigOverridesProvider.tsx`, `src/app/sources.ts`, `src/app/sources.test.ts`
- Modify:
  - `src/config.ts`: export `validate` as `validateConfig(parsed: unknown): LoadedConfig`, behaviour unchanged;
  - `src/app/App.tsx`: `ConfigOverridesProvider` gives `ConfigContext` its value;
  - `src/sim/director.ts` and `src/sim/director.test.ts`.

**Interfaces:**
- Consumes: `Config` and `LoadedConfig` from `src/config.ts`.
- Produces:
  - `type ConfigOverrides = { clusterName?: string; links?: Partial<Config['links']>; slurm?: Partial<Config['slurm']> }`
  - `loadOverrides(): ConfigOverrides`, `saveOverrides(o: ConfigOverrides): void`, `clearOverrides(): void`, all under `bbui.config`.
  - `applyOverrides(config: Config, o: ConfigOverrides): Config`. It runs `validateConfig` on the merged object; an invalid override field keeps the deployed value.
  - `configFile(config: Config): string`: JSON in the shape of `docker/config.json.template`, with `partitionsCardsMax` as a string.
  - `useConfigOverrides(): { deployed: Config; overrides: ConfigOverrides; setOverrides(o: ConfigOverrides): void; clear(): void }`
  - `SOURCES: readonly { key: SourceKey; label: string; defaultUrl: string }[]`, in this order:
    - `prometheus` "Prometheus API" `http://mg1:9090`
    - `alertmanager` "Alertmanager API" `http://mg1:9093`
    - `loki` "Loki API" `http://mg1:3100`
    - `supervision` "Supervision pack" `http://mg1/webui/supervision`
    - `operation` "Operation pack" `http://mg1/webui/operation`
    - `slurm` "Slurm (slurmrestd)" `http://mg1:6820`
  - `loadSources(): Record<SourceKey, string>` and `saveSources(s: Record<SourceKey, string>): void`, under `bbui.sources`. An invalid URL keeps the default.
  - `Director.testSource(key: string): { latencyMs: number }`: an integer from 5 to 40, a pure hash of the world seed and `key`.

- [ ] **Step 1: Write the failing tests:**
  - `configOverrides.test.ts`:
    - `an override replaces the deployed value`
    - `an invalid override keeps the deployed value`: `links.grafana: 'ftp://x'`
    - `configFile round-trips through validateConfig with no warning`
    - `loadOverrides survives a throwing localStorage`
  - `sources.test.ts`:
    - `defaults when nothing is stored`
    - `keeps a stored valid URL and drops an invalid one`
  - `director.test.ts`:
    - `testSource is the same twice and between 5 and 40 ms`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the modules and the provider. `ConfigContext` gets `{ config: applyOverrides(loaded.config, overrides), warning: loaded.warning }`.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(settings): let the admin override the config in this browser`

### Task 4: The Settings page

**Files:**
- Create: `src/pages/Settings.tsx`, `src/pages/Settings.test.tsx`, `src/pages/settings/PreferencesTab.tsx`, `src/pages/settings/ConfigurationTab.tsx`, `tests/e2e/settings.spec.ts`
- Modify:
  - `src/app/routes.tsx`: `{ path: 'settings', element: <Settings />, handle: titled('Settings') }`;
  - `src/app/Shell.tsx`: a "Settings" `UserMenu.Item` with the lucide `Settings` icon, which navigates to `/settings`;
  - `src/app/Palette.tsx`: a "Settings" item. It is not added to `PAGES`, because the sidebar stays unchanged;
  - `README.md`: the feature list.

**Interfaces:**
- Consumes: `usePreferences` (Task 1), `useTimeZone` (Task 2), `useConfigOverrides`, `SOURCES`/`loadSources`/`saveSources`, `useDirector()?.testSource` (Task 3).
- Produces: `SettingsSection({ title, hint, children })`, exported from `Settings.tsx` so later tasks can add sections. Each section is a Cosmos `SectionCard`. The tabs come from the `tab` search parameter, `preferences` or `configuration`. Anything else, missing included, shows Preferences.

- [ ] **Step 1: Write the failing tests** in `Settings.test.tsx`:
  - `opens on Preferences, and on Configuration with ?tab=configuration`
  - `falls back to Preferences for ?tab=nope`
  - `Appearance edits the same value as the Customizer`
  - `Times switches the zone`
  - `a viewer and an operator see the admin lock on Configuration`: check both copy strings
  - `switching from admin to viewer on Configuration shows the lock` (Review Focus 3)
  - `an admin edits the cluster name and the sidebar shows it`
  - `Back to the deployed config clears the overrides`
  - `Download config.json produces the merged config`: spy on `URL.createObjectURL`
  - `a source Test shows the simulated latency`
  - `the data sources card says phase 2 and simulated`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement the page.**
  - Preferences tab: Appearance (Cosmos `AppearanceSettings` on `appearance` and `setAppearance`) and Times (a `SegmentedControl` with Local and UTC).
  - Configuration tab, following spec §1:
    - non-admin: an `EmptyState` built like `RequireOperator`;
    - admin: the banner (`AlertBanner intent="warning"`), then the Cluster, Slurm, Links and Data sources cards, then the two buttons.
- [ ] **Step 4: Write the e2e test** in `tests/e2e/settings.spec.ts`: `an admin's Grafana link reaches the Open in Grafana toast`.
  - As admin, set the Grafana link to `http://grafana.example:3000/d/x/node`.
  - Open `/hosts/c017` and click "Open in Grafana".
  - Expect a toast containing `Would open http://grafana.example:3000/d/x/node?var-host=c017`.
- [ ] **Step 5: Run** `make check`, then that e2e test. Expected: PASS.
- [ ] **Step 6: Commit** `feat(settings): add the Settings page`. The PR ends here: push and merge with the maintainer's go-ahead.

## PR 2: Browser notifications and sound (branch `feat/notifications`)

### Task 5: Burst logic and the notification memory

**Files:**
- Create: `src/app/notify/burst.ts`, `src/app/notify/burst.test.ts`, `src/app/notify/memory.ts`, `src/app/notify/memory.test.ts`
- Modify:
  - `src/data/model.ts`: `Host` gains `hw: string` and `os: string`;
  - `src/data/normalize/index.ts`: set them from the inventory;
  - fixtures that build a `Host` by hand. The type check lists them.

**Interfaces:**
- Produces:
  - `type NotifyFrom = 'critical' | 'warning'`
  - `notifiable(a: Alert, from: NotifyFrom): boolean`: `state === 'firing'`, and a critical severity, or warning when `from` is `'warning'`.
  - `notifiedKey(a: Alert): string`, which returns `` `${a.fp}@${a.since}` ``.
  - `interface Burst { title: string; body: string; worst: 'critical' | 'warning'; tag: string; label: { name: 'rack' | 'group' | 'hw' | 'partition'; value: string } | null }`
  - `describeBurst(alerts: Alert[], hosts: ReadonlyMap<string, Host>): Burst`
  - `loadNotified(now: number): Set<string>`: it prunes entries older than 24 h. `rememberNotified(keys: string[], now: number): void`. Both work under `bbui.notified` and never throw.

- [ ] **Step 1: Write the failing tests** in `burst.test.ts`. Build the alerts by hand.
  - `notifiable`:
    - `a firing critical notifies from critical`
    - `a warning notifies only from warning`
    - `pending, silenced and inhibited never notify`
  - `describeBurst`:
    - `40 alerts on rack r12 give "40 alerts · rack r12"`
    - `no shared rack but a shared group gives "N alerts · group fn_compute"`
    - `the order is rack, group, hw, partition`
    - `nothing shared counts racks: "40 alerts on 3 racks"`
    - `one alert gives "<name> · <host>"`
    - `the body counts severities: "38 critical, 2 warning"`
    - `worst is critical when one is`
    - `tag is stable for the same alerts in any order`
- [ ] **Step 2: Write the failing tests** in `memory.test.ts`:
  - `remembers keys across loads`
  - `prunes after 24 h`
  - `survives a throwing localStorage` (Review Focus 1)
  - `a re-fired alert has a new key`
- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement** them, and add `hw` and `os` to `Host` in normalize. Extend the normalize test that checks host fields.
- [ ] **Step 5: Run** `make check`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(notifications): group a burst of alerts into one message`

### Task 6: The notifier hook and the sound

**Files:**
- Create: `src/app/notify/sound.ts`, `src/app/notify/useAlertNotifier.ts`, `src/app/notify/useAlertNotifier.test.tsx`
- Modify:
  - `src/app/preferences.ts`: a `notifications` slice;
  - `src/app/Shell.tsx`: mount the hook next to `<Notifications />`.

**Interfaces:**
- Consumes: Task 5's functions, and `usePreferences`.
- Produces:
  - The slice `notifications: { browser: boolean; sound: boolean; from: NotifyFrom; group: boolean }`. Defaults: `false`, `false`, `'critical'`, `true`.
  - `unlockSound(): void`: creates or resumes the shared `AudioContext`; called in gestures.
  - `soundState(): 'running' | 'suspended' | 'unsupported'`
  - `playAlertSound(worst: 'critical' | 'warning'): void`: critical is two short high tones, warning one lower tone. No file.
  - `notificationSupport(): 'granted' | 'denied' | 'default' | 'needs-https' | 'unsupported'`: `needs-https` when `!window.isSecureContext`.
  - `useAlertNotifier(): void`.
    - It reads `snapshot.alerts` and `snapshot.hosts`.
    - It seeds the notified set with the alerts present at mount.
    - With `group` on, the first new notifiable alert opens a 10 000 ms window; when it closes, one burst is sent. With `group` off, each alert is sent at once.
    - A burst goes to `new Notification(title, { body, tag })` only when `document.visibilityState === 'hidden'` at that moment and permission is `granted`. A click calls `window.focus()` and navigates to `/alerts`.
    - The sound plays when `sound` is on, whatever the visibility.
    - The timers are cleared on unmount.
    - Nothing runs when both switches are off.

- [ ] **Step 1: Write the failing tests** in `useAlertNotifier.test.tsx`. Use fake timers, a fake `Notification` class on `globalThis`, `sound.ts` mocked, and a simulator source driven to add alerts.
  - `alerts present at mount notify nothing`
  - `new alerts within 10 s give one notification when the window closes`
  - `with group off each alert notifies at once`
  - `a visible tab gets the sound but no notification`
  - `a tab that turns visible before the window closes gets no notification` (Review Focus 4)
  - `the notification carries the burst tag` (Review Focus 4)
  - `below the threshold nothing happens`
  - `an alert already in bbui.notified does not notify again`
  - `a click focuses the window and opens /alerts`
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** `sound.ts` and the hook. Add a document-level `pointerdown` listener that calls `unlockSound()` once.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(notifications): notify a hidden tab of new alerts, with a sound`

### Task 7: The Notifications section of Settings

**Files:**
- Create: `src/pages/settings/NotificationsSection.tsx`
- Modify: `src/pages/settings/PreferencesTab.tsx`, `src/pages/Settings.test.tsx`, `tests/e2e/settings.spec.ts`, `README.md`

**Interfaces:**
- Consumes: the `notifications` slice, `notificationSupport`, `unlockSound`, `soundState`, `playAlertSound` (Task 6), `SettingsSection` (Task 4).

- [ ] **Step 1: Write the failing tests** in `Settings.test.tsx`:
  - `turning browser notifications on asks permission in the click`
  - `the row says blocked, needs HTTPS or not supported`: one case each, with `Notification` and `isSecureContext` stubbed
  - `turning sound on unlocks the sound`
  - `a suspended sound says "Sound starts after your first click on the page"`
  - `From and Group bursts save`
  - `Send a test sends a notification and plays the sound`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement the section**, with the layout and copy of spec §2.
- [ ] **Step 4: Write the e2e test** in `tests/e2e/settings.spec.ts`: `the rack scenario gives one notification in a hidden tab`.
  - Grant `notifications` in the browser context.
  - Install an init script that records `new Notification` calls and forces `document.visibilityState` to `hidden`.
  - Turn browser notifications on, open the Director, and run the `rack` scenario's steps.
  - Wait until exactly one notification is recorded, then check that its title contains `rack`.
- [ ] **Step 5: Run** `make check`, then the e2e test. Expected: PASS.
- [ ] **Step 6: Commit** `feat(notifications): add the Notifications settings`. The PR ends here.

## PR 3: Alert detail and linked alerts (branch `feat/alert-detail`)

### Task 8: Related alerts

**Files:**
- Create: `src/pages/alerts/related.ts`, `src/pages/alerts/related.test.ts`

**Interfaces:**
- Consumes: `Host.hw` (Task 5).
- Produces:
  - `type RelatedLabel = 'rack' | 'group' | 'hw' | 'partition' | 'name'`
  - `interface RelatedSection { label: RelatedLabel; value: string; alerts: Alert[]; total: number }`. `alerts` holds the first 5, newest first; `total` counts them all.
  - `relatedAlerts(alert: Alert, alerts: Alert[], hosts: ReadonlyMap<string, Host>): RelatedSection[]`. Sections come in label order and empty ones are left out. The alert itself is never listed. A value carried by at least 90 % of the firing alerts is skipped; the `name` section groups the same `alert.name` on other hosts.

- [ ] **Step 1: Write the failing tests:**
  - `lists the same rack, group, hw, partition and name, in that order`
  - `leaves out empty sections and the alert itself`
  - `skips a value carried by 90 % of the firing alerts`
  - `keeps 5 and counts all`
  - `an alert with no host has only the name section`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** `related.ts`.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(alerts): find the alerts that share a label`

### Task 9: The alert detail drawer

**Files:**
- Create: `src/pages/alerts/AlertDetail.tsx`
- Modify:
  - `src/pages/alerts/AlertGroups.tsx`: a row opens the drawer; each row's main area becomes a button with `aria-label` `` `${a.name} on ${a.host ?? 'all hosts'}` ``;
  - `src/pages/Alerts.tsx`: the `alert` search parameter;
  - `src/pages/Alerts.test.tsx`, `tests/e2e/roles.spec.ts`, `README.md`.

**Interfaces:**
- Consumes: `relatedAlerts` (Task 8), `useAlertActions`, `alertmanagerUrl`, `useTimeZone`.
- Produces: `AlertDetail({ fp, onClose, onOpen }: { fp: string; onClose(): void; onOpen(fp: string): void })`, a Cosmos `Drawer` on the right with the content of spec §3.

- [ ] **Step 1: Write the failing tests** in `Alerts.test.tsx`:
  - `a row click opens the drawer and puts ?alert=<fp> in the URL`
  - `?alert=<fp> opens it on load`
  - `?alert=unknown shows "This alert is no longer active" and Close` (Review Focus 2)
  - `an open alert that resolves shows the same state`
  - `the drawer lists labels and related sections; a related alert opens in the same drawer`
  - `an operator gets the silence actions and the host link; a viewer gets neither`
  - `switching to viewer with the drawer open removes the actions` (Review Focus 3)
  - `closing gives the focus back to the row`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the drawer and the wiring.
- [ ] **Step 4: Write the e2e test** in `tests/e2e/roles.spec.ts`: `a viewer opens an alert's detail without actions`.
- [ ] **Step 5: Run** `make check`, then that e2e test. Expected: PASS.
- [ ] **Step 6: Commit** `feat(alerts): open an alert in a detail panel with its related alerts`. The PR ends here.

## PR 4: Keyboard shortcuts (branch `feat/shortcuts`)

### Task 10: The shortcut layer, global keys, help, Keyboard settings

**Files:**
- Create: `src/app/keys.ts` (moved checks), `src/app/shortcuts.ts`, `src/app/shortcuts.test.tsx`, `src/app/ShortcutsHelp.tsx`, `src/pages/settings/KeyboardSection.tsx`
- Modify:
  - `src/app/useDirectorKeys.ts`: import `isTyping` and `inWidget` from `keys.ts`;
  - `src/app/preferences.ts`: a `keyboard` slice;
  - `src/app/Shell.tsx`, `src/app/Palette.tsx`: a "Keyboard shortcuts" item;
  - the filter inputs of `src/pages/alerts/AlertFilters.tsx`, `src/pages/Hosts.tsx` and `src/pages/logs/LogFilters.tsx`: each gets `data-shortcut-filter`.

**Interfaces:**
- Produces:
  - `isTyping(target)` and `inWidget(target)`, behaviour unchanged.
  - The slice `keyboard: { single: boolean }`, default `true`.
  - `useShortcut(key: string, handler: (e: KeyboardEvent) => void, opts?: { shift?: boolean; enabled?: boolean; allowInWidget?: boolean }): void`.
    - It does nothing when `keyboard.single` is false, when `isTyping`, when Ctrl, Meta or Alt is held, when `e.defaultPrevented`, or (unless `allowInWidget`) when `inWidget`.
  - `useGlobalShortcuts(): void`, mounted in the Shell:
    - `?` opens `ShortcutsHelp`;
    - `/` focuses the first `[data-shortcut-filter]` on the page;
    - `g` then, within 1 500 ms, `o`, `a`, `h`, `s` or `l` navigates. A viewer's `s` and `l` do nothing, following `PAGES[].operatorOnly`.
  - `ShortcutsHelp({ open, onOpenChange })`: a Cosmos `Modal` listing every shortcut with `Kbd`.

- [ ] **Step 1: Write the failing tests** in `shortcuts.test.tsx`:
  - `? opens the help`
  - `/ focuses the page filter`
  - `g then a opens /alerts; g then a after 1.5 s does nothing`: fake timers
  - `g then s does nothing for a viewer`
  - `nothing fires while typing in an input, or with Ctrl held`
  - `the Keyboard switch off disables ? / g, and Shift + D still toggles the Director`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the modules, the help dialog and the Keyboard section: the switch, a short list, and "Show all".
- [ ] **Step 4: Run** `make check`. Expected: PASS, the Director key tests included.
- [ ] **Step 5: Commit** `feat(shortcuts): add page navigation, filter focus and a help dialog`

### Task 11: Alert list keys

**Files:**
- Modify: `src/pages/alerts/AlertGroups.tsx`, `src/pages/Alerts.tsx`, `src/pages/Alerts.test.tsx`, `tests/e2e/smoke.spec.ts`, `README.md`

**Interfaces:**
- Consumes: `useShortcut` (Task 10), the row buttons and the drawer (Task 9), `useAlertActions`.
- Produces: roving focus over the visible row buttons.
  - `j` and `k` move it; collapsed groups are skipped.
  - Enter opens the detail.
  - `s` silences the focused alert, and Shift + S its host. Both are operator only, through the same calls as the row buttons.
  - `x` toggles the focused row's group.

- [ ] **Step 1: Write the failing tests** in `Alerts.test.tsx`:
  - `j and k move between rows across groups`
  - `j skips a collapsed group`
  - `Enter opens the detail of the focused row`
  - `s silences the focused alert, Shift + S its host, for an operator`
  - `s does nothing for a viewer`
  - `x folds and unfolds the focused row's group`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Write the e2e test** in `tests/e2e/smoke.spec.ts`: `the keyboard alone opens and silences an alert`.
- [ ] **Step 5: Run** `make check`, then that e2e test. Expected: PASS.
- [ ] **Step 6: Commit** `feat(shortcuts): move through the alert list with j and k`. The PR ends here.

## PR 5: Saved filters (branch `feat/saved-filters`)

### Task 12: Filters in the URL

**Files:**
- Create: `src/pages/alerts/filterParams.ts`, `src/pages/alerts/filterParams.test.ts`, `src/pages/logs/filterParams.ts`, `src/pages/logs/filterParams.test.ts`
- Modify: `src/pages/Alerts.tsx`, `src/pages/Logs.tsx`, `src/pages/Hosts.tsx` (DataTable `searchValue` and `onSearchChange` with a `q` parameter), and their tests.

**Interfaces:**
- Produces:
  - Alerts: `alertFilterToParams(f: AlertFilter): URLSearchParams` and `alertFilterFromParams(p: URLSearchParams): AlertFilter`. Parameters: `severity` (comma list), `state`, `q`.
  - Logs: `logFiltersToParams(f: LogFilters, range: string): URLSearchParams` and `logFiltersFromParams(p: URLSearchParams): { filters: LogFilters; range: string }`. Parameters: `host`, `group`, `unit`, `level` (comma list), `contains`, `range`.
  - Default values are left out. An unknown value falls back to its default. Logs' `range` keeps today's values and default (`15m`).

- [ ] **Step 1: Write the failing tests:**
  - `round-trips every filter`
  - `leaves defaults out of the URL`
  - `an unknown severity, state, level or range falls back to the default` (Review Focus 2)
  - Page tests: `a filter change updates the URL and a reload keeps it` (Alerts, Logs), and `the search goes to ?q=` (Hosts)
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the codecs and use `useSearchParams` in the three pages, keeping `replace: true` on typing.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(filters): keep the Alerts, Hosts and Logs filters in the URL`

### Task 13: Saving and opening filters

**Files:**
- Create: `src/app/savedFilters.ts`, `src/app/savedFilters.test.ts`, `src/components/SavedFilters.tsx` (the Save button, its dialog and the Saved menu), `src/pages/settings/SavedFiltersSection.tsx`
- Modify:
  - `src/app/preferences.ts`: a `savedFilters` slice;
  - the three pages and `src/app/Palette.tsx`: a "Saved filters" group;
  - `src/app/notify/useAlertNotifier.ts`: a click opens `/alerts?q=<burst.label.value>` when the burst has a label;
  - `src/pages/alerts/AlertDetail.tsx`: "Show all" opens `/alerts?q=<value>`;
  - `README.md`.

**Interfaces:**
- Produces:
  - `type FilterPage = 'alerts' | 'hosts' | 'logs'`
  - `interface SavedFilter { id: string; page: FilterPage; name: string; search: string; createdAt: number }`
  - The slice `savedFilters: SavedFilter[]`, default `[]`.
  - `addFilter(list, f: Omit<SavedFilter, 'id' | 'createdAt'>, now: number): { list: SavedFilter[] } | { error: 'duplicate' | 'full' }`, with at most 50 per page.
  - `removeFilter(list, id): SavedFilter[]`
  - `defaultFilterName(page: FilterPage, search: string): string`
  - `SavedFilters({ page }: { page: FilterPage })`
- Copy:
  - "Save filter"
  - "This name is already used"
  - "You have 50 saved filters on this page: delete one first"

- [ ] **Step 1: Write the failing tests:**
  - `savedFilters.test.ts`:
    - `adds, and refuses a duplicate name on the same page` (Review Focus 5)
    - `allows the same name on another page`
    - `refuses the 51st on a page`
    - `removes`
    - `defaultFilterName names the filters set`
  - Component and page tests:
    - `saves the current filters under a name`
    - `the Saved menu opens one`
    - `the palette lists them`
    - `Settings lists all, with Open and Delete`
    - `a Logs filter sets the range when opened`
    - `the burst click and Show all open the filtered list`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(filters): save filters and open them again`. The PR ends here.

## PR 6: Global time range (branch `feat/time-range`)

### Task 14: `queryRange` and the generated history

**Files:**
- Create: `src/sim/history.ts`, `src/sim/history.test.ts`
- Modify:
  - `src/sim/metrics.ts`: export what `history.ts` needs, read-only;
  - `src/sim/serialize/metrics.ts`: `rangeMatrix`;
  - `src/data/source.ts`: `DataSource.queryRange` and the `RangeQuery` type;
  - `src/sim/index.ts`;
  - `src/sim/world.ts`: `World.runStart`, set by `createWorld(now)` to `now`;
  - `src/sim/director.ts`: `runStart()`;
  - fakes of `DataSource` in tests.

**Interfaces:**
- Produces:
  - `type RangeMetric = 'clusterPowerW' | HostMetric`
  - `interface RangeQuery { metric: RangeMetric; host?: string; start: number; end: number; stepMs: number }`. Times are in ms. `host` is required for a `HostMetric` and absent for `clusterPowerW`.
  - `DataSource.queryRange(q: RangeQuery): Promise<Series>`
  - `stepFor(rangeMs: number): number`: the smallest multiple of 5 000 that keeps `rangeMs / step` at 360 or fewer. It returns 5 000 for 30 min, 60 000 for 6 h and 240 000 for 24 h.
  - `rangeSeries(w: World, q: RangeQuery): [number, number][]`, in `history.ts`.
    - Points sit on multiples of `stepMs` from `start` to `end`.
    - A point inside the series' ring takes the last sample at or before it.
    - A point before the ring takes `generated(seriesId, t)`: a daily sine on the series' scale plus hash noise. The scale is the ring's mean and range.
    - Over the 10 minutes before the ring, it blends linearly into the ring's oldest sample.
  - The simulator source answers `fromPromRange(rangeMatrix(...))[0]`, through serialize and normalize.
  - `Director.runStart(): number`, the world's `runStart`.

- [ ] **Step 1: Write the failing tests** in `history.test.ts`:
  - `stepFor gives 5 s, 60 s and 240 s for 30 min, 6 h and 24 h`
  - `stepFor never gives more than 360 points, from 5 min to 7 days`
  - `inside the ring it returns the measured samples`
  - `before the ring it is the same answer twice` (determinism)
  - `the seam has no jump: the last generated point is within 2 % of the ring's oldest sample`
  - `a 7-day host query returns at most 360 points`
  - `a NaN sample stays NaN`
  - `src/sim` determinism: `history.ts` uses no `Date.now` or `Math.random`. Add it to the existing check if the repo has one, otherwise to this test: read the file text and assert.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them. Add a `queryRange` test to the simulator source tests: `answers a Prometheus matrix through normalize`.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(metrics): answer range queries with a generated history before the run`

### Task 15: The shared range and its control

**Files:**
- Create: `src/app/timeRange.ts`, `src/app/TimeRangeProvider.tsx`, `src/app/timeRange.test.tsx`, `src/components/TimeRangeControls.tsx`, `src/pages/settings/ChartsSection.tsx`
- Modify:
  - `src/app/preferences.ts`: a `charts` slice;
  - `src/app/App.tsx`;
  - `src/pages/Logs.tsx`: replace `TimeControls` and delete `src/pages/logs/TimeControls.tsx`;
  - `src/pages/logs/ranges.ts`: `RANGES` moves to `src/app/timeRange.ts`, because the app layer must not import from a page, and the old file goes;
  - `src/pages/logs/filterParams.ts`: it imports `RANGES` from its new place.

**Interfaces:**
- Produces:
  - `RANGES`, in `src/app/timeRange.ts`: `5m`, `15m`, `30m`, `1h`, `6h`, `24h`, `7d`. The labels follow today's style, for example "Last 30 minutes".
  - The slice `charts: { defaultRange: string }`, default `'30m'`.
  - `useTimeRange(): { range: string; rangeMs: number; setRange(r: string): void }`. It reads the `range` parameter, then the session's last pick (held by `TimeRangeProvider`), then `charts.defaultRange`. An unknown value is ignored. `setRange` writes the parameter and the session pick.
  - `TimeRangeControls({ paused, onPaused })`: the range `Select` and Pause/Resume, for `PageHeader` `actions`. The pause stays local state of each page.

- [ ] **Step 1: Write the failing tests** in `timeRange.test.tsx`:
  - `the URL wins, then the session pick, then the default`
  - `?range=3w falls back` (Review Focus 2)
  - `a pick on one page is the range of the next page without a parameter`
  - `the pause does not carry to another page`
  - `the Charts default applies to a fresh session`
  - Logs tests: `Logs keeps 5m and gains 30m`, and adapt the existing range tests.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them, and put the control in the Overview and Host `PageHeader`s.
- [ ] **Step 4: Run** `make check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(time-range): share one time range between Overview, Host and Logs`

### Task 16: Charts on the range

**Files:**
- Create: `src/data/useRangeQuery.ts`, `src/data/useRangeQuery.test.tsx`
- Modify:
  - `src/pages/overview/PowerChart.tsx`, `src/pages/host/Metrics.tsx` and their tests;
  - `src/app/time.ts`: `formatAxis`;
  - `src/data/model.ts` and `src/sim/index.ts`: drop `HostDetail.metrics` if nothing else reads it;
  - `tests/e2e/layout.spec.ts`, `README.md`.

**Interfaces:**
- Consumes: `queryRange` and `stepFor` (Task 14), `useTimeRange` (Task 15), `useDirector()?.runStart`, `useTimeZone`.
- Produces:
  - `useRangeQuery(metric: RangeMetric, host: string | undefined, rangeMs: number, paused: boolean): { series: Series | null; error: string | null }`. It asks again every `max(5 000, stepFor(rangeMs))` ms while not paused, and freezes `end` while paused.
  - `formatAxis(t: number, rangeMs: number, timeZone: string | undefined): string`: `HH:MM:SS` up to 1 h, `HH:MM` up to 24 h, and the weekday plus `HH:MM` for 7 days, in `en-GB`.
  - The note: when `start < director.runStart()`, the chart's header shows an info icon with the tooltip "Before HH:MM: generated history (demo)". `HH:MM` is `runStart` in the chosen zone. Without the Director, there is no note.
  - The chart subtitles say the range, for example "last 6 hours", instead of a fixed window.

- [ ] **Step 1: Write the failing tests:**
  - `useRangeQuery.test.tsx`:
    - `asks with the step of the range`
    - `asks again every max(5 s, step) while live`
    - `stops asking while paused`
  - `time.test.ts`: `formatAxis per range`
  - Page tests:
    - `the power chart follows the range`
    - `the host cards follow the range`
    - `the note shows only when the range reaches before the run, and only with a Director`
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** them. Then grep for `metrics` readers of `HostDetail`, and remove the field and its serializer path if none is left.
- [ ] **Step 4: Write the e2e test** in `tests/e2e/layout.spec.ts`: `6 hours on Overview carries to a host page and shows the generated-history note`.
- [ ] **Step 5: Run** `make check`, `make test-e2e`, and `make test-e2e-image IMAGE=bluebanquise-ui:time-range`, then `docker rmi bluebanquise-ui:time-range`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(time-range): draw the charts over the chosen range`. The PR ends here.
