# Probe configuration: where a host's probes come from

Part 2 of #122, lot 1 of 3. The host page says which inventory group gives each probe, and the Hosts page gets a Groups tab with what each group sets. Read only: editing comes with #138. Lot 2 (alert thresholds read from the Prometheus rules) and lot 3 (probes added by hand) get their own specs.

The mockup is `mockup/probe-config.html`, drawn at 2560 × 1440 and checked at 1920. Its bar switches between screens, variants and states. I picked **C** for the host page and the **table** for Groups on 2026-12-22. The build follows those two; section 6 lists where it differs from the drawing.

## Why

- **The Probes section hides where a probe comes from.** It says "9 checks for fn_gpu", but a BlueBanquise host adds up the checks of every group it is in. To change a probe, an operator must know which group sets it.
- **An override is invisible.** When two groups set the same probe, the later one wins. Nothing shows that the other value exists.
- **There is no view of a group.** To learn what `fn_gpu` checks, you open one of its hosts and guess.

## Goals

1. On a host: its groups in merge order, what each gives, what is overridden and by which group.
2. The same for the drift check, the on-fail action and the SSH user.
3. On Hosts: one row per group, with its own settings, and a way to its hosts.
4. The pack's own probe names, so phase 2 reads real data without a translation.

## Non-goals

- Editing anything (#138), adding a probe (lot 3), alert thresholds (lot 2).
- The role's site-wide settings (loop interval, timeouts).

## Anti-goals

- **BBUI computing the merge.** The pack merges; BBUI shows the result. A second copy of the rule would drift from the role's.
- **Leaking `hosts.yml`.** It holds BMC credentials. The routes never return them.

## Approaches

**Where the group comes from:**

- **A route of the pack (picked).** The role notes the source when it merges, and the API gives it. BBUI stays a client of the packs. It needs a change upstream; the simulator and the lab serve it until then.
- **BBUI reads the inventory.** Nothing to ask upstream, but the merge rule is copied and needs access to the Ansible files.
- **No group.** Names and arguments only, already in `probes.yml`. It does not answer the question.

**The host page:** A, a From column in the list (needs a column in Cosmos's `HealthCheckList`); B, probes under one heading per group (needs a row state in Cosmos, and a failed probe is no longer first); **C, the list as it is and a card beside it (picked)**.

**The Groups tab:** **a table (picked)**, or one card per group, longer to read with 12 groups.

## What the pack does today

Read on 2026-12-22 in `bluebanquise/bluebanquise`, `master`, role `bluebanquise_supervision` (shipped in 3.4.1).

- `bluebanquise_supervision_checks.<group>` holds `probes`, `drift_check`, `actions` and `ssh.username`, for any group, `all` included.
- `templates/hosts.yml.j2` goes through the groups **in the order they are written in that variable**. For one probe or action name the later group wins; `drift_check` and `ssh.username` come from the last group that sets them.
- A host with no probe and no drift check is not supervised.
- `hosts.yml` keeps the merged result, not the source. `GET /api/hosts/<host>` gives the last pass (names and arguments), not the configuration.

## Design

### 1. The two routes to propose

Both need the `operator` level, as every per-host route of the pack.

`GET /webui/supervision/api/hosts/<host>/config`, 404 for a host that is not supervised:

```json
{
  "host": "g042",
  "groups": [
    { "name": "fn_gpu", "hosts": 64 },
    { "name": "hw_dell_xe8640", "hosts": 64 },
    { "name": "os_rocky9", "hosts": 488 },
    { "name": "rack_g03", "hosts": 16 }
  ],
  "probes": {
    "check_bmc": { "value": null, "group": "hw_dell_xe8640", "overrides": [] },
    "ssh_check_fs_usage": {
      "value": "/ 95",
      "group": "rack_g03",
      "overrides": [{ "group": "fn_gpu", "value": "/ 90" }]
    }
  },
  "drift_check": { "value": true, "group": "fn_gpu", "overrides": [] },
  "actions": { "on_fail": { "value": "sudo …", "group": "fn_gpu", "overrides": [] } },
  "ssh_username": { "value": "root", "group": "os_rocky9", "overrides": [] }
}
```

- Every setting has the same shape: its value, the group that gives it, and the values that lost, in merge order. `group` is null for a role default.
- `groups` lists the host's groups that have a block in the variable, in merge order, with the number of supervised hosts in each. The card needs no second request.

`GET /webui/supervision/api/groups` gives each group's own block, before any merge, in the order written:

```json
{
  "groups": [
    {
      "name": "fn_gpu",
      "hosts": ["g001", "g002"],
      "probes": { "ssh_check_gpu_nvidia": "85", "ssh_check_ib_errors": null },
      "drift_check": true,
      "actions": { "on_fail": "sudo …" },
      "ssh_username": null
    }
  ]
}
```

- `hosts` is the list of names, not a count: BBUI filters on a custom group, which nothing else describes. It holds the supervised hosts only, the ones BBUI lists, so the count matches the filtered list. A group whose hosts are not supervised has an empty list.
- `null` means "not set by this group"; for a probe, "no argument".

**The proposal** is number 6 in `lab/reference/README.md`: the template writes the source of each setting and a `groups` block into `hosts.yml`, and the API daemon reads them. It says that the routes leave out `bmc` and its credentials, and that `on_fail` is shown to operators as written, so a site must not put a secret in it.

### 2. The names

The simulator uses the pack's names everywhere the pack would write them: the wire, the events, the drain reason, the exporter's `probe` label.

| Today | Pack |
|---|---|
| `bmc` | `check_bmc` |
| `dmesg` | `ssh_check_dmesg_errors` |
| `fs_usage`, `fs_mount` | `ssh_check_fs_usage`, `ssh_check_fs_mount` |
| `services` | `ssh_check_services` |
| `ib_errors` | `ssh_check_ib_errors` |
| `mce` | `ssh_check_mce_errors` |
| `ram_ecc` | `ssh_check_ram_ecc_errors` |
| `gpu_nvidia` | `ssh_check_gpu_nvidia` |
| `pcie_aer` | `ssh_check_pcie_aer_errors` |
| `disk_smart` | `ssh_check_disk_smart` |
| `ssh`, `drift` | the same: the pack calls them so |

- **In the model** the id is the pack's name.
- **Where the UI writes a label and an id**, "Kernel errors (dmesg)", it keeps today's short form, from the table in `src/data/checks.ts`. The full name would make those lines too long. A probe the table does not know shows its name as is. The line of the GPU temperature chart, "gpu_nvidia probe fails above 85 °C", keeps the short form too.
- **Text that comes from a pack is not rewritten**: an Error event reads `Failed: ssh_check_dmesg_errors`, a drain reason `supervision: ssh_check_dmesg_errors`. The `supervision:` prefix stays: it is part of the simulated site's command.

### 3. The simulated groups

12 groups, in this order. Every `fn_` group also has `ssh_check_dmesg_errors crit`, `ssh_check_fs_usage / 90` and `ssh_check_services` with the services it has today.

| Group | Hosts | Its other settings |
|---|---|---|
| `fn_compute` | 384 | `ib_errors`, `mce_errors`, `ram_ecc_errors`; drift on; on fail |
| `fn_gpu` | 64 | `gpu_nvidia 85`, `ib_errors`; drift on; on fail |
| `fn_storage` | 26 | `ib_errors`; drift off |
| `fn_login` | 4 | `fs_mount /scratch 10.20.5.1@o2ib:/scratch` |
| `fn_service` | 8 | |
| `fn_management` | 2 | |
| `hw_supermicro_as2125` | 384 | `check_bmc`, `disk_smart` |
| `hw_dell_xe8640` | 64 | `check_bmc`, `pcie_aer_errors`, `disk_smart` |
| `hw_dell_r760xd2` | 26 | `check_bmc 24`, `disk_smart` |
| `hw_dell_r660` | 14 | `check_bmc` |
| `os_rocky9` | 488 | SSH user `root` |
| `rack_g03` | 16, g033 to g048 | `ssh_check_fs_usage / 95` |

- **On fail** is `sudo /usr/bin/scontrol update nodename=$SUPERVISION_HOST state=drain reason="supervision: $SUPERVISION_PROBES"`. It runs on the hosts whose merged configuration has it: the Slurm nodes, as today.
- **`rack_g03` is the custom group**, and the one override: g042 is in it.
- **What changes for a host:** compute and GPU nodes gain `ssh_check_disk_smart`, so they have 10 checks instead of 9. The other hosts keep the same number. On the storage hosts `check_bmc` now shows `24`, the pack's own default, and the 16 hosts of `rack_g03` go from `/ 90` to `/ 95`.
- The simulator merges in one function, tested against the README's rule. It is the pack's part, so it stays in `src/sim/`.

### 4. The host page, Probes section

Two cards from 1280 px of content: the list, and at its right **Where the probes come from**, 34 rem wide. Below that width the card goes under the list and is as wide as the list.

**The list** stays as it is, failed first. Its target shows the pack's name and the arguments. Its subtitle reads `Last pass <time>, 10 checks from 4 groups`.

**The card**, top to bottom:

- Subtitle: `<host>'s groups, in merge order. For one probe name the later group wins.`
- `Built in`: `the SSH gate, on every host`. The pack runs the gate when the host has an `ssh_` probe or the drift check; the line shows only then.
- One numbered block per group: its name, its kind, and its host count, a link to `/hosts?group=<name>`. Then its probes with their arguments, `drift_check`, `on_fail` and `ssh.username`, each only when the group sets it.
- A setting that lost is struck through, followed by `<group> wins`. The one that won says `overrides <group>`. A screen reader gets "overridden", not only the strike.
- `check_bmc` says `on the management host`.
- **Result:** the number of checks, the drift check, the on-fail action and the SSH user, each with `from <group>`, or `the role's default`.
- `Set in the inventory: bluebanquise_supervision_checks.<group>`, one per group.

The on-fail command is cut to one line; its full text is in a tooltip that also opens on keyboard focus.

**Kinds:** `fn_` Function, `hw_` Hardware, `os_` OS, anything else, `all` included, Custom.

**Hovering or focusing a group lights its checks in the list.** Cosmos's `HealthCheckList` has no way to mark a row. BBUI sorts the checks itself, passes `sort="none"`, and marks the rows by position from a wrapper. This is an extra: the card already says everything. The gap goes in `docs/cosmos-ports.md`.

### 5. Hosts, Groups tab

- A Cosmos tab row under the page header: `Hosts <count>` and `Groups <count>`. The tab is in the URL, `?tab=groups`; Hosts is the default and stays out of it.
- **Kind chips** with their counts (All, Function, Hardware, OS, Custom), a note on the merge rule, a search over group and probe names.
- **Columns:** Group, Kind, Hosts, Probes and arguments (one chip each, dashed for a probe that runs on the management host), Drift check (`On`, `Off`, `Not set`), On fail (`Yes, drain` when the command drains a Slurm node, `Yes` for another command, both with the command in a tooltip, or `No`), SSH user (or `Not set`). Group, Kind and Hosts sort. The rows start in the order written, which is the merge order.
- **The group's name and its host count** both open the Hosts tab filtered on the group: `?group=fn_gpu`, a removable `Group fn_gpu` tag, and `64 of 488 hosts`. The filter combines with the states, the node set and the search, and a saved filter keeps it.
- **An unknown group** in the URL shows its tag and no host, as a filter that matches nothing.
- **A viewer** has no Groups tab, since the route needs `operator`. For a viewer `?tab=groups` and `?group=` do nothing.
- **While the groups load**, the Groups tab shows the table's loading state. So does the Hosts tab when `?group=` is set: it must show neither every host nor "no host" before it knows the members. Without `?group=`, the Hosts tab does not wait for the groups.
- **If the request fails**, the same two places show Cosmos's `ErrorState` with its Retry, which asks again. The app's other data errors have no Retry; here a filtered table would otherwise stay empty.

### 6. Where the build differs from the mockup

- The override comes from `rack_g03`, not from `os_rocky9`, so g042 has four groups. An OS group that overrides all 488 hosts is not realistic.
- `rack_g03` takes the place of `rack_r05_maint`.
- The drain reason starts with `supervision:`, as the role's README writes it. BBUI reads `[supervision]` too.

### 7. The data

- **Wire:** `SupervisionHostConfig` and `SupervisionGroups` in `src/data/wire.ts`.
- **Model:** `HostDetail.supervision` gains `config`, the normalized configuration. `ProbeDef` and `InventoryHost.probes` give way to it: the order and the arguments of the checks come from the configuration, and the GPU charts read their threshold from it.
- **Order of the checks:** the SSH gate, the probes by name, the drift check, as a probe pass runs them.
- **`DataSource`** gains `queryProbeGroups(): Promise<ProbeGroup[]>`. It rejects for a viewer, as `queryJournal` does.
- **The lab** serves both routes from the same serializers.

## Tests

- **The merge:** the README's example; a later group that wins; two groups that lose; `drift_check: false` over `true`; a host in no group with checks.
- **The routes:** the shapes above; no BMC credential in either; 404 for an unknown host; 403 for a viewer; in the lab, behind Apache.
- **The names:** the wire, an event, a drain reason and the exporter use the pack's; "Kernel errors (dmesg)" keeps its short form; an unknown probe shows its name.
- **The scenarios** play as before, under the new names.
- **The host card:** g042 with its override; c001 without one; the lit rows are the right ones with a failed check first.
- **The Groups tab:** the 12 rows, the search, the kinds, the link to the filtered hosts, the tag removed, a custom group, an unknown group, a viewer; the filtered Hosts tab while the groups load, when they fail, and after Retry.
- **End to end:** from g042's Probes to `rack_g03`'s 16 hosts and back; axe on both screens.

## Delivery

Three pull requests, each green on its own:

1. **The names** (section 2). No layout change.
2. **The configuration and the host card** (sections 1, 3, 4), with the proposal and the lab routes. The host counts of the card are plain text.
3. **The Groups tab** (section 5) with the `?group=` filter. The card's host counts become links.

#177 (acting on several hosts) will also touch `src/pages/Hosts.tsx`. It has not started; whichever comes second adapts.

## Left to the builder

File layout, component names, the loading placeholders, and the exact widths within the mockup's look.
