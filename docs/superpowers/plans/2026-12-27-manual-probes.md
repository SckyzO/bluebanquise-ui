# Probes added by hand

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An operator prepares a probe in BBUI, sees which hosts it would stop, and copies the lines into the inventory.

**Architecture:** The rules are pure functions in `src/data/`: the lines to copy, the hosts reached, the verdict of a trial. One drawer in `src/components/probes/` draws them, opened from Hosts and from a host. A trial is a read of Prometheus through `DataSource`, answered by the relay on a live site and by a small evaluator in the simulator. "Not checked" is a third result, carried from the wire to the pages.

**Tech Stack:** React 19, TypeScript, Tailwind, `@sckyzo/cosmos-react` and `cosmos-charts` 0.21.0, `yaml` (already a dependency), Vitest, Playwright, promtool. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-27-manual-probes-design.md`. Read it first: every text the pages show is there, and this plan does not repeat it. Issue #122, part 3. Where this plan and `main` differ, `main` is right: it was written on `1dbd58c`.

## Five pull requests

| PR | Title | Waits on | Tasks |
|---|---|---|---|
| M1 | `feat(hosts): prepare a probe for the inventory` | T1 of `2026-12-27-tables.md` (`Hosts.tsx`) | 1 to 4 |
| M2 | `feat(probes): show a probe that was not checked` | M1 for the order | 5 to 7 |
| M3 | `feat(hosts): try a Prometheus query before it becomes a probe` | M1, M2 | 8 to 11 |
| M4 | `feat(host): test one probe on a host` | M3, and my go-ahead | 12 to 14 |
| M5 | `feat(hosts): help write a probe script` | M3 | 15 |

- M1 to M4 name #122 and leave it open: no "closes", "fixes" or "resolves". M5 ends #122.
- M1 and M3 are not built beside T4 (`Hosts.tsx`), nor beside #123.
- M2 edits `model.ts`, `wire.ts`, `normalize/` and `src/live/`, M3 edits `src/live/` again: not beside #263's pull requests, unless the split is agreed first.
- M2 edits `production.ts` and `TodoCard.tsx`, M3 and M4 edit `source.ts`, `src/sim/index.ts` and `src/live/index.ts`: nor beside the third pull request of S4d, or S4e.
- M2 to M4 edit `lab/reference/README.md`. Take the next free proposal numbers if 9 to 12 are gone.
- `README.md` and `CLAUDE.md` go last in each, after a merge of `main`.

## Decisions

I settled those of the spec's first table, the first two here among them. The others came with writing the spec, which says why.

1. **Two copies: the marked lines, and the whole block.** The block pasted in a file that has `bluebanquise_supervision_checks` would set it twice, and YAML keeps the last: the footer says when it is right.
2. **A not-checked probe does not block the way back to production,** unless an error of the host names it: the latched one, or one from the seven days before the host was taken out, or since. A pass with one passed probe at least, and none failed, counts.
3. **`ok` keeps its three values,** and `ProbeResult` gains `notChecked: boolean`, true with `ok: null` only. A dozen files read `ok === false` or `=== true`, and stay right.
4. **The trial is two questions,** `queryTrial` and `queryTrialPast`: the verdict does not wait for seven days of samples.
5. **The query is asked as typed first.** Prometheus judges it alone before BBUI puts it inside another.
6. **`GET /api/probes` comes with M3 and not with the script,** since it is how BBUI knows that a site has `check_prometheus`.
7. **The test of a probe is not one of `Actions`.** It has no job on the Operations page and no entry in the journal: only the panel has its result.
8. **The subtitle says "and tries it" where there is a trial only.** Until M3 it is "BBUI prepares it. The inventory holds it."; from M3 on it follows the kind chosen, and what the site can test.

## Global Constraints

- `make check` before every commit; `make test-e2e`, `make test-e2e-image` and `make lab-test` before each pull request. Bare, never inside another `flock`.
- Nothing is sent to BlueBanquise. The proposals are text in `lab/reference/README.md`.
- `src/data/promql.ts` is the one place that writes PromQL. `src/sim/` reads no real clock and no real randomness.
- Data goes wire, `normalize/`, model, from the simulator too. Only `startDemo.ts` imports from `src/sim/`.
- A viewer has no button, no panel, and asks nothing for them.
- `TYPED_COUNT_ABOVE` (16) is imported from `src/components/actions/guards.ts`, never written again.
- A trial changes nothing: no event, no entry in the journal, no new pass.
- No dead code: a kind joins the segmented control with the pull request that builds it. With one kind there is no control.
- Each pull request is compared with the mockup's pictures, at the same width, before its merge: `.superpowers/sdd/2026-12-27-manual-probes/shots/` of the `../bluebanquise-ui-batch` worktree. The differences that are wanted are in the spec, "What differs from the pictures".
- Pictures use `reducedMotion: 'reduce'`. No fixed sleep in a browser test. English everywhere in the repository.

## Review Focus

1. **The copied text pasted into a file that has other groups** keeps every other probe of the site. Task 1.
2. **A form changed after its trial:** an old verdict never shows, and never unlocks the lines of the new form. Task 10.
3. **Prometheus down, then a node repaired:** the node can go back to production, unless an error of the 7 days before it was taken out, or since, names the probe nobody could check; an error already latched stays latched. Tasks 5 and 6.
4. **A query that ends in a comment, holds quotes, or answers a scalar** gives a right trial or a clear refusal, and lines that read back as typed. Tasks 1 and 8.
5. **Names of 39 characters on 488 hosts** stay under Apache's 8190 bytes. Task 8.

---

## M1: the panel

| File | Change |
|---|---|
| `src/data/probeLines.ts` (new) | the lines to add, and what Copy gives |
| `src/data/probeTargets.ts` (new) | the hosts of a choice, who drains them, who sets the probe already |
| `src/data/checks.ts` | what each script checks, and its usage |
| `src/components/probes/{AddProbePanel,PackProbeFields,WhereFields,InventoryLines,StepTitle}.tsx` (new) | the panel |
| `src/pages/Hosts.tsx`, `src/pages/host/Probes.tsx` | the buttons |

### Task 1: the lines

**Files:** create `src/data/probeLines.ts`; test `src/data/probeLines.test.ts`.

**Interfaces:**
- Consumes: `ProbeGroup` of `src/data/model.ts`
- Produces:

```ts
/** A probe as the inventory writes it. M3 adds `folded`, which puts the value on a line of its own, for a query. */
export type ProbeEntry = { key: string; args: string };
export type InventoryPiece = {
  file: string;
  code: string;
  /** The lines to add, counted from 1, both ends in. */
  marked: [first: number, last: number];
  /** What `Copy the lines` gives: the marked lines, with their indentation and a last line break. */
  copy: string;
  note: string | null;
};
/** `block` is what the group sets today, 'none' when it has no block, null when BBUI cannot know. */
export function probePiece(entry: ProbeEntry, group: string, block: ProbeGroup | 'none' | null): InventoryPiece;
/** What `Copy the whole block` gives: one `bluebanquise_supervision_checks`, with each piece's group. */
export function wholeBlock(pieces: readonly { entry: ProbeEntry; group: string }[]): string;
/** The group made for some hosts, in `cluster/groups/<name>`. */
export function groupPiece(name: string, hosts: string[]): InventoryPiece;
export function ansibleRanges(hosts: string[]): string[];
/** Why an argument of a probe that runs on the host is refused, or null: the spec's plain words. */
export function hostArgsError(args: string): string | null;
/** Why Ansible would not take this text as it is, or null. */
export function templateError(text: string): string | null;
```

- [ ] **Step 1: Write the failing tests.**
  - The five rows of the spec's table "What the group has": `code`, `marked`, `copy`, `note`. For `fn_gpu` with probes, `copy` is `"      ssh_check_fs_mount: \"/scratch 10.20.5.1@o2ib:/scratch\"\n"`.
  - **Pasted in place, nothing is lost.** Build a file with three groups by `yaml`'s `stringify`, insert `copy` at the end of the group's `probes`, parse with `{ uniqueKeys: true }`: the other groups are the same, the new probe is there.
  - `wholeBlock` of two groups parses to one variable with both groups, and has no comment line.
  - No arguments gives `ssh_check_ib_errors:` and reads back as `null`.
  - The arguments `85`, `true`, `a: b`, `#x`, `it's`, `"q"`, `a\b` read back as the same strings.
  - (M3) A folded query with single quotes, double quotes, `#`, `\d` and 300 characters reads back as `<quoteArg(query)> above 95` on one line, and split into arguments as the pack does it is `[query, 'above', '95']`.
  - `ansibleRanges(['io07', 'io08', 'io10', 'login1'])` is `['io[07:08]', 'io10', 'login1']`; `n9, n10` is `['n[9:10]']`; `n09, n10` is `['n[09:10]']`; `n1, n01` are two lines; `r1n1, r1n2, r2n1` is `['r1n[1:2]', 'r2n1']`; `c001.cluster, c002.cluster` is `['c[001:002].cluster']`.
  - `hostArgsError` takes `/scratch 10.20.5.1@o2ib:/scratch`, `err+`, `sshd,cron` and `/ 90`, and refuses a quote, a bracket, `*` and a line break.
  - Every note and "take it back" text of the spec, by row.
  - `templateError` on `{{ x }}`, `{% if %}`, `{# x #}` is the spec's text, and null on `{host="c001"}`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/probeLines.test.ts`. Expected: FAIL, no module.
- [ ] **Step 3: Implement.** `JSON.stringify` writes a valid YAML double-quoted value. (M3) A folded value is `>-`, then one line two spaces deeper. The pack splits arguments with Python's `shlex.split`: `quoteArg` puts single quotes around the text and writes a `'` as `'"'"'`, and the test carries a splitter of a few lines. `ansibleRanges` groups on the last run of digits of a name, in the order given; a range needs the same prefix, suffix, and either the same width or no leading zero.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(probes): write the inventory lines of a probe`.

### Task 2: the scripts and the hosts reached

**Files:** create `src/data/probeTargets.ts`; modify `src/data/checks.ts`; test beside them.

**Interfaces:**
- Consumes: `Host`, `ProbeGroup`, `drainsNode`, `runsOverSsh`
- Produces:

```ts
// checks.ts
export type ProbeScript = { name: string; onHost: boolean; usage: string | null };
/** The scripts the pack ships, `ssh` and `drift` aside: those are not scripts. */
export const PACK_SCRIPTS: readonly ProbeScript[];
/** "The file system is mounted, from the expected source.", or null for a script BBUI does not know. */
export function whatItChecks(name: string): string | null;

// probeTargets.ts
export type SiteGroup = { name: string; hosts: string[]; block: ProbeGroup | 'none' | null };
/** Supervision's groups in the order written, then the function, hardware and OS groups with no block. */
export function siteGroups(hosts: readonly Host[], groups: readonly ProbeGroup[] | null): SiteGroup[];
export type Reach = {
  hosts: string[];
  /** The Slurm nodes among them. */
  nodes: string[];
  /** The hosts a failed probe drains, and the groups whose command does it. null: BBUI cannot see. */
  drained: { hosts: string[]; by: string[] } | null;
};
export function reachOf(names: string[], hosts: readonly Host[], groups: readonly ProbeGroup[] | null): Reach;
export type Setter = { group: string; args: string; shared: string[]; wins: boolean };
/** The other groups that set `key` and share a host with the choice; only when none does, all the others, `shared` empty.
 * `at` is the chosen group's place in the order written, Infinity for a new block. */
export function settersOf(key: string, chosen: { hosts: string[]; group: string; at: number }, groups: readonly ProbeGroup[]): Setter[];
export function reachText(reach: Reach): string;
/** A sentence for each that shares a host, or one for all when none does. `args` are those of the form. */
export function setterTexts(setters: Setter[], args: string): string[];
```

- [ ] **Step 1: Write the failing tests.**
  - `PACK_SCRIPTS` has the 11 scripts of the pack without `ssh_gather`; `check_bmc` has `onHost: false` and `usage: null`; `ssh_check_fs_mount`'s usage is `/mount/point expected_source`.
  - A host in `fn_gpu` (drains) and in a later group whose `on_fail` only mails is not drained: the last group that sets one wins. A host in a later group that sets none is drained.
  - A login host in a group that drains is not in `drained.hosts`: it is no Slurm node.
  - With `groups` null, `drained` is null, and `siteGroups` gives the function, hardware and OS groups with `block: null`.
  - `settersOf('ssh_check_fs_usage', …)` for `io[07-08]` with a new block is `fn_storage`, `/ 90`, both hosts, `wins: false`. For `fn_gpu` on the demo's groups it names `rack_g03`, which wins on 16 hosts.
  - `ssh_check_fs_mount` on `fn_compute` is `fn_login`, with no shared host. `ssh_check_dmesg_errors` on a group of no supervised host gives the sentence "… and 5 more groups…".
  - The texts of the spec's step 2, word for word, with 1 host and with several.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/probeTargets.test.ts src/data/checks.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Index the hosts by name once: 488 hosts and 12 groups at each keystroke. The usages are those of the scripts' `# Usage:` lines, without the script's name: `/path 80`, `"err"`, `[max_temp_celsius]`, `"sshd,cron,slurmctld"`; `ssh_check_disk_smart`, `_ib_errors`, `_mce_errors`, `_pcie_aer_errors` and `_ram_ecc_errors` take none.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(probes): tell which hosts a probe reaches`.

### Task 3: the panel

**Files:** create the five files of `src/components/probes/`; test `src/components/probes/AddProbePanel.test.tsx`.

**Interfaces:**
- Consumes: tasks 1 and 2, `useProbeGroups` (moved from `src/pages/hosts/` to `src/components/probes/`, since two pages use it), `parseNodeset`
- Produces:

```ts
export type ProbeDraft = { probe: string; args: string; hosts: string[] | null };
export function AddProbePanel(props: { draft?: Partial<ProbeDraft>; onClose(): void; returnFocus?: RefObject<HTMLElement | null> }): JSX.Element;
```

- [ ] **Step 1: Write the failing tests.** Each names what the page shows, by role:
  - `ssh_check_fs_mount` on `fn_compute`: the usage under Arguments, both sentences of step 2, then the block, with the marked line, `Copy the lines` puts `copy` on the clipboard and `Copy the whole block` the block, with the footer's sentence. Both are disabled before the form is right and before the number is typed.
  - Two groups: two blocks with a `Copy` button each, no `Copy the lines` in the footer, and `Copy the whole block` gives both groups.
  - Some hosts, `io[07-08]`: the new group's name follows the probe until it is edited; the two blocks; the group's name `fn-x`, `1x` and `fn_storage` are refused.
  - `c[001-` and `c999`: the error under the field, tied with `aria-describedby`, and no lines.
  - A template in the arguments, then a quote in those of an `ssh_` probe: the spec's texts, and no lines.
  - A typed name of a script and a typed group that nobody knows: accepted, with the spec's sentence.
  - 384 hosts and nothing tried: "Type 384 to see the lines", and the lines once it is typed; 16 hosts: the lines at once.
  - `queryProbeGroups` rejecting with `absent`: the group list from the inventory, "BBUI cannot see…", and the note of the last row of the table.
  - Escape and Close close it, and the focus goes back.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/probes`. Expected: FAIL.
- [ ] **Step 3: Implement.** `Drawer` with `width="w-[80rem]"`, as `IssuePanel` passes its own, and its backdrop. The two columns are a container query at 1100 px, so the panel's own width decides. `CodeBlock` with `showCopy={false}`, `highlightLines`, `wrap={false}`, and, on the blocks that need a `Copy` of their own, Cosmos's `Clipboard`, `variant="button"`, over the header's end. The groups are a `TagInput` with `suggestions`. `TypedCount` leaves `src/components/actions/ActionDialog.tsx` for `src/components/TypedCount.tsx`, with its two texts as props; `ActionDialog` and `SilenceDialog` keep theirs word for word. `StepTitle({ n, title, note })` draws the number and an `h3`. The form's state lives in the panel. Step 3 shows the paragraph for a Supervision that cannot test.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(probes): prepare a probe in a panel`.

### Task 4: the buttons, the browser, the docs

**Files:** modify `src/pages/Hosts.tsx`, `src/pages/host/Probes.tsx`, `README.md`, `CLAUDE.md`; create `tests/e2e/add-probe.spec.ts`; test `src/pages/Hosts.test.tsx`, `src/pages/host/Probes.test.tsx`.

- [ ] **Step 1: Write the failing tests.** `Add a probe` is on the Groups tab for an operator, not on the Hosts tab, and nowhere for a viewer. With no tabs (the groups' route absent) it is on Hosts. While the groups are asked, it is not there yet: it must not jump from one place to the other. With `CAN_NOTHING` it is there. On a host's Probes it opens on `Some hosts` with that host. A role that becomes viewer closes the panel.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement** with `useRole().canRead`, not `OperatorButton`: it needs nothing of the source. The panel is loaded with `lazy()`, so the Hosts page does not carry it; `make test-build` checks the chunks.
- [ ] **Step 4: The browser.** Copy the lines for `fn_compute` and read the clipboard; the same from `io07`; axe on the panel, dark and light, at 1440 and 390 px; a viewer has no button.
- [ ] **Step 5: Docs.** README: Groups and Host page entries, the live-site list. CLAUDE.md: the two files of `src/data/`.
- [ ] **Step 6: Run** the four checks. Compare with `button-2560`, `button-390`, `hosts-2560`, `hosts-390`, and `foot-2560`, `foot-off-2560`, `foot-390-end` for the footer. Steps 3 and the segmented control come later.
- [ ] **Step 7: Commit** `feat(hosts): open the panel from Hosts and from a host`, then open the pull request.

---

## M2: not checked

| File | Change |
|---|---|
| `src/data/{wire,model,checks,systemStates,production}.ts`, `src/data/normalize/{supervision,index}.ts` | the third result |
| `src/live/{reads,index}.ts` | the list checked, and a host read again when it changes |
| `src/pages/host/{Probes,ProbesSummary,TodoCard}.tsx`, `src/pages/hosts/GroupsTab.tsx` | where it shows |
| `src/sim/promEval.ts` (new), `src/sim/{checks,supervision,world,director}.ts`, `src/sim/index.ts`, `src/sim/serialize/{index,supervision,exporters}.ts`, `src/app/Director.tsx` | the demo |
| `lab/site/site.ts`, `lab/site/http/{supervision,exporters}.ts` and their tests, `lab/reference/README.md` | the lab, proposals 9 and 10 |

### Task 5: the result, from the wire to a host's pages

**Interfaces:**
- Produces:
  - `SupervisionHostDetail.summary.not_checked?: string[]`, the same on each host of `SupervisionHosts`: optional, today's pack has none
  - `ProbeResult.notChecked: boolean`; `Host.notChecked: string[]`, empty when the site does not say. It is read from Supervision's list whatever the state: `errorsOf` in `normalize/index.ts` reads the errors of a host in error or in maintenance only, and these hosts are `ok`
  - `allPassed(probes)`: unchanged. `nothingFailed(probes): boolean`: one passed at least, none failed, and each other one not checked
  - `checkLabel('check_prometheus@gpu_memory_temperature')` is `GPU memory temperature`; `checkLabel('ssh_check_fs_usage@var')` is `Filesystem usage (var)`
  - `checkShort` of the two is `prometheus` and `fs_usage@var`

- [ ] **Step 1: Write the failing tests.**
  - `normalize`: `exit_code: 3, error: false` is `ok: null, notChecked: true`, with its output. `exit_code: 3, error: true` is a failure. `exit_code: null, error: true` is a failure. A check that did not run is `ok: null, notChecked: false`.
  - A host `ok` in the summary with `not_checked: ['x']` in the list has `notChecked: ['x']`. A list where `not_checked` is no list of texts fails the read, as `failed` does (`src/live/reads.ts`). A probe that goes to not checked reads an open host again (`checks` in `src/live/index.ts`).
  - The tile: `10 of 11 passed, 1 not checked`, green. With one never run: `9 of 11 passed, 1 not checked`.
  - `production`: ten passed and one not checked ends the probe step, whose line says "Node temperature was not checked"; the same with that probe in the latched error, or in one from the seven days before the host was taken out, or since, leaves the step to do, with the spec's sentence; one failed and one not checked does not; all not checked does not; one never run does not.
  - `Probes`: the order failed, not checked, unknown, passed; the badges `1 failed` and `1 not checked` side by side; no `All passed`. `ProbesSummary` has the amber badge.
  - `checkLabel` upper-cases `gpu`, `cpu`, `bmc`, `ib` and `ssh`, wherever they are in the name.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data src/pages/host`. Expected: FAIL.
- [ ] **Step 3: Implement.** Read every use of `.ok` and of `allPassed` (`grep -rnE '\.ok\b|allPassed' src --include='*.ts' --include='*.tsx'`), `src/live/latched.ts` among them. The list's words come from a `LabelsProvider` around `HealthCheckList`, with `WARN` as `Not checked`: check in the browser that the other words are unchanged.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(probes): show a probe that was not checked`.

### Task 6: the demo

**Interfaces:**
- Produces:
  - `src/sim/promEval.ts`: `demoValues(w: World, query: string, t: number): Map<string, number[]>`, the values by host; throws `DemoQueryError` with the spec's sentence. It reads the series of `HOST_SERIES` and `GPU_SERIES`, alone or in `max by (host) (…)`, with matchers read as `coveredSelectors` reads a rule's
  - `World.prometheusDownAt: number | null`, `stopPrometheus(w: World, down: boolean): void`
  - `SimHost.sup.notChecked: Record<string, string>`, the output by probe, beside `failed`
  - `Director.stopPrometheus(on: boolean)`, `DirectorState.prometheusDown`
  - `GROUP_CHECKS`: `fn_gpu` gets `check_prometheus@node_temperature`, the spec's second example, above 95. The query is one constant in `src/data/promql.ts`, which the panel's example uses too

- [ ] **Step 1: Write the failing tests.**
  - On a new world and at every step of the three scenarios, no host fails `check_prometheus@node_temperature`.
  - With the query's threshold at 20, a pass latches one error and drains the node, with the probe's whole name in the reason.
  - Prometheus stopped, then a pass of the 64 GPU hosts: `notChecked` on each powered one, no event, no drain, state `ok`. A host latched before stays latched. Started again, the next pass passes.
  - A GPU host that boots or has no power: not checked, "No value for g013 in Prometheus".
  - Prometheus stopped, `queryRange`, `queryGpuRange`, `queryGpus` and `queryCovered` reject with "Prometheus does not answer", and `rules` keeps its last answer with that failure.
  - `Probe now` on a host with one not checked ends with "10 of 11 passed, 1 not checked" (`src/sim/supervision.ts:307`).
  - `previous()` after `Stop Prometheus`: the switch is replayed as `Freeze Operation data` is, before, between and after the steps, and does not count as a step of autoplay.
  - `probe_ok` has no line for a probe not checked, and `probe_not_checked` is 1.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim`. Expected: FAIL.
- [ ] **Step 3: Implement.** The arguments are split once, when the world is made. In the Director, the two loops that skip `freeze` moves and the search of the next step skip both switches. `determinism.test.ts` says whether the random sequence moved: the probe draws nothing.
- [ ] **Step 4: Run** the same, then `./devctl run pnpm vitest run src lab`. Expected: PASS once the tests that count a GPU host's checks say 11 for 10, and those that list them have the new one. Among them: `src/sim/{checks,supervision}.test.ts`, `src/sim/serialize/supervision.test.ts`, `src/pages/host/{Probes,ProbeSources}.test.tsx`, `src/pages/host/probeSources.test.ts`, `src/pages/hosts/GroupsTab.test.tsx`. Any other failure is a regression.
- [ ] **Step 5: Commit** `feat(sim): play a probe on a Prometheus query`.

### Task 7: the groups, the lab, the proposals

- [ ] **Step 1: Write the failing tests.** Groups: "Not checked on 64 hosts" on the chip of `fn_gpu`, in amber, read by a screen reader; not on the same probe of another group; it counts the group's own hosts; nothing when none. Lab, `lab/tests/config.test.ts`: with the proposals on, `not_checked` and the probe; with them off, neither, in the host, the list, the summary and the exporter.
- [ ] **Step 2: Implement.** The serializers take `proposed: boolean`, required: the simulator passes true, the site what `Proposed.on()` says. The exporters' handler gets `Proposed` too.
- [ ] **Step 3: Proposals 9 and 10** in `lab/reference/README.md`, as proposal 6 is written: what the pack does today, the change file by file, an example. Render or run what can be, on a copy of the role's files.
- [ ] **Step 4: Docs.** README: Probes, Groups, the Director, "The BlueBanquise rules the UI keeps" (not touched: "not checked" is a proposal, and the text says so).
- [ ] **Step 5: Run** the four checks, and `make lab-packs`: no new difference. Compare with `silent-not-2560` and `silent-not-390`; the probe is "Node temperature" here. The loop takes up to 30 minutes to reach every host: stop Prometheus, then `Probe now` on the 64 hosts from Slurm's or Operations' menus.
- [ ] **Step 6: Commit** `feat(hosts): count the hosts a probe did not check`, and the docs apart, then open the pull request.

---

## M3: a query, tried first

| File | Change |
|---|---|
| `src/data/trial.ts` (new), `src/data/promql.ts` | the answers read, the verdict, the queries |
| `src/data/{source,wire,model}.ts`, `src/data/normalize/supervision.ts` | `queryTrial`, `queryTrialPast`, `queryProbeScripts` |
| `src/live/{queries,reads,index,checks}.ts`, `src/sim/index.ts`, `src/sim/serialize/supervision.ts` | the two sources |
| `src/data/{source,useRangeQuery,useGpuQuery}.test.tsx` | their full doubles of `DataSource`; the same in M4 |
| `src/components/probes/{QueryFields,QueryTrial}.tsx`, `useTrial.ts` (new) | step 1 and 3 |
| `lab/tests/trial.promtool.yml` (new), `lab/lab.sh` | the queries under promtool |

**Moved here from M1**, which had no use for them: `folded` in `ProbeEntry` and `quoteArg`, both in `src/data/probeLines.ts`, with their tests of task 1 (the folded query that reads back on one line, and its split into arguments). `TypedCount.tsx` exists since M1, in `src/components/`.

### Task 8: the queries and the verdict

**Interfaces:**
- Consumes: `hostOf`, `hostLabelOf`, `escapeRegex`, `Reach`
- Produces:

```ts
// promql.ts
export type Side = 'above' | 'below';
export function trialPastQuery(query: string, side: Side, label: string, names: string[]): string;
export function trialFailedQuery(query: string, side: Side, threshold: number): string;
/** The names in lots whose text, encoded for an address, is 4000 characters at most. */
export function nameLots(names: string[], label: string): string[][];

// trial.ts
export type ProbeQuery = { query: string; side: Side; threshold: number };
export type TrialNow = { label: string | null; values: ReadonlyMap<string, number> };
export type TrialPast = { points: [t: number, value: number][]; failed: ReadonlyMap<string, number> };
// wire.ts: what `query` answers to any expression
export type PromAnyResponse = { status: 'success'; data: { resultType: 'vector' | 'matrix' | 'scalar' | 'string'; result: unknown[] } };
/** The query answers, but not one value for each host: the message is for the reader. */
export class TrialRefused extends Error {}
export function readTrial(answer: PromAnyResponse, hosts: string[], known: ReadonlySet<string>, rules: HostRules): TrialNow;
export type Verdict = { intent: 'success' | 'warning' | 'danger'; lines: string[]; failing: string[]; missing: string[] };
/** `running` are the hosts whose `Host.slurm` is `alloc` or `mix`: a live site gives it without its jobs. */
export function verdictOf(q: ProbeQuery, now: TrialNow, reach: Reach, running: ReadonlySet<string>): Verdict;
```

- [ ] **Step 1: Write the failing tests.**
  - Each row of the spec's two tables, word for word: one host, several, all of them drained, 12 of them, none.
  - `NaN` is no value; `+Inf` above 95 fails. A value equal to the threshold passes, both sides.
  - Only the chosen hosts count: several values, or another label, on a host nobody chose, refuse nothing.
  - `instance="g001:9400"` is g001, and `label` is `instance`. `instance="g001-bmc:9290"` is no host. A scalar and a string are refused as a number of their own, a matrix as a range, and an empty vector is "No value…".
  - "They are busy…" for `node_load1`, `node_cpu_seconds_total`, `instance:node_memory_used:percent` and `DCGM_FI_DEV_GPU_UTIL_RATIO` when every failing host runs a job, and the other sentence with its count when some do; not for a temperature, nor when all are idle.
  - `trialPastQuery('foo # note', …)` has a line break before its first closing parenthesis. A name with a dot is escaped twice: once for the regex, once for the string.
  - 384 names `c001` are one lot; 488 names of 39 characters are seven or so, each `query_range` address under 8000 characters whole, with a query of 1000.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/trial.test.ts src/data/promql.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `below` uses `min` for `max` and `<` for `>`. A query over 1000 characters is refused in the form.
- [ ] **Step 4: promtool.** `lab/tests/trial.promtool.yml` holds the queries as `promql.ts` writes them, and `src/data/promql.test.ts` compares the two texts, so they cannot part. Series every 30 minutes over 7 days: two GPUs of a host, one host over the threshold on 2 passes, one that stops half way, `g0011` beside `g001`, and one named by `instance` with a port. Expected: the highest of `g001|g002` ignores `g0011`; the counts are 2 and nothing; none of the chosen hosts gives an empty answer. On 7 days, Prometheus 3 gives 336 points and Prometheus 2 gives 337, since 3 leaves the start of the range out: no count of the file may depend on the first point. `lab_check` mounts the file, which is outside the render, and runs `promtool test rules` on it with both images.
- [ ] **Step 5: Run** the tests and `make lab-render lab-check`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(probes): judge a query before it is a probe`.

### Task 9: the two sources, and the scripts installed

**Interfaces:**
- Produces, on `DataSource`:
  - `queryTrial(q: { query: string; hosts: string[]; end: number } & Abandonable): Promise<TrialNow>`
  - `queryTrialPast(q: ProbeQuery & { hosts: string[]; label: string; end: number } & Abandonable): Promise<TrialPast>`
  - `queryProbeScripts(): Promise<ProbeScripts>`, `type ProbeScripts = { scripts: ProbeScript[]; test: boolean }`. It rejects for a viewer, and with an `absent` `ReadError` on a site without the route
- `SupervisionProbes` in `wire.ts`, `fromSupervisionProbes` in `normalize/supervision.ts`

- [ ] **Step 1: Write the failing tests.** Live: the bare query is asked, with `time`, and a scalar and a matrix reach `readTrial`: the check of the other queries takes a vector only; a 400 of Prometheus gives its own message; the lots are asked through the gate and their points joined by the highest, or the lowest; the signal stops them; the two halves of the past fail together. `queryProbeScripts`: the 404 rules of `createProbeGroups`, whose code both use. A `usage` starts with the script's name, which the model drops; `ssh_gather` is dropped too. Simulator: at one exact time of the seeded world, a count near 317 of 384 on `node_load1` above 60. The load moves from one second to the next, so the test fixes the time and keeps the number it finds; `DCGM_FI_DEV_MEMORY_TEMP_CELSIUS` alone is refused for several values; `rate(x[5m])` says what the demo reads. The script list has `check_prometheus`, and `test: false`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/live src/sim src/data`. Expected: FAIL.
- [ ] **Step 3: Implement.** The step of the past is `30 * 60_000`. The simulator answers in wire format from `demoValues`, and `rangeSeries` gives the past. Measure 384 hosts over 7 days in the browser: above 200 ms, compute one point in two for the demo and say so in the code. `check_prometheus` stays out of `PACK_SCRIPTS`, since today's pack does not ship it: it is in the lists of the demo and the lab, and `Probe of the pack` never offers it.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(data): ask Prometheus what a probe would say`.

### Task 10: the form, the trial, the guard

**Interfaces:**
- Produces: `useTrial(q: ProbeQuery | null, hosts: string[]): { state: 'idle' | 'asking' | 'done' | 'refused' | 'silent'; now: TrialNow | null; past: TrialPast | 'asking' | Error | null; message: string | null; run(): void }`

- [ ] **Step 1: Write the failing tests**, with fake timers:
  - The first example, on `fn_gpu`: the verdict, the chart's name, "No pass would have failed.", the lines.
  - `node_load1` above 60 on `fn_compute`: the red verdict, the busy sentence, 9 hosts then `Show them all`, no lines. "317" typed shows them, "316" does not. A threshold of 61 empties the field and hides them at once, before the new answer.
  - An answer to an older form, arriving late, changes nothing. A snapshot of the cluster every 5 s asks nothing again: `hosts` is compared by its names.
  - Enter asks now. The panel closed gives up the questions.
  - Refused: the message under Query, no lines. Silent: "BBUI could not try this query…", and the lines, behind the number of hosts above 16.
  - The past fails: its place says why, the verdict and the lines stay.
  - No `check_prometheus` in the site's list, or no list: the trial is there, step 4 has the spec's sentence. While the list is asked: neither the sentence nor the lines.
  - A group nobody knows: no trial, the sentence of step 2, and the lines.
  - Names: `Gpu temp` refused; `x@y` refused; 41 characters refused.
  - Hosts named by `instance`: the sentence of proposal 9.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/probes`. Expected: FAIL.
- [ ] **Step 3: Implement.** The segmented control arrives, with two kinds. What both kinds share, the hosts and the groups, stays when the kind changes. The chart is `LineAreaChart` with one `referenceLines`, whose label is "fails above 95"; its axis always holds the threshold. The guard is `TypedCount`, on the number that would fail, or on the number chosen when nothing was tried.
- [ ] **Step 4: Run** the same, and `src/components/actions`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(probes): try a query on the hosts it would check`.

### Task 11: the lab, the browser, the docs

- [ ] **Step 1: Lab.** `GET /api/probes` with the proposals on, 404 with them off, 403 for a viewer. Over the relay, on the real Prometheus: a query of the first example gives 64 hosts, and a bad one its message. In a browser, live mode: the same trial, and with the proposals off no lines.
- [ ] **Step 2: End to end.** The nodes of `node_load1` above 60, by keyboard alone: the test reads the number on the page, then types it; `Stop Prometheus`, then the sentence; no request, no event and no entry in the journal after a trial; axe on the panel with a red verdict, dark and light, 1440 and 390 px.
- [ ] **Step 3: Proposal 12** in `lab/reference/README.md`, with `test` described as proposal 11's. **Docs:** README (the panel, the demo's queries, a live site), CLAUDE.md (`trial.ts`, `promEval.ts`).
- [ ] **Step 4: Run** the four checks. Compare with `prom-2560`, `prom-bad-2560`, `prom-390`, `prom-390-end`, `prom-bad-390`.
- [ ] **Step 5: Commit** `test(probes): try a query in the lab and in the browser`, the docs apart, then open the pull request.

---

## M4: one probe, once

The demo and the lab only: BBUI does not act on a live site's packs yet. Ask me before starting: the notes of the design, in the batch worktree's folder of this plan, have to be read first.

### Task 12: the simulator and the lab

**Interfaces:**
- Produces:
  - `DataSource.testProbe(q: { host: string; probe: string; args: string } & Abandonable, user: string): Promise<ProbeTest>`
  - `type ProbeTest = { ok: boolean | null; exitCode: number | null; tookMs: number; output: string }`, `ok: null` for not checked
  - `POST /api/hosts/:host/test` on the site, its job in `api/jobs/:job` with `result`; `test: true` in `GET /api/probes`

- [ ] **Step 1: Write the failing tests.** On c017, `ssh_check_dmesg_errors` fails with its output; the events, the journal, `failed`, `last`, `latched`, the drain and the alerts are the same objects before and after. A host in maintenance and one in error can be tested. `check_prometheus` with a threshold of 20 fails, and stopped it is not checked. A script that is not installed, `../x`, `ssh_gather` and an unknown host are refused. A viewer is refused. The site: 202, then the job; 400, 403 and 404 as the other routes; one `AUDIT` line.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim lab/site`. Expected: FAIL.
- [ ] **Step 3: Implement** on `failures`, given one probe and its arguments, 600 ms later on the world's clock. The site keeps its test jobs beside the world and not in `w.actions`, drops them on a reset, and draws nothing from `w.rand` for their ids. Only the site writes the `AUDIT` line. In the demo a Reset cluster rejects the promise, which would never settle. The live source refuses the call as it does the actions.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(sim): test one probe without a trace`.

### Task 13: the two panels

**Files:** create `src/components/probes/{TestProbePanel,PackTrial}.tsx`; modify `src/pages/host/Probes.tsx`, `AddProbePanel.tsx`.

- [ ] **Step 1: Write the failing tests.**
  - The button is `Test a probe` where `can.actions` and `test` are true, else `Add a probe`. It does not change under the pointer while the list is asked.
  - The arguments start with those the host has, and "fn_compute sets crit on this host." stays when they are edited. A probe the host does not have starts with none.
  - `Run`, then the badge, "exit code 2, in 0.6 s", the output; `Run again`. A change of the form keeps the result and says which arguments it had.
  - `Add it to a group…` opens the other panel with the probe and the arguments, on Groups; closed, the focus is on the host's button.
  - In step 3: the first four hosts of step 2, at most 16, "17 hosts: 16 at most."; nothing runs before `Try it`; the lines ask for the number of hosts until something was tried; one that rejects has its reason in its row and the others go on; the two verdicts of the mockup.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/components/probes src/pages/host`. Expected: FAIL.
- [ ] **Step 3: Implement.** The results are an `AppTable`, `place="card"`, with its phone lines. The verdict is a live region.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: Commit** `feat(host): test a probe on a host`.

### Task 14: the browser, the docs

- [ ] **Step 1: End to end.** Test on c017 and on four hosts: the watch list, the bell and the Journal have nothing new. axe on the narrow panel and on the results, dark and light, 1440 and 390 px.
- [ ] **Step 2: Proposal 11** in `lab/reference/README.md`, as the spec has it. README: Host page, roles.
- [ ] **Step 3: Run** the four checks. Compare with `test-2560`, `pack-2560`, `test-390`, `pack-390`.
- [ ] **Step 4: Commit** `test(host): test a probe in the browser`, the docs apart, then open the pull request.

---

## M5: a script of the site

### Task 15: the skeleton

**Files:** create `src/data/probeScript.ts`, `src/components/probes/ScriptHelp.tsx`; test beside them; modify `AddProbePanel.tsx`, `README.md`, `CLAUDE.md`, `docs/cosmos-ports.md`.

**Interfaces:**
- Produces: `scriptSkeleton(name: string): string`, `installLine(name: string): string`, `scriptNameError(name: string, installed: readonly string[]): string | null`

- [ ] **Step 1: Write the failing tests.** The skeleton of `ssh_check_site_health` is the mockup's, with `< /dev/null` on the command. One without `ssh_` reads the host's name first (`HOST="$1"`) and has no `sudo -n`. Refused: a name with a `/`, a space or a `-`, one already installed, one of the pack's own, `ssh_gather` included. The words on 3 are there with `check_prometheus` in the site's list only. `Copy the script` gives the skeleton. The sentence for a site without the list.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/data/probeScript.test.ts src/components/probes`. Expected: FAIL.
- [ ] **Step 3: Implement.** Then run `bash -n` on both skeletons, and each once with a command that passes and one that fails: 0 and 2.
- [ ] **Step 4: Run** the same. Expected: PASS.
- [ ] **Step 5: The browser and the docs.** axe on the third kind. README: the panel. `docs/cosmos-ports.md`: `copyValue` on `CodeBlock`.
- [ ] **Step 6: Run** the four checks. Compare with `script-2560` and `script-390`.
- [ ] **Step 7: Commit** `feat(probes): help write a probe script`, then open the pull request, which ends #122.

## Before each pull request

1. Merge `origin/main`, then the four checks again.
2. A review of the whole branch, on the Review Focus first. Base BBUI reads what touches `src/sim/`, `lab/` and `server/`.
3. The screenshots beside the mockup, at 2560 and 390 px, dark and light. A difference that is not in the spec goes to me before the merge.
4. After the merge, rebuild the demo.

## What it leaves

| What | Where it goes |
|---|---|
| Writing the lines in the inventory | #138 |
| Sending proposals 9 to 12 | #137, with my go-ahead |
| The test on a live site | With BBUI's actions in live mode |
| Changing the threshold of a probe in place | Only if a site asks |
