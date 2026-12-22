# Probe configuration: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The host page says which inventory group gives each Supervision probe and what it overrides, and the Hosts page gets a Groups tab with what each group sets.

**Architecture:** Three pull requests. The first moves the simulator and the model to the pack's probe names. The second gives the simulator real groups and the role's merge, serves the two proposed pack routes in the lab, takes the host's configuration through wire, `normalize/` and the model, and draws the card. The third adds the groups query, the `?group=` filter and the Groups tab.

**Tech Stack:** React 19, TypeScript, Vitest, Playwright, Cosmos 0.17.0 (`HealthCheckList`, `DataTable`, `Tabs`, `Tag`, `ErrorState`), the lab's Node site.

**Spec:** `docs/superpowers/specs/2026-12-22-probe-config-design.md`. Mockup: `mockup/probe-config.html`, variant C and the table. Read both before any task. Section 6 of the spec wins over the mockup.

## Global Constraints

- Copy strings come from the spec, verbatim.
- `src/sim/` stays deterministic, and this work draws nothing from `w.rand`: every other value of the world stays the same.
- Data goes wire, then `normalize/`, then the model. The UI computes no merge.
- Neither route returns `bmc` data or credentials.
- No dead code: each pull request adds only what something in it reads.
- Read only: no edit control anywhere.
- No dependency changes, and no Cosmos change.
- A test that plays minutes of the whole cluster gets an explicit timeout.
- Commits: conventional, English, the maintainer's voice, no trailer, `git commit -F <file>`, never `--amend`.
- Run `make` targets bare. Any other heavy command: `flock /tmp/bbui-e2e.lock <command>`. Never publish port 8080.
- Send the Tech Lead the file list before each branch. Base BBUI reviews the `src/sim` diff of PR 1 and PR 2 and the `lab/**` diff of PR 2 before the merge.

## Review Focus

1. **A probe the table does not know** (a site's own script). It shows its name wherever a label or a short form goes. Test: Task 1, "a probe the table does not know keeps its name".
2. **One probe set by three groups.** Both losers are struck through, each in its own block, and both name the final winner. Tests: Task 3 "keeps every value that lost, in merge order"; Task 6 "names the final winner on each value that lost".
3. **A failed check first, then a group hovered.** The lit rows are the group's, not the rows at the old positions, also when a check fails while the group is hovered. Test: Task 6, "lights the right rows when a check fails under the pointer".
4. **`?group=` while the groups load, or when they fail.** Neither every host nor "No host matches". Test: Task 9.
5. **A viewer opening a shared `?tab=groups` or `?group=` link.** The plain Hosts list, no request, no error. Tests: Tasks 8 and 9.

---

## PR 1: the pack's probe names (`feat/122-probe-names`, worktree `../bluebanquise-ui-probe-names`)

### Task 1: One name for a probe, from the wire to the model

**Files:**
- `src/data/checks.ts`, `src/data/model.ts` (the comment of `ProbeDef.id`)
- `src/sim/inventory.ts`, `supervision.ts`, `baseline.ts`, `slurm.ts`, `logs.ts`, `metrics.ts`, `scenarios.ts`
- `src/components/actions/impact.ts`
- `src/pages/host/attention.ts`, `ProbesSummary.tsx`, `TodoCard.tsx`, `gpus.ts`
- `src/pages/operations/issues.ts`, `stages.ts` (comment), `fixtures/ops.ts`
- The tests beside them, and the other tests that name a probe: `grep -rlwE "dmesg|fs_usage|fs_mount|gpu_nvidia|disk_smart|ib_errors|mce|ram_ecc|pcie_aer" src tests`, plus the uses of `'bmc'` and `'services'` **as a probe id**.

**Interfaces — produces:**
- `CHECK_LABELS: Readonly<Record<string, string>>`, keyed by the pack's names (section 2 of the spec).
- `checkLabel(id: string): string`, unchanged.
- `checkShort(id: string): string`: today's short id, or the id for a probe the table does not know.

`bmc` is also a power state (`h.power.state === 'bmc'`), a next-boot word and an exporter collector. Those stay. Only the probe id changes, so no global replace on that word.

- [ ] **Step 1: Write the failing tests.**

`src/data/checks.test.ts`:

```ts
it('labels the pack names and keeps the short form', () => {
  expect(checkLabel('ssh_check_dmesg_errors')).toBe('Kernel errors');
  expect(checkShort('ssh_check_dmesg_errors')).toBe('dmesg');
  expect(checkShort('ssh_check_mce_errors')).toBe('mce');
  expect(checkShort('check_bmc')).toBe('bmc');
  expect(checkShort('drift')).toBe('drift');
});
it('a probe the table does not know keeps its name', () => {
  expect(checkLabel('ssh_check_site_quota')).toBe('ssh_check_site_quota');
  expect(checkShort('ssh_check_site_quota')).toBe('ssh_check_site_quota');
  expect(checkShort('constructor')).toBe('constructor');
});
```

`src/sim/inventory.test.ts`: replace "no id keeps an ssh_check_ or check_ prefix" with "every probe has the name the pack gives it": for each group, each id is `ssh`, `drift`, `check_bmc` or matches `/^ssh_check_/`, and `viaSsh` is true exactly for `drift` and the `ssh_check_` ones.

`src/sim/supervision.test.ts`: "writes the pack names in the event and the drain reason": a fault `ssh_check_dmesg_errors` on c001, one `probePass`, then the event text is `Failed: ssh_check_dmesg_errors` and, after `ON_FAIL_DELAY`, the reason is `[supervision] ssh_check_dmesg_errors`.

`src/sim/serialize/exporters.test.ts`: the `probe` label of g042's GPU probe is `ssh_check_gpu_nvidia`.

- [ ] **Step 2: Run them.** `./devctl run pnpm vitest run src/data/checks.test.ts src/sim/inventory.test.ts src/sim/supervision.test.ts src/sim/serialize/exporters.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Rename in `src/data/checks.ts` and `src/sim/`.** Fault keys too (`h.faults.ssh_check_services`). The output texts of the probes do not change.
- [ ] **Step 4: Use `checkShort` where the UI writes a label and an id:** `checkName` (impact), `checksText` (attention), `checkTitle` (issues), the mono id of `ProbesSummary`. An `operations` cause key keeps the full id (`check:ssh_check_dmesg_errors`). The GPU chart's text does not change; `gpuTempThreshold` looks for `ssh_check_gpu_nvidia`.
- [ ] **Step 5: Update the other tests.** Inputs take the pack's names. An expected UI string such as "Kernel errors (dmesg)" must **not** change: if one has to, stop and report it.
- [ ] **Step 6: Run `make check`.** Expected: exit 0.
- [ ] **Step 7: Commit** `feat(sim): name the probes as the Supervision pack does`.

### Task 2: Docs, screens and the pull request

**Files:** `docs/monitoring-requirements.md`, `lab/reference/README.md` (proposal 5), `tests/e2e/host-page.spec.ts`, `tests/e2e/host-gpus.spec.ts`, `tests/e2e/operations.spec.ts`

- [ ] **Step 1: Update the docs.** `docs/monitoring-requirements.md` names each probe as the pack does. In proposal 5, `gpu_nvidia` becomes `ssh_check_gpu_nvidia` where it is the probe's name.
- [ ] **Step 2: Run `make test-e2e`, `make test-e2e-image` and `make lab-test`.** Expected: all pass.
- [ ] **Step 3: Run `make test-screens`.** Expected: it fails, only where a pack's own text shows (the target of the Probes list, a drain reason, an event). Look at every differing page and list them in the pull request body. A difference of another kind is a bug.
- [ ] **Step 4: Look at the longest drain reason at 390 px.** A rack without power fails every check of its nodes, so the reason goes from about 80 to about 200 characters. After the rack scenario, look at one of those nodes on the Slurm page, its host page and Operations: no sideways scroll, no text cut without a way to read it.
- [ ] **Step 5: Commit, open the pull request** (`Part of #122`), wait for Base BBUI and CI, merge, rebuild the demo.

---

## PR 2: the configuration and the host card (`feat/122-probe-config`, worktree `../bluebanquise-ui-host-config`)

### Task 3: The groups, the merge and the two routes' answers

**Files:**
- Create: `src/sim/checks.ts`, `src/sim/checks.test.ts`
- Modify: `src/data/wire.ts`, `src/sim/inventory.ts` (drop `probesFor`), `src/sim/world.ts`, `src/sim/supervision.ts`, `src/sim/serialize/supervision.ts`, `src/sim/serialize/exporters.ts`, and their tests

**Interfaces — produces:**

```ts
// src/data/wire.ts
export interface SupervisionSetting<T> {
  value: T;
  /** null for the role's default. */
  group: string | null;
  /** The values that lost, in merge order. */
  overrides: { group: string; value: T }[];
}
type ProbeArgs = string | number | null;
export interface SupervisionHostConfig {
  host: string;
  groups: { name: string; hosts: number }[];
  probes: Record<string, SupervisionSetting<ProbeArgs>>;
  drift_check: SupervisionSetting<boolean>;
  actions: Record<string, SupervisionSetting<string>>;
  ssh_username: SupervisionSetting<string>;
}
export interface SupervisionGroups {
  groups: {
    name: string;
    hosts: string[];
    probes: Record<string, ProbeArgs>;
    drift_check: boolean | null;
    actions: Record<string, string>;
    ssh_username: string | null;
  }[];
}

// src/sim/checks.ts
export interface GroupChecks {
  probes?: Record<string, string | null>;
  drift_check?: boolean;
  actions?: { on_fail?: string };
  ssh?: { username?: string };
}
/** `bluebanquise_supervision_checks` of the simulated site, in the order written. */
export const GROUP_CHECKS: ReadonlyMap<string, GroupChecks>;
export function mergeChecks(checks: ReadonlyMap<string, GroupChecks>, memberOf: ReadonlySet<string>):
  Omit<SupervisionHostConfig, 'host' | 'groups'> & { groups: string[] };
export interface SimProbe { id: string; args: string; viaSsh: boolean }
/** What a pass runs: the SSH gate when needed, the probes by name, the drift check. */
export function passOf(merged: ReturnType<typeof mergeChecks>): SimProbe[];
export const groupsOf: (h: InventoryHost) => ReadonlySet<string>;

// src/sim/world.ts
SimHost.checks: { merged: ReturnType<typeof mergeChecks>; probes: SimProbe[] }

// src/sim/serialize/supervision.ts
export function supervisionConfig(w: World, name: string): SupervisionHostConfig;
export function supervisionGroups(w: World): SupervisionGroups;
```

`GROUP_CHECKS` is the table of section 3 of the spec, in its order, with the full on-fail command given there. `rack_g03` is every host whose inventory rack is `g03`. The role's default SSH user is `bluebanquise`.

- [ ] **Step 1: Write the failing tests** in `src/sim/checks.test.ts`:
  - "merges the README's example": `fn_compute` and `hw_supermicro_X11` give six probes, each with its group.
  - "the later group wins and says what it overrides": g042's `ssh_check_fs_usage` is `{ value: '/ 95', group: 'rack_g03', overrides: [{ group: 'fn_gpu', value: '/ 90' }] }`.
  - "keeps every value that lost, in merge order": groups a, b, c set one probe to 1, 2, 3; `overrides` is a then b.
  - "a later drift_check: false turns it off": `{ value: false, group: 'b', overrides: [{ group: 'a', value: true }] }`.
  - "with no group that sets it, the SSH user is the role's default": `{ value: 'bluebanquise', group: null, overrides: [] }`.
  - "`all` applies to every host, at its place in the order": the role takes a block when the host is in the group or the group is named `all`. The simulated site has no such block, so only this test covers it.
  - "a host in no group with checks gets nothing": no group, no probe, drift off, the default SSH user, and an empty pass.
  - "the gate runs for the drift check alone, and not for check_bmc alone".
  - "every group has the hosts of the spec": 384, 64, 26, 4, 8, 2, 384, 64, 26, 14, 488, 16, in order.
  - "compute and GPU nodes have 10 checks, a storage host 7, a login host 6, a management or service host 5".

  In `src/sim/serialize/supervision.test.ts` (create it if missing): g042's configuration is the spec's shape with its four groups and counts; `supervisionGroups` gives 12 groups in order, `rack_g03` with g033 to g048; "no credential in either answer": the JSON of both matches no `/password|user"|protocol|bmcIp/`; the keys of a pass equal the keys of the configuration.

- [ ] **Step 2: Run them.** Expected: FAIL, module not found. The counts of the last test include the SSH gate, and the drift check where it is on.
- [ ] **Step 3: Implement.** `failures()`, `supervisionHost()` and the exporter read `h.checks.probes`. `runOnFail` runs when the merged configuration has `on_fail` and the host is a Slurm node.
- [ ] **Step 4: Run `./devctl run pnpm vitest run src/sim`.** Expected: PASS. A count of checks in an existing test may go from 9 to 10; no scenario may change.
- [ ] **Step 5: Commit** `feat(sim): merge the probes of every group of a host`.

### Task 4: The configuration in the model

**Files:** `src/data/model.ts`, `src/data/normalize/supervision.ts` and its test, `src/sim/index.ts`, `src/sim/index.test.ts`, `src/sim/inventory.ts`, `src/pages/host/gpus.ts`, `Gpus.tsx`, `GpusCard.tsx`, `SectionPage.tsx`, `src/pages/Host.tsx`, the fixtures that build a `HostDetail` (`src/pages/operations/fixtures/ops.ts`, `fixtures/stages.ts`) or an `InventoryHost` (`src/data/normalize/index.test.ts`), and the GPU tests

**Interfaces — produces:**

```ts
// src/data/model.ts (ProbeDef and InventoryHost.probes go away)
export type GroupKind = 'function' | 'hardware' | 'os' | 'custom';
export interface Setting<T> { value: T; group: string | null; overrides: { group: string; value: T }[] }
export interface ProbeConfig {
  groups: { name: string; kind: GroupKind; hosts: number }[];
  /** By name, as a pass runs them, the gate and the drift check apart. */
  probes: { id: string; args: Setting<string> }[];
  /** The pack's own SSH check runs first. */
  gate: boolean;
  driftCheck: Setting<boolean>;
  /** null when no group sets one. */
  onFail: Setting<string> | null;
  sshUser: Setting<string>;
}
HostDetail['supervision'].config: ProbeConfig

// src/data/normalize/supervision.ts
export function groupKind(name: string): GroupKind;
export function fromSupervisionConfig(wire: SupervisionHostConfig): ProbeConfig;
export function fromSupervisionHost(detail: SupervisionHostDetail, config: ProbeConfig): HostDetail['supervision'];

// src/pages/host/gpus.ts
export function gpuTempThreshold(config: ProbeConfig): number | null;
```

**A pack without the `/config` route** (every site until proposal 6 is accepted) is not built here: the simulator always answers it, so the case would be dead code. It belongs to #131, the live sources: the list is then drawn from the last pass, which has the names, the arguments and the results, and the card is left out. #131 makes `config` nullable for it.

- [ ] **Step 1: Write the failing tests.** "null and number arguments become text" (`null` gives `''`, `24` gives `'24'`); "a name with no known prefix is custom" (`rack_g03`, `all`); "lists the gate, the probes by name, then the drift check"; "no gate for a host with check_bmc only"; "a probe the last pass did not run is unknown" (kept); `gpuTempThreshold` gives the merged value when a later group overrides 85 with 80.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement**, and remove `ProbeDef` and `InventoryHost.probes`.
- [ ] **Step 4: Run `make check`.** Expected: exit 0.
- [ ] **Step 5: Commit** `feat(data): read a host's probe configuration`.

### Task 5: The lab's routes and the proposal

**Files:** `lab/site/http/supervision.ts`, `lab/site/http/supervision.test.ts`, `lab/tests/config.test.ts` (new), `lab/reference/README.md`

- [ ] **Step 1: Write the failing tests.** In the handler's test: `GET api/hosts/g042/config` answers 200 with `supervisionConfig(w, 'g042')`; `GET api/groups` answers 200 with 12 groups; `api/hosts/nope/config` answers 404 `nope is not a supervised host`; a viewer gets 403 on both. In `lab/tests/config.test.ts`: both routes behind Apache with an operator's login, and 401 without one.
- [ ] **Step 2: Run the handler's test.** Expected: FAIL with 404.
- [ ] **Step 3: Add the two routes,** level `operator`.
- [ ] **Step 4: Write proposal 6** in `lab/reference/README.md`, in the form of proposal 5: what the pack does today, the change to `templates/hosts.yml.j2`, the two routes with the spec's JSON, what they never return, the note on secrets in `on_fail`, and that nothing changes for a site that does not call them.
- [ ] **Step 5: Run `make lab-test`.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(lab): serve the probe configuration of a host and of the groups`.

### Task 6: The card on the host page

**Files:**
- Create: `src/pages/host/probeSources.ts` and its test, `src/pages/host/ProbeSources.tsx` and its test
- Modify: `src/pages/host/Probes.tsx` and its test, `src/pages/host/SectionPage.tsx`

**Interfaces — produces:**

```ts
// probeSources.ts
export const KIND_LABELS: Record<GroupKind, string>; // Function, Hardware, OS, Custom
export interface Line { key: string; name: string; value: string; wonBy: string | null; overrides: string[] }
export interface GroupBlock { name: string; kind: GroupKind; hosts: number; lines: Line[]; checks: string[] }
/** One block per group; `checks` are the ids of the rows it lights: the values it wins. */
export function groupBlocks(config: ProbeConfig): GroupBlock[];
// ProbeSources.tsx
export function ProbeSources(props: { host: string; config: ProbeConfig; checks: number; onLight: (ids: readonly string[]) => void }): ReactNode;
```

- [ ] **Step 1: Write the failing tests.**
  - `groupBlocks` on g042: `fn_gpu` has `ssh_check_fs_usage` `/ 90` with `wonBy: 'rack_g03'`, and `rack_g03` has it with `overrides: ['fn_gpu']`; `fn_gpu`'s `checks` include `drift` and not `ssh_check_fs_usage`.
  - "names the final winner on each value that lost" (three groups).
  - The card on g042: the four groups in order with their kinds and counts; `rack_g03 wins`; `overrides fn_gpu`; `on the management host` once; the Result `10 checks`, `On, from fn_gpu`, `root, from os_rocky9`; one inventory line per group.
  - On a management host: On fail `None`, Drift check `Off, the role's default`.
  - "says overridden to a screen reader": the struck line's text has `overridden`.
  - "shows the whole on-fail command on keyboard focus".
  - `Probes`: the subtitle ends with `10 checks from 4 groups`; "lights the right rows when a check fails under the pointer"; "lights them on keyboard focus too"; "a single group reads `from 1 group`".
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** `Probes` sorts the checks (failed, unknown, passed; a stable sort) and passes `sort="none"`. A layout effect sets `data-lit` on the rows of the list by position, and runs again when the order or the lit ids change. The style is on the wrapper, with a bar at the row's start besides the tint, so colour is not the only sign. Each group block takes focus once, on its name. The host counts are plain text.
- [ ] **Step 4: Run the tests, then look at it** at 2560, 1920, 1280 and 390 px, light and dark, next to the mockup.
- [ ] **Step 5: Commit** `feat(host): show which group gives each probe`.

### Task 7: End to end, docs, the pull request

**Files:** `tests/e2e/host-page.spec.ts`, `README.md`, `docs/cosmos-ports.md`, `docs/monitoring-requirements.md` (the `probesFor` pointer becomes `src/sim/checks.ts`)

- [ ] **Step 1: Write the e2e test:** on `/hosts/g042/probes`, the card shows `rack_g03 wins`; hovering `rack_g03` lights "Filesystem usage" only; axe finds nothing.
- [ ] **Step 2: Update the docs.** README: the Probes section, and the merge rule among the BlueBanquise rules. `docs/cosmos-ports.md`: `HealthCheckList` has no way to mark a row, and what BBUI does meanwhile.
- [ ] **Step 3: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-test`.
- [ ] **Step 4: Fidelity shots** at 2560 and 1920 with `reducedMotion: 'reduce'`, beside the mockup. A gap that the spec does not list goes to the maintainer before the merge.
- [ ] **Step 5: Whole-branch review, then the pull request** (`Part of #122`), Base BBUI, CI, merge, demo.

---

## PR 3: the Groups tab (`feat/122-groups-tab`, worktree `../bluebanquise-ui-groups-tab`)

### Task 8: The groups query

**Files:** `src/data/model.ts`, `src/data/normalize/supervision.ts` and its test, `src/data/source.ts`, `src/sim/index.ts`, `src/sim/index.test.ts`, `src/pages/hosts/useProbeGroups.ts` and its test (new), the `DataSource` fakes in tests

**Interfaces — produces:**

```ts
export interface ProbeGroup {
  name: string; kind: GroupKind; hosts: string[];
  probes: { id: string; args: string }[];
  driftCheck: boolean | null; onFail: string | null; sshUser: string | null;
}
export function fromSupervisionGroups(wire: SupervisionGroups): ProbeGroup[];
DataSource.queryProbeGroups(): Promise<ProbeGroup[]>; // rejects for a viewer
export function useProbeGroups(enabled: boolean): { groups: ProbeGroup[] | null; error: string | null; retry: () => void };
```

- [ ] **Step 1: Write the failing tests.** The normalizer keeps the order written; the simulator's source rejects a viewer; the hook asks nothing when `enabled` is false, gives the error, `retry` clears it and asks again, and an answer that comes after the unmount or a retry is dropped.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** One request per mount, no polling: the inventory changes when the role runs, not by the second.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(data): read what each group checks`.

### Task 9: Tabs and the group filter on Hosts

**Files:** `src/pages/Hosts.tsx` and its test, `src/pages/hosts/HostsTab.tsx` (new, today's chips and table), `src/pages/hosts/hostRows.ts` and its test, `src/pages/filterSearch.ts` and its test, `src/components/SavedFilters.tsx`

**Interfaces — produces:** `hostsInStates(hosts, states, nodes, members?: ReadonlySet<string> | null)`; the URL parameters `tab=groups` and `group=<name>`.

- [ ] **Step 1: Write the failing tests.**
  - `/hosts?group=rack_g03` lists 16 hosts, says `16 of 488 hosts`, and shows the tag `Group rack_g03`; removing it gives 488 back and leaves the other parameters.
  - It combines with `state`, `nodes` and `q`.
  - While the groups load: the table's loading state, neither a host nor "No host matches". On failure: the error and Retry; after Retry, 16 hosts.
  - Without `?group=`, the 488 hosts show before the groups answer.
  - `?group=nope`: the tag, and "No host matches these filters".
  - A viewer: no tab row, `?tab=groups` and `?group=fn_gpu` give the plain list, and `queryProbeGroups` is not called.
  - `pageSearch('hosts', …)` keeps `group` and drops `tab`; the dialog says `the states, the group, the node set and the search`.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** The header and the saved filters stay above the tabs on both, as in the mockup. The Groups badge shows once the groups have come.
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(hosts): filter the hosts by inventory group`.

### Task 10: The Groups table

**Files:** `src/pages/hosts/GroupsTab.tsx` and its test (new), `src/pages/Hosts.tsx`

- [ ] **Step 1: Write the failing tests.** 12 rows, `fn_compute` first; the kind chips with their counts, and the filter; a search on `pcie` leaves `hw_dell_xe8640`; `fn_gpu` has `On`, `Yes, drain`, `Not set`; `fn_storage` has `Off`; `os_rocky9` has `root`; an on-fail command without `state=drain` reads `Yes`; a group with no probe reads `None of its own`; the name and the count link to `/hosts?group=<name>`, with no other parameter; the on-fail command shows on keyboard focus; loading, error and Retry.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement** with `DataTable`, no `initialSort`, so the rows start in merge order.
- [ ] **Step 4: Run the tests, then look at it** at 2560, 1920 and 390 px, light and dark, next to the mockup.
- [ ] **Step 5: Commit** `feat(hosts): show what each group checks`.

### Task 11: Links, end to end, docs, the pull request

**Files:** `src/pages/host/ProbeSources.tsx` and its test, `tests/e2e/filters.spec.ts`, `tests/screens/screens.spec.ts`, `README.md`

- [ ] **Step 1: Write the failing tests.** The card's host counts link to `/hosts?group=<name>`. End to end: from g042's Probes to `rack_g03`'s 16 hosts, back, then the Groups tab; axe on the Groups tab; the page does not scroll sideways at 390 px.
- [ ] **Step 2: Implement the links,** and add `hosts-groups` to `tests/screens/screens.spec.ts`.
- [ ] **Step 3: Update `README.md`:** the Hosts page, its URL parameters, and what a viewer does not see.
- [ ] **Step 4: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-test`.
- [ ] **Step 5: Fidelity shots, whole-branch review, the pull request** (`Part of #122`: lots 2 and 3 remain), CI, merge, demo.
