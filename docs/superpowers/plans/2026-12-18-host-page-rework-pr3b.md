# Host page rework, PR 3b: the verdict, its colour setting and the header, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The host page's header says the host's verdict beside its name, large and coloured, with one line that explains it. Open in moves into the header. The verdict's colour out of production is a site setting.

**Architecture:**
- `verdictOf` in `src/data/verdict.ts` is a pure function of the host's input, its running jobs, the colour setting and a clock formatter. It reads `productionOf`, `toHandle` and, for `worst`, 3a's `systemStates`.
- The setting `hosts.verdictColor` follows `slurm.partitionsLayout` end to end.
- `HostPageHeader` draws direction B's four rows:
  - the breadcrumb and the actions;
  - the icon tile, the name, the verdict and the claim line;
  - the `why` line;
  - the meta, then Open in as four icon buttons.
- The Open in card goes.

**Tech Stack:** React 19, TypeScript, Cosmos 0.14.0, Tailwind 4, Vitest, Playwright. Containers only: `make …` and `./devctl …`, never pnpm on the host.

**Spec:** `docs/superpowers/specs/2026-12-18-host-page-rework-design.md`: §2 (the verdict), §3 (the header's title row, `why` line and meta row; the tiles shipped in #88), §8 (the setting). Delivery item 3, second half.

## Global Constraints

**The verdict**
- **Texts:**
  - `In production`;
  - `Out of production: N to fix`, or `Out of production` when N is 0;
  - `State unknown`.
- **N is `toHandle(input)`.**
- **Intents:**
  - `in` is `success`;
  - `unknown` is `neutral`;
  - `out` follows `hosts.verdictColor`:
    - `risk` (the default) is `danger` when fresh Slurm says `idle`, `mix` or `alloc`. It is also `danger` when a `critical` alert is `firing` (not silenced) and `detail.store.claim` is null. Otherwise it is `warning`.
    - `amber` is always `warning`.
    - `worst` is `danger` when any `systemStates(input, when)` intent is `danger`, else `warning`.
- **Icons:**
  - `in`: `CircleCheck`;
  - `out`: `TriangleAlert`, or `OctagonAlert` when the intent is `danger`;
  - `unknown`: `CircleHelp`.

  The verdict always has its icon and its words. Colour is never the only cue.

**The `why` line**
- **Out of production:** up to three parts, in this order, joined by `; `:
  1. **The Supervision cause, when Supervision's data is fresh:**
     - with an error, the Supervision tile's reason (`systemStates(…).supervision.reason`), for example `Kernel errors (dmesg) failed 3 h ago`;
     - in maintenance, `in maintenance by <who> <durationText> ago`, or `in maintenance` when the record is missing.
  2. **The Slurm cause, when Slurm's data is fresh:**
     - `drained by <who>` (`slurmReasonParts`), or `drained` when nobody is named;
     - `down`.
  3. **`still takes jobs`**, when fresh Slurm says `idle`, `mix` or `alloc`.

  c017 gives `Kernel errors (dmesg) failed 3 h ago; drained by supervision`. c330 gives `BMC answers (bmc) failed 2 h ago; still takes jobs`.
- **In production:**
  - `No job running`;
  - `Running 1 job (<name>, <user>)`;
  - `Running N jobs (<name>, <user> + M more)`, where the first job named is the newest start and M is N − 1.
- **State unknown:** `noFreshData(pack, dataAt(input, pack), when)` for the pack `productionOf` names.

**The setting**
- `hosts.verdictColor`: `risk` | `amber` | `worst`, default `risk`.
- The problem string is `hosts.verdictColor must be risk, amber or worst`. `hosts` joins the known sections of the unknown-key warning.
- **Settings › Configuration:**
  - a section titled `Host page`, with one row `Verdict colour out of production`;
  - a `SegmentedControl` with `By risk`, `Always amber` and `Worst system`;
  - the help text: `By risk: red while the node still takes jobs, or a critical alert fires and nobody is on it; amber otherwise.`
  - Admin only, like every Configuration setting.
- **Deployment:**
  - `docker/config.json.template` gets `"hosts":{"verdictColor":"${BBUI_HOST_VERDICT_COLOR}"}`;
  - the Dockerfile's ENV gets `BBUI_HOST_VERDICT_COLOR=risk`, and the Makefile's `BBUI_VARS` gets it too (`tests/make/run-env.sh` checks the two agree);
  - the README's variable table documents it.
- **Its own block:** each new config key goes in a block of its own in every file. Do not interleave it with `slurm` lines: the Settings refactor edits the same files.

**The header (direction B)**
- **Row 1:** the breadcrumb `Hosts › <name>`, then the actions at the end: `TimeRangeControls` and `NodeMenus`, as today.
- **Row 2:**
  - a 52 px icon tile, rounded, tinted by the verdict's intent (background about 20 % of the intent colour, icon in the intent colour);
  - the `h1` name, then a 1 px vertical divider, then the verdict text at the `h1`'s size and weight, in the intent's colour;
  - then `ClaimLine`, unchanged, on the same row. The row wraps on a narrow page.
- **Row 3:** the `why` line, in the secondary text colour.
- **Row 4:**
  - first the meta: `<group> · <os> · rack <rack> · <ip>`;
  - then at the end `Open in`, and four outline icon buttons (size `sm`) named `Open in Grafana`, `Open in Loki`, `Open in Prometheus` and `Open in Alertmanager`;
  - each keeps today's target, and Loki keeps today's tooltip `Opens the host's logs in Grafana Explore.`.
- **Below 56 rem of page width,** the actions go under the header, as today's container query does.
- **The Open in card goes.**
- **The 10.4 Alertmanager group** in the Actions menu is `NodeMenus`'s. The header only renders `NodeMenus`, and must not drop anything it draws.

**Process**
- Commits are Conventional Commits, in English, in the maintainer's voice, with no tool attribution and no trailer. Write the message to a file and commit with `git commit -F`. Never amend, rebase or force-push.
- **Checks:**
  - one file: `./devctl run pnpm vitest run <file>`;
  - everything: `make check`;
  - e2e: `UID=$(id -u) GID=$(id -g) flock /tmp/claude-1000/s/910800352597/scratchpad/bbui-e2e.lock make test-e2e`.

## Review Focus

1. **A claimed c017 with its critical alert firing.** It stays amber under `risk`, because someone is on it. Unclaimed, it turns red. Pinned in Task 1.
2. **A silenced or pending critical alert** does not make the verdict red under `risk`: only `firing` counts. Pinned in Task 1.
3. **Stale Slurm.** The `why` line drops the Slurm cause and `still takes jobs`, and `risk` does not count an Idle state it cannot trust. Pinned in Task 1.
4. **A config file with `hosts.verdictColor: "red"`.** The app warns and keeps `risk`. It does not crash or drop the rest of the file. Pinned in Task 2.
5. **A narrow page.** At 390 px the title row wraps, and nothing scrolls sideways. Pinned in Task 4's e2e.

---

### Task 1: `verdictOf`

**Files:**
- Create: `src/data/verdict.ts`, `src/data/verdict.test.ts`

**Interfaces:**
- Consumes:
  - `productionOf`, `toHandle`, `slurmReasonParts`, `noFreshData`, `dataAt`, `isStale` and `SLURM_UP`, all from `src/data/production.ts`;
  - `systemStates` (`src/data/systemStates.ts`);
  - `durationText` (`src/data/age.ts`);
  - `SlurmJob` (`src/data/model.ts`).
- Produces:

```ts
export const VERDICT_COLORS = ['risk', 'amber', 'worst'] as const;
export type VerdictColor = (typeof VERDICT_COLORS)[number];
export type VerdictIntent = 'success' | 'warning' | 'danger' | 'neutral';
export interface Verdict {
  state: 'in' | 'out' | 'unknown';
  text: string;
  intent: VerdictIntent;
  why: string;
}
export function verdictOf(
  input: HostInput,
  running: SlurmJob[], // the host's running jobs, newest start first, as the page holds them
  color: VerdictColor,
  when: (t: number) => string
): Verdict;
```

- [ ] **Step 1: Write the failing tests** in `src/data/verdict.test.ts`.
  - **Inputs:** build them from `hostFixture` (`src/pages/host/fixtures/hosts.ts`, with fixtures `c017`, `c330` and `c001`). Use `when = (t) => 'T'`. Change one field of a fixture where a case needs it, for example `detail.store.claim = null`, or an alert's `state`.
  - **Cases:**
    - **`says In production, Out of production: N to fix and State unknown`.**
      - `c001` reads `In production` / `success`.
      - `c017` reads `Out of production: 2 to fix`.
      - A fixture whose Supervision is stale (`never-supervision`) reads `State unknown` / `neutral`, and its `why` is `noFreshData`'s sentence.
    - **`N is toHandle`:** for c017 and c330, `text` holds `toHandle(input)`. With a `toHandle` of 0 (an input where it is 0), the text is exactly `Out of production`.
    - **`risk`:**
      - c330 (Idle) gives `danger`;
      - c017 as seeded, claimed by mlefevre, gives `warning`;
      - c017 with `store.claim = null` gives `danger` (its critical alert fires);
      - c017 with no claim and its critical alert `silenced` gives `warning`;
      - the same with the alert `pending` gives `warning` (Review Focus 1 and 2).
    - **`amber`:** c330 gives `warning`.
    - **`worst`:** c017 gives `danger`, since its Supervision tile is `danger`. An out-of-production input with no `danger` tile gives `warning`: c017-mockup in maintenance, if its tiles have no danger. Otherwise build one.
    - **`why`:**
      - c017 gives exactly `Kernel errors (dmesg) failed 3 h ago; drained by supervision`;
      - c330 gives exactly `BMC answers (bmc) failed 2 h ago; still takes jobs`;
      - c001 with no job gives `No job running`;
      - c001 with one job gives `Running 1 job (nemo_ocean, fpetit)`;
      - c001 with three jobs gives `Running 3 jobs (nemo_ocean, fpetit + 2 more)`.
      - Use literal `SlurmJob` values for the jobs.
      - If a fixture's age differs from the mockup's ("3 h", "2 h"), assert the age the fixture gives. The words and the order are what is pinned.
    - **`stale Slurm`:** c017 with Slurm's data stale (`stale-slurm`, or its `sources` aged) has a `why` with neither `drained` nor `still takes jobs`, and `risk` does not read its state (Review Focus 3).
- [ ] **Step 2: Run them and see them fail:** `./devctl run pnpm vitest run src/data/verdict.test.ts`. They fail because the module is missing.
- [ ] **Step 3: Implement** `src/data/verdict.ts`. The Supervision error part reuses `systemStates(input, when).supervision.reason`. Do not copy its rule.
- [ ] **Step 4: Run them and see them pass:** the same command, then `make check`.
- [ ] **Step 5: Commit** `feat(host): say a host's verdict, its colour and why`.

### Task 2: the setting `hosts.verdictColor`

**Files:**
- Modify:
  - `src/config.ts`: the `hosts` section, default, validation and known sections. Import `VERDICT_COLORS` and `VerdictColor` from `src/data/verdict.ts`.
  - `src/app/configOverrides.ts`: the overrides type, `loadOverrides`, `applyOverrides` and `configFile`.
  - `src/pages/settings/useConfigDraft.ts`: `export const VERDICT_COLOR = 'hosts.verdictColor'`, `appliedValues`, `check`, and a branch in `save`.
  - `src/pages/settings/ConfigurationTab.tsx`: the `Host page` section.
  - `docker/config.json.template`, `Dockerfile` (ENV), `Makefile` (`BBUI_VARS`) and `README.md` (the variable table only).
- Tests: `src/config.test.ts`, `src/app/configOverrides.test.ts`, `src/pages/settings/useConfigDraft.test.ts`, `src/pages/Settings.test.tsx`.

**Interfaces:**
- Consumes: Task 1's `VERDICT_COLORS` and `VerdictColor`.
- Produces: `Config.hosts.verdictColor: VerdictColor`, read through `useConfig()`.

Follow `slurm.partitionsLayout` in each file. `grep -rn partitionsLayout src docker Dockerfile Makefile README.md` lists every place it goes through.

- [ ] **Step 1: Write the failing tests**, each next to its `partitionsLayout` counterpart:
  - **`config.test.ts`:**
    - the default is `{ verdictColor: 'risk' }`;
    - `amber` and `worst` load;
    - `"red"` keeps `risk` and warns with exactly `hosts.verdictColor must be risk, amber or worst`, while the rest of the file still loads (Review Focus 4);
    - an unknown key under `hosts` warns as the other sections do.
  - **`configOverrides.test.ts`:** an override `worst` applies, an invalid one is ignored, and `configFile` writes it.
  - **`useConfigDraft.test.ts`:** setting `hosts.verdictColor` to `amber`, then saving, gives overrides with `hosts: { verdictColor: 'amber' }`.
  - **`Settings.test.tsx`:**
    - as admin, Configuration shows `Host page` and `Verdict colour out of production`, with the three options and the help text;
    - choosing `Worst system`, then Save, stores it;
    - a non-admin sees no Configuration, as today.
- [ ] **Step 2: Run them and see them fail.** Run the four files with `./devctl run pnpm vitest run …`.
- [ ] **Step 3: Implement.** Add the ENV line and the `BBUI_VARS` entry together: `tests/make/run-env.sh`, which runs in `make check`, fails if they disagree.
- [ ] **Step 4: Run them and see them pass,** then `make check`.
- [ ] **Step 5: Commit** `feat(settings): the verdict's colour out of production`.

### Task 3: the header

**Files:**
- Modify:
  - `src/pages/host/HostPageHeader.tsx` (rewrite) and `HostPageHeader.test.tsx`;
  - `src/pages/Host.tsx`: pass `jobs={running}` to the header;
  - `src/components/ExternalLinkButton.tsx`: an icon-only form;
  - `src/pages/host/OverviewTab.tsx`: drop `OpenIn`;
  - `src/pages/host/OverviewRight.test.tsx`: the OpenIn tests move to the header test;
  - `src/pages/Host.test.tsx`: the region order loses `Open in`, and `to handle` becomes `to fix`;
  - `docs/cosmos-ports.md`: the `PageHeader` row.
- Delete: `src/pages/host/OpenIn.tsx`.

**Interfaces:**
- Consumes: Task 1's `verdictOf`, and Task 2's `useConfig().hosts.verdictColor`.
- Produces:
  - `HostPageHeader` gains the prop `jobs: SlurmJob[]`, the host's running jobs. The name avoids its existing `running` prop.
  - `ExternalLinkButton` gains `icon?: LucideIcon`. With it, the button is an outline, `sm`, icon-only `IconButton` named `aria-label ?? label`. The toast `Would open <url>` stays in this one component.

- [ ] **Step 1: Write the failing tests** in `HostPageHeader.test.tsx`:
  - **c017:**
    - the `h1` is `c017`;
    - `Out of production: 2 to fix` follows it on the same row;
    - the `why` line reads exactly the Task 1 string;
    - the claim line shows `mlefevre`.
  - **c001:** `In production`, then `No job running` with no jobs, and `Running 1 job (…)` with one.
  - **The icon tile:**
    - c017 shows the `TriangleAlert` icon (warning, claimed);
    - c330 shows `OctagonAlert` (danger);
    - under a config of `amber`, c330 shows `TriangleAlert`.
    - Assert on a `data-intent` attribute on the tile and on the verdict, which carry the intent. Do not assert on colour classes.
  - **The meta row** reads `<group> · <os> · rack <rack> · <ip>`.
  - **Open in:**
    - four buttons, `Open in Grafana`, `Open in Loki`, `Open in Prometheus` and `Open in Alertmanager`;
    - each click toasts `Would open <the same URL OpenIn gave>`;
    - Loki has its tooltip.
  - **The menus:** the Actions menu, with every group it has today, still renders.
  - **`Host.test.tsx`:** the Overview has no `Open in` region.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
  - Keep the `@container` switch at 56 rem for the actions.
  - The verdict text is a `p` (or `span`) at the `h1`'s size. It must not be a second heading.
  - Intent colours, light / dark:
    - `success`: `text-green-700 dark:text-green-400`;
    - `warning`: `text-amber-700 dark:text-amber-400`;
    - `danger`: `text-red-700 dark:text-red-400`;
    - `neutral`: `text-(--color-text-secondary)`.
  - The tile's background is the same hue at about 15 %: `bg-amber-500/15` and so on.
  - The divider is `w-px h-7 bg-(--color-border)`, `aria-hidden`.
  - Then delete `OpenIn.tsx`, and grep `src/` for it.
- [ ] **Step 4: Run them and see them pass,** then `make check`.
- [ ] **Step 5: Commit** `feat(host): the verdict beside the name, why, and Open in in the header`.

### Task 4: end to end, the README, and fidelity

**Files:**
- Modify: `tests/e2e/host-page.spec.ts` (line 469 and every `to handle` / `Open in` region use), and `README.md` (the host page bullet, line 19, only).

- [ ] **Step 1: e2e.**
  - Update `Out of production: 2 to handle` to `… to fix`.
  - Add `the header says the verdict and why`:
    - on c017, `Out of production: 2 to fix` and `Kernel errors (dmesg) failed` are visible;
    - the `Open in Loki` button shows a toast.
  - Add `at 390 px the header wraps and nothing scrolls sideways` (Review Focus 5). On c017, `document.documentElement.scrollWidth` is at most 390.
  - Run the full e2e under the lock.
- [ ] **Step 2: README, line 19.**
  - The header now says the verdict beside the host's name, in a colour that follows risk by default (the Settings › Configuration setting, `BBUI_HOST_VERDICT_COLOR`), with a line that says why.
  - Open in sits in the header.
  - Drop "Open in" from the Overview's right column list.
- [ ] **Step 3: Fidelity, done by the controller.** Capture the header of c017 and c330 at 2560 and 1920 px. Compare each with direction B of `host-page-directions.html` at the same widths. Write down every difference and its ruling.
- [ ] **Step 4: Commit** `test(e2e): the host header's verdict` and `docs: the host header's verdict`.

## Rulings in this plan

- **`verdictOf` takes `running`, `color` and `when`,** where the spec writes `verdictOf(input, config)`.
  - The `In production` why line needs the host's jobs, which `HostInput` does not hold.
  - `worst` and `State unknown` need a clock formatter.
  - The colour is the only part of the config it reads.

  Cost if wrong: a signature to widen.
- **The Supervision error part reuses the Supervision tile's reason,** so the tile and the verdict can never word the same failure two ways. Cost if wrong: one call to replace.
- **The meta row follows the mockup:** function group, OS, rack, address. The hardware group stays in the Identity card. The spec's "the groups" is ambiguous, and the mockup shows one. Cost if wrong: one field.
- **Open in reuses `ExternalLinkButton` with an icon-only form,** so the POC's toast stays in one place. Cost if wrong: one prop.
- **The intent is tested through `data-intent`, not class names.** Tests then pin the meaning, not the palette. Cost if wrong: an attribute.
