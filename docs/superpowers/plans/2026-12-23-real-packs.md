# The real packs beside the lab, PR 1: Supervision

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `make lab-packs` runs the real Supervision pack on three small nodes, sends the same requests to it and to the lab, and fails on every difference that has no written reason.

**Architecture:** A compose project of its own under `lab/packs/`: the real pack and its nodes on one network, the lab's site and Apache on another, a runner on both. The runner asks (`ask.ts`) and writes what it saw, `packs.sh` saves the logs of both sides, and a second program (`report.ts`) compares, applies the exceptions and sets the exit status. Comparison, exceptions and report are pure functions, tested by `make check` with no container.

**Tech Stack:** Rocky Linux 9, ansible-core 2.21, Apache 2.4, Docker Compose, TypeScript run by Node 26 as it is (no bundle), Vitest, bash.

**Spec:** `docs/superpowers/specs/2026-12-23-real-packs-design.md`, called "the spec" below. Read it before any task. Issue #272.

This plan covers PR 1 only. PR 1b, 2, 3 and 4 get theirs when this one has merged: their content depends on what it finds.

## Global Constraints

- Branch `feat/lab-real-packs`, from the latest `origin/main`, in its own worktree.
- **PR 1 changes nothing in `src/`, nor `lab/site/http/federator.ts`.** A fix that belongs there is an exception with an issue number.
- The upstream commit is `dfaa2f15db1d652fd3c0d881b120425c1ef31113`, written once, in `lab/packs/packs.sh`. No upstream code or template is copied here.
- No `--privileged`, no docker socket. Nothing published by `lab-packs`; `lab-packs-up` publishes `127.0.0.1:18180` only. Port 8080 is never used.
- Every image build and every comparison run holds the machine lock through `tests/e2e-lock.sh`; `lab-packs-up` holds it for its build only. Run the targets bare, never inside another `flock` on that file.
- On the maintainer's machine, no build or run with less than 8 GB of Windows commit free. The limits of this project add up to 1408 MiB.
- TypeScript in `lab/packs/` runs without a build: relative imports carry `.ts`, types are imported with `import type`, and no `enum`, `namespace` or parameter property. It imports nothing from `src/` or `server/`.
- The runner never asks for `mg1`. It is on both networks, and that name is the packs on one and the site on the other. It asks for `packs`, `apache` and `site`.
- Waits poll a condition with a deadline. No fixed sleep.
- Commits, comments and docs in English, in the maintainer's voice, conventional commits, no trailer.

## Review Focus

1. **A run cut short** (Ctrl-C, a failed build, a crash of the runner). No container, network or volume is left. Test: Task 4, `tests/make/lab-packs.sh`.
2. **One side stops half way.** The report names the cases that are missing and fails, instead of comparing fewer cases and passing. Test: Task 3.
3. **A node that is slow to start.** The probe daemon latches an error on a node that does not answer yet, and every later case is wrong. The runner waits for each node's SSH banner before it lets the daemon start. Test: Task 4, `nodes.test.ts`.
4. **An exception written too wide.** `*` stands for one segment, never for several, and another value on either side is a new difference. Test: Task 3.
5. **`PACKS_DIR` that is not a BlueBanquise clone,** or a relative path. It stops before any build and says what it looked for. Test: Task 1, `tests/make/lab-packs.sh`.

## What two trials settled

Run on 2026-12-23, thrown away since. These hold unless a task finds otherwise.

- The role installs in a build with `--skip-tags service`. Its collection needs `community.general`, 14.1.0 in the trial, which brings `community.library_inventory_filtering_v1` 1.1.5.
- A build fetches the pinned commit by itself: a named context `management=https://github.com/bluebanquise/bluebanquise.git#<sha>:collections/management`, then `COPY --from=management`. A local folder works in its place.
- Apache must start after the API answers on 8091, or its first request gets a 503 and the next ones too.
- A node refuses SSH and keeps its name when `sshd` gets its keys from a command (`AuthorizedKeysCommand`) that prints none.
- `df` and `lsblk` need stand-ins as well: without them the probes read the disks of the machine underneath. `ssh_check_ram_ecc_errors` passes with no stand-in.
- The volume of the faults needs `mode=1777`: the runner is not root.
- Both sides, asked in parallel, take 56 s. A probe takes about 2 s on each.
- Memory: the packs' container used 94 MiB at rest and peaked at 217 MiB under 200 logins, 8 at a time. A node peaked at 20 MB, the site at 110 MB.

**One finding matters beyond this plan.** The lab puts an `ssh` entry in `probes.probes`. The real pack does not: it has only the boolean `probes.ssh`. `fromSupervisionHost` (`src/data/normalize/supervision.ts`) reads the entry, so on a real site the SSH line of a host would read "not run yet", even when SSH fails. PR 1b fixes the lab and the normalizer. The session that holds #262 is told when this plan merges.

## Files

| File | Responsibility |
|---|---|
| `lab/packs/image/{Dockerfile,inventory.yml,playbook.yml,start.sh}` | The packs' image |
| `lab/packs/node/{Dockerfile,authorized-keys,bin/*}` | The node's image and its stand-in commands |
| `lab/packs/compose.yml`, `compose.up.yml` | The services; the published port |
| `lab/packs/httpd.conf` | `lab/config/apache/httpd.conf` without its last line, the include of `lab.conf` |
| `lab/packs/packs.sh` | What the `lab-packs` targets run |
| `lab/packs/seen.ts` | The types both programs share |
| `lab/packs/compare.ts` | Two answers in, the differences out |
| `lab/packs/exceptions.ts` | The exceptions, and how they match |
| `lab/packs/audit.ts` | The `AUDIT` lines of a log, by case |
| `lab/packs/report.ts` | The report and the exit status |
| `lab/packs/client.ts` | Requests to one side, recorded |
| `lab/packs/nodes.ts`, `world.ts` | Faults of the real nodes; control of the lab's world |
| `lab/packs/cases/supervision.ts`, `lab/packs/ask.ts` | The situations and their cases; the program that runs them |
| `lab/packs/recorded/{real,lab}.json`, `{packs,site}.log` | One full run, for the unit tests |
| `tests/make/lab-packs.sh` | `packs.sh` with a stand-in docker |

**Shared files, with the exact places** (#261 also changes `lab/`):

| File | Change |
|---|---|
| `Makefile` | line 34 (`.PHONY`), lines 67 to 74 (`test-make`: its description and `tests/make/lab-packs.sh`), four targets after line 167 (`clean-lab-image`, the last lab target) |
| `vite.config.ts` | line 75, `'lab/packs/**/*.test.ts'` added to the `lab` project |
| `tests/make/e2e-lock.sh` | line 169, the pattern takes `lab/packs/packs\.sh image`; two `real_run` after `lab-up`'s |
| `README.md` | the row of `test-make` (line 416), four rows after line 431, a section "The real packs" before "## CI and release" |
| `CLAUDE.md` | the "Lab:" bullet of Commands and the `lab/` bullet of Layout |
| `lab/reference/README.md` | proposal 5: one sentence saying that the comparison holds an exception for it |

---

### Task 1: The real pack and its nodes, on 127.0.0.1:18180

**Files:**
- Create: `lab/packs/image/*`, `lab/packs/node/*`, `lab/packs/compose.yml`, `lab/packs/compose.up.yml`, `lab/packs/httpd.conf`, `lab/packs/packs.sh`, `tests/make/lab-packs.sh`
- Modify: `Makefile`, `tests/make/e2e-lock.sh`

**Interfaces — produces:**

- `lab/packs/packs.sh image [site] | up | down | clean-image`. Task 4 adds `test`.
- Images `bluebanquise-ui-lab-packs:<hash>` and `bluebanquise-ui-lab-packs-node:<hash>`; the site keeps `bluebanquise-ui-lab-site:<hash>`. `<hash>` is `worktree_hash`, computed as in `lab/lab.sh`. Projects: `bbui-lab-packs-<hash>-up` here, `bbui-lab-packs-<hash>` in Task 4.
- The volume `faults`, at `/faults`. A node reads `/faults/<host>/`:

| File | Content | Effect |
|---|---|---|
| `dmesg` | `<level>\|<text>` lines | the kernel log; `--level=` keeps the lines of that level |
| `gpus` | one temperature per line | one GPU per line; four at 52 with no file |
| `stopped` | one service per line | `systemctl is-active` answers `inactive`, exit 3. No case uses it: it is for `lab-packs-up`, by hand |
| `no-ssh` | empty | SSH refuses every key |

- `/faults/start-probes`: the probe daemon starts once it exists. `/faults/authorized_keys`: written by the packs' container at its start.

- [ ] **Step 1: Write the failing check, `tests/make/lab-packs.sh`**

In the shape of `tests/make/lab.sh`, with a stand-in `docker` that logs its calls. It unsets `PACKS_DIR` first, as `tests/make/e2e-lock.sh` must too: the Makefile exports it, and `packs.sh` reads an empty one as unset.

1. `packs.sh image` makes two builds, and `packs.sh image site` a third: the packs with `--build-context management=https://github.com/bluebanquise/bluebanquise.git#dfaa2f15db1d652fd3c0d881b120425c1ef31113:collections/management`, the node, and the site with `-f lab/site/Dockerfile .`.
2. `PACKS_DIR=<dir>` with `<dir>/collections/management/galaxy.yml` present gives `management=<absolute dir>/collections/management`, for an absolute and for a relative `<dir>`.
3. `PACKS_DIR=/nowhere packs.sh image` exits 1, prints `lab-packs: /nowhere/collections/management/galaxy.yml not found: PACKS_DIR must be a clone of bluebanquise`, and never calls docker. The same for `up`.
4. `packs.sh up` starts `packs c001 c002 g001` only, then creates `/faults/start-probes` in `packs`. With `PACKS_DIR`, the probes folder of the clone is mounted read-only.
5. `packs.sh up` while another worktree's runs (`docker ps --filter publish=18180`, and its `org.bluebanquise-ui.lab.worktree` label): exits 1, `the real packs of <path> are running: run make lab-packs-down there first`, and starts nothing.
6. `packs.sh down` runs `--profile runner down --volumes --remove-orphans`, compared whole: without the profile, a runner left by a signal would keep both networks.
7. `packs.sh clean-image` removes the packs' and the node's images, and not the site's, which `lab-image` owns.
8. The commit appears in no other file: `git grep --untracked -l dfaa2f15db1d -- lab Makefile` gives `lab/packs/packs.sh` alone. (`docs/` names it and is not searched.)

- [ ] **Step 2: Run it**

Run: `bash tests/make/lab-packs.sh`
Expected: FAIL, `lab/packs/packs.sh: No such file or directory`

- [ ] **Step 3: Write the node's image**

- Base for both images: `rockylinux/rockylinux:9@sha256:bb5755f96bec05ff26165e779ec843d7167544be9e50770508f307019a6d05c4`.
- `openssh-server-9.9p1-17.el9_9.rocky.0.1`, `sudo-1.9.17p2-4.el9_9.3`, host keys made in the build, a user `bluebanquise` with `NOPASSWD: ALL` and `secure_path=/usr/local/bin:/usr/sbin:/usr/bin`, `/run/nologin` removed.
- `/etc/ssh/sshd_config.d/01-lab.conf`: `AuthorizedKeysFile none`, `AuthorizedKeysCommand /usr/sbin/lab-authorized-keys`, `AuthorizedKeysCommandUser nobody`. That script is `node/authorized-keys`, owned by root, mode 755: it prints `/faults/authorized_keys` unless `/faults/$HOSTNAME/no-ssh` exists.
- Stand-ins in `/usr/local/bin`, in bash, answering as a healthy node with no fault. The file's own comment says what each imitates.

| Command | Healthy answer |
|---|---|
| `dmesg` | With no `--level`, a `Linux version` line first, so that the log is never empty |
| `nvidia-smi` | On a `g*` host, per GPU: `count`, `ecc.errors` 0, the temperature, `NVIDIA H100 80GB HBM3`. On another host, exit 9. An unknown query: exit 2 with a message, so that a new upstream call shows |
| `systemctl` | `is-active [--quiet] <service>`: active |
| `df` | `/` at 42 %, POSIX format |
| `lsblk` | `nvme0n1 disk` |
| `smartctl` | `SMART overall-health self-assessment test result: PASSED` |
| `perfquery` | `SymbolErrorCounter`, `LinkDownedCounter`, `PortRcvErrors`, `PortXmitDiscards` at 0 |
| `lscpu` | x86_64, 2 sockets, 1 thread per core, 64 cores per socket on `c*`, 48 on `g*` |

- [ ] **Step 4: Write the packs' image**

- Packages, at these versions: `python3.12-3.12.16-2.el9_9`, `sudo-1.9.17p2-4.el9_9.3`, `httpd-2.4.62-18.el9_9.1`, `openssh-clients-9.9p1-17.el9_9.rocky.0.1`, `ipmitool-1.8.18-27.el9`, and `bluebanquise-venv-1.2.2-1.el9` from `https://bluebanquise.com/repository/releases/latest/el9/x86_64/bluebanquise/bluebanquise.repo`. The role asks for the last two by name and keeps what is installed. Also `procps-ng` and `curl-minimal` when the base lacks them. The trial installed `epel-release` too: leave it out, and put it back only if a package is missing.
- `ansible-core==2.21.7` in `/opt/ansible`, then `community.general:==14.1.0`, then `/src/management` with `--no-deps`.
- `inventory.yml`: `bluebanquise_supervision_loop_interval: 86400`, `bluebanquise_supervision_exporter_bind: 0.0.0.0`, `bluebanquise_webui_users: []`, and:

| Group | Hosts | Probes | Drift | `hw_specs` |
|---|---|---|---|---|
| `fn_management` | mg1 | | | |
| `fn_compute` | c001, c002 | `ssh_check_dmesg_errors: crit`, `ssh_check_fs_usage: / 90`, `ssh_check_services: sshd,slurmd`, and with no argument `ssh_check_ib_errors`, `ssh_check_mce_errors`, `ssh_check_ram_ecc_errors` | yes | |
| `fn_gpu` | g001 | `ssh_check_dmesg_errors: crit`, `ssh_check_fs_usage: / 90`, `ssh_check_services: sshd,slurmd,nvidia-persistenced`, `ssh_check_gpu_nvidia: 85`, `ssh_check_ib_errors` | yes | |
| `hw_supermicro_as2125` | c001, c002 | `ssh_check_disk_smart` | | `cpu`: x86_64, 2 sockets, 64 cores per socket, 1 thread per core |
| `hw_dell_xe8640` | g001 | `ssh_check_pcie_aer_errors`, `ssh_check_disk_smart` | | the same with 48 cores, and `gpu`: four times `NVIDIA H100 80GB HBM3` |

  No `check_bmc` (PR 2) and no `on_fail` (PR 3).
- `playbook.yml`: `hosts: mg1`, `connection: local`, the role `bluebanquise.management.bluebanquise_supervision`. Run once in the build, with `--skip-tags service`.
- `start.sh`:

```bash
#!/bin/bash
# Each daemon as the user its systemd unit names. The probe daemon waits for the runner's word, since
# it latches an error on a node that is not up yet. Apache waits for the API: a request before that
# makes it answer 503 for a while. A daemon that ends stops the container.
set -euo pipefail
user=bluebanquise-supervision
# Left by a run that was killed: the daemon would start before the nodes answer.
rm -f /faults/start-probes
install -m 644 /var/lib/bluebanquise-supervision/.ssh/id_ed25519.pub /faults/authorized_keys
for daemon in api exporter; do runuser -u "$user" -- "/usr/sbin/bluebanquise-supervision-$daemon" & done
{ until [ -e /faults/start-probes ]; do sleep 0.2; done; exec runuser -u "$user" -- /usr/sbin/bluebanquise-supervision-probe; } &
{ until (exec 3<> /dev/tcp/127.0.0.1/8091) 2> /dev/null; do sleep 0.1; done; exec httpd -C 'ServerName mg1' -DFOREGROUND; } &
status=0
wait -n || status=$?
echo "packs: a daemon ended with status $status" >&2
exit 1
```

- [ ] **Step 5: Write `compose.yml`, `compose.up.yml` and `httpd.conf`**

| Service | Network | Limit | Notes |
|---|---|---|---|
| `packs` | `real` | 448m | `hostname: mg1`, `init: true`. Healthy when Apache answers 401 on `/webui/supervision/api/summary` and the exporter answers on 9810 |
| `c001`, `c002`, `g001` | `real` | 64m each | One YAML anchor, `hostname` as the service, `init: true`, the faults read-only |
| `site` | `lab`, alias `mg1` | 448m | As in `lab/compose.yml`, with all its `LAB_*` addresses, which `main.ts` requires, `LAB_PROPOSED: '0'` and `LAB_PROD_RULES: none` |
| `apache` | `lab` | 64m | As in `lab/compose.yml`, on `packs/httpd.conf`, waiting for `site` only |
| `runner` | both | 256m | Profile `runner`, the dev image, `${LAB_UID}:${LAB_GID}`, `lab/packs` read-only, `dist-lab/packs` and the faults read-write |

- Limits are twice the measured peak, rounded up to 64 MiB, as `lab/compose.yml` does. The runner's is a guess until Task 5 measures it.
- `faults` is a volume with `driver_opts: { type: tmpfs, device: tmpfs, o: 'mode=1777' }`.
- `lab/users` is mounted read-only at `/etc/bluebanquise/webui` in `packs` and `site`. Every service has the label `org.bluebanquise-ui.lab.worktree`.
- `compose.up.yml` publishes `127.0.0.1:18180:80` on `packs`, and nothing else.
- With `PACKS_DIR`, `packs.sh` adds a generated override that mounts `<clone>/collections/management/roles/bluebanquise_supervision/files/probes` read-only at `/usr/lib/bluebanquise/bluebanquise-supervision/probes`.

- [ ] **Step 6: Write `packs.sh` and the Makefile targets**

`packs.sh` takes `spawn`, `worktree_hash` and the header comment's style from `lab/lab.sh`. `up` waits for health, waits for each node's port 22 from inside `packs` with bash's `/dev/tcp`, creates `start-probes`, then prints the URL, the accounts' file, and one example of a fault: `docker compose -p <project> exec packs sh -c 'mkdir -p /faults/c001 && echo "crit|EXT4-fs error" > /faults/c001/dmesg'`.

```make
lab-packs-up: ## The real packs and three nodes on 127.0.0.1:18180, to call their API by hand (PACKS_DIR=<clone> builds from it)
	tests/e2e-lock.sh lab/packs/packs.sh image
	lab/packs/packs.sh up

lab-packs-down: ## Stop the real packs of lab-packs-up
	lab/packs/packs.sh down

clean-lab-packs: ## Remove the images of the real packs and of their nodes (no error when they do not exist)
	-lab/packs/packs.sh clean-image
```

Add `export PACKS_DIR` beside them. `lab-packs` itself comes in Task 4. In `tests/make/e2e-lock.sh`: the pattern of line 169, then `real_run lab-packs-up` with its builds `held` and its `up` `free`.

- [ ] **Step 7: Run the check**

Run: `bash tests/make/lab-packs.sh && bash tests/make/e2e-lock.sh && bash tests/make/help-targets.sh`
Expected: exit 0

- [ ] **Step 8: Run it for real**

Run: `make lab-packs-up`, then each line below. Expected results beside them.

```bash
u=http://127.0.0.1:18180/webui/supervision
curl -s -o /dev/null -w '%{http_code}\n' $u/api/summary            # 401
curl -s -u akim:akim-lab $u/api/summary                            # "3 ok", once the first pass is done
curl -s -u jdoe:jdoe-lab -H 'Content-Type: application/json' -d '{}' $u/api/hosts/c001/probe   # a job id
```

Then the example fault that `up` printed, a probe, and `api/hosts/c001` in state `error`. Then `docker compose -p <project> exec packs pkill -f supervision-exporter`: the `packs` container stops with exit status 1 and says "a daemon ended". The trials did not check that last one. Then `make lab-packs-down`: no container, network or volume of the project is left.

- [ ] **Step 9: Commit**

```bash
git add lab/packs tests/make Makefile
git commit -m "feat(lab): run the real Supervision pack on three nodes"
```

---

### Task 2: The comparison

**Files:**
- Create: `lab/packs/seen.ts`, `lab/packs/compare.ts`
- Modify: `vite.config.ts:75`
- Test: `lab/packs/compare.test.ts`

**Interfaces — produces:**

```ts
// seen.ts
export type Side = 'real' | 'lab';
export type Part = 'answer' | 'job' | 'events' | 'series' | 'audit';
/** One thing a side gave in one case. */
export interface Seen {
  /** `<situation>/<case>`, the same on both sides. */
  case: string;
  part: Part;
  /** The case's host on this side. */
  host: string;
  /** Of an `answer`. */
  status?: number;
  headers?: Record<string, string>;
  /** JSON, or the text of a page. */
  body: unknown;
}
export interface Run { pack: 'supervision'; side: Side; seen: Seen[]; /** Why it stopped early. */ failure: string | null }

// compare.ts
export interface Difference { case: string; part: Part; /** `status`, `headers.allow`, `body.probes.failed` */ path: string; real: string; lab: string }
export function compare(real: Seen, lab: Seen): Difference[];
/** The exporter's series of one host: the name and the labels, `host` replaced, and the value. */
export function parseSeries(text: string, host: string): Record<string, string>;
```

**How a value is compared,** by the name of its field. The value rows are for scalars: an object is always walked. A field of a JSON body that is in no row is compared by its kind.

| Fields | Compared |
|---|---|
| The status, every value of a `series`, `Content-Type`, `WWW-Authenticate`, `Cache-Control` | The value |
| `latched`, `maintenance`, `active`, `ssh`, `error`, `exit_code`, `state`, `kind`, `by`, `reason`, `action`, `result`, `user`, `pack`, `job` of an `AUDIT` line | The value |
| `message`, `text`, `error` when a string, `failed`, `findings`, `url`, `hosts` of an `AUDIT` line | The text, with the case's host as `<host>`, a UUID as `<job>` and an ISO time as `<time>` |
| Everything under `cluster` and `counts` | The kind |
| `hosts`, a list of objects or a map | The entry of the case's host only, under the key `<host>` |
| `Allow` | A sorted set |
| `Location` | The path |
| The body of an HTML answer | The kind |

**A kind,** which is also the text in `Difference`: `missing`, `null`, `boolean`, `number`, `empty string`, `string`, `ISO time with an offset`, `ISO time with Z`, `empty list`, `list`, `object`, `HTML`. A value is its JSON. An object missing on one side is one difference at its own path, not one per field in it.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { compare, parseSeries } from './compare.ts';
import type { Seen } from './seen.ts';

const seen = (body: unknown, more: Partial<Seen> = {}): Seen => ({
  case: 'healthy/host', part: 'answer', host: 'c001', status: 200, headers: {}, body, ...more,
});
/** `path real | lab` of each difference. */
const diff = (real: Partial<Seen>, lab: Partial<Seen>) =>
  compare(seen(undefined, real), seen(undefined, lab)).map((d) => `${d.path} ${d.real} | ${d.lab}`);

describe('compare', () => {
  it('finds nothing between two hosts in the same situation', () => {
    expect(
      diff(
        { host: 'c001', body: { summary: { host: 'c001', state: 'ok', last_probe: '2026-12-23T04:14:49+00:00' } } },
        { host: 'c017', body: { summary: { host: 'c017', state: 'ok', last_probe: '2026-12-23T04:20:01+00:00' } } }
      )
    ).toEqual([]);
  });
  it('tells null, missing and empty apart', () => {
    expect(diff({ body: { args: null } }, { body: { args: '' } })).toEqual(['body.args null | empty string']);
    expect(diff({ body: {} }, { body: { args: null } })).toEqual(['body.args missing | null']);
  });
  it('tells a number from the same number as text', () => {
    expect(diff({ body: { args: 85 } }, { body: { args: '85' } })).toEqual(['body.args number | string']);
  });
  it('compares the format of a time, not the time', () => {
    expect(diff({ body: { finished: '2026-12-23T04:14:49+00:00' } }, { body: { finished: '2026-12-23T04:14:48.380Z' } }))
      .toEqual(['body.finished ISO time with an offset | ISO time with Z']);
  });
  it('compares what the case controls by value', () => {
    expect(diff({ body: { latched: true, exit_code: 2 } }, { body: { latched: false, exit_code: 1 } }))
      .toEqual(['body.exit_code 2 | 1', 'body.latched true | false']);
  });
  it('gives an object missing on one side as one difference', () => {
    expect(diff({ body: { probes: { probes: {} } } }, { body: { probes: { probes: { ssh: { error: false, stdout: '' } } } } }))
      .toEqual(['body.probes.probes.ssh missing | object']);
  });
  it('reads a message without its host, job and time, and keeps its other numbers', () => {
    const error = (host: string, time: string, max: number) => ({
      host, body: { error: `${host} is already in maintenance (since ${time}, by jdoe), at most ${max}` },
    });
    expect(diff(error('c001', '2026-12-23T04:14:55+00:00', 1000), error('c017', '2026-12-23T04:20:50+00:00', 1000))).toEqual([]);
    expect(diff(error('c001', '2026-12-23T04:14:55+00:00', 1000), error('c001', '2026-12-23T04:14:55+00:00', 500))).toHaveLength(1);
  });
  it('looks only at the host of the case in a list and in a map of hosts', () => {
    const list = (host: string, others: string[]) => ({
      host, body: { counts: { ok: others.length }, hosts: [host, ...others].map((h) => ({ host: h, latched: h !== host })) },
    });
    expect(diff(list('c001', ['c002']), list('c017', ['c001', 'c002', 'c003']))).toEqual([]);
    const map = (host: string, state: string) => ({ host, body: { hosts: { [host]: { state }, io07: { state: 'error' } } } });
    expect(diff(map('c001', 'ok'), map('c017', 'error'))).toEqual(['body.hosts.<host>.state "ok" | "error"']);
  });
  it('compares Allow as a set, Location by its path, and not the text of a page', () => {
    expect(diff({ headers: { allow: 'POST, OPTIONS' } }, { headers: { allow: 'OPTIONS, POST' } })).toEqual([]);
    expect(diff({ headers: { location: 'http://packs/webui/supervision/' } }, { headers: { location: 'http://apache/webui/supervision/' } })).toEqual([]);
    const page = (text: string) => ({ headers: { 'content-type': 'text/html; charset=utf-8' }, body: text });
    expect(diff(page('<p>a</p>'), page('<p>b</p>'))).toEqual([]);
  });
  it('compares the status, the other headers and the series by value', () => {
    expect(diff({ status: 200 }, { status: 405 })).toEqual(['status 200 | 405']);
    expect(diff({ headers: { 'content-type': 'text/html' } }, { headers: { 'content-type': 'application/json' } }))
      .toEqual(['headers.content-type "text/html" | "application/json"']);
    const series = (value: string) => ({ part: 'series' as const, body: { 'x_latched{host="<host>"}': value } });
    expect(diff(series('1'), series('0'))).toEqual(['body.x_latched{host="<host>"} "1" | "0"']);
  });
  it('walks maintenance when it is an object', () => {
    const m = (since: string) => ({ body: { maintenance: { active: true, since, by: 'jdoe', reason: 'why' } } });
    expect(diff(m('2026-12-23T04:14:55+00:00'), m('2026-12-23T05:00:00+00:00'))).toEqual([]);
  });
  it('gives an event more on one side', () => {
    const events = (...kinds: string[]) => ({ part: 'events' as const, status: undefined, body: kinds.map((kind) => ({ kind })) });
    expect(diff(events('Error'), events('Error', 'Action'))).toEqual(['body.1 missing | object']);
  });
});

it('reads the series of one host', () => {
  const text = [
    '# HELP x_probe_ok h',
    'x_probe_ok{host="c001",probe="ssh"} 1',
    'x_probe_ok{host="c0010",probe="ssh"} 0',
    'x_last_probe{host="c001"} 1797999289',
  ].join('\n');
  expect(parseSeries(text, 'c001')).toEqual({ 'x_probe_ok{host="<host>",probe="ssh"}': '1', 'x_last_probe{host="<host>"}': 'number' });
});
```

- [ ] **Step 2: Run them**

Run: `./devctl run pnpm vitest run --project lab lab/packs/compare.test.ts`
Expected: FAIL, `Failed to resolve import "./compare.ts"`

- [ ] **Step 3: Write `seen.ts` and `compare.ts`**

Walk both bodies together over the union of their keys, sorted, so that the order is stable. Pick the rule by field name, from one table that mirrors the one above. `parseSeries` keeps a value that is exactly `0` or `1`, and gives `number` for any other. A segment that itself holds a dot does not occur in these answers.

- [ ] **Step 4: Run them, then the types and the lint**

Run: `./devctl run pnpm vitest run --project lab lab/packs/compare.test.ts`, `make typecheck`, `make lint`
Expected: PASS, exit 0

- [ ] **Step 5: Commit**

```bash
git add lab/packs vite.config.ts
git commit -m "feat(lab): compare two answers by shape and by message"
```

---

### Task 3: The exceptions, the AUDIT lines and the report

**Files:**
- Create: `lab/packs/exceptions.ts`, `lab/packs/audit.ts`, `lab/packs/report.ts`
- Test: `lab/packs/exceptions.test.ts`, `lab/packs/audit.test.ts`, `lab/packs/report.test.ts`

**Interfaces**
- Consumes: `Seen`, `Run`, `Difference`, `compare` from Task 2.
- Produces:

```ts
// exceptions.ts
export interface Exception {
  /** `*` stands for one segment: `healthy/*`, `*\/events`. Each one must match something. */
  cases: string[];
  part: Part;
  /** The path of the difference. `*` stands for one segment between dots. */
  path: string;
  real: string;
  lab: string;
  reason: string;
  /** The issue of the planned fix. */
  issue?: number;
}
export const SUPERVISION: Exception[]; // empty until Task 5
export function applyExceptions(found: Difference[], exceptions: Exception[]): {
  left: Difference[];
  /** Each case pattern that matched no difference. */
  unused: { exception: Exception; cases: string }[];
};

// audit.ts
/** What a mark carries in X-BlueBanquise-Job. */
export const markOf: (caseName: string) => string; // `case:<name>`
/** What closes a case. The lines after it belong to none: `prepare` writes too, not the same on both sides. */
export const END = 'case:';
/** The lines between a case's mark and the next one, the marks' own lines left out. */
export function auditByCase(log: string): Map<string, Record<string, string>[]>;

// report.ts
export interface Expected { /** The status the real pack must give. */ status?: number; /** Per probe, what both outputs must name. The real one must, or the case does not do what it says. */ names?: Record<string, RegExp> }
export function report(input: {
  source: string; real: Run; lab: Run; realLog: string; labLog: string;
  expected: Map<string, Expected>; exceptions: Exception[];
}): { text: string; ok: boolean };
```

`report.ts` is a program too: run by Node it reads `real.json`, `lab.json`, `packs.log` and `site.log` in the folder of its first argument, takes `LAB_PACKS_SOURCE`, prints the text and exits 0 or 1.

- [ ] **Step 1: Write the failing tests**

`exceptions.test.ts`, on `d = { case: 'gpu-hot/host', part: 'answer', path: 'body.probes.probes.ssh.args', real: 'missing', lab: 'object' }`:

```ts
it('covers that difference only', () => {
  const e = { cases: ['gpu-hot/host'], part: 'answer', path: 'body.probes.probes.*.args', real: 'missing', lab: 'object', reason: 'r' } as const;
  const left = (found: Difference, exception: Exception) => applyExceptions([found], [exception]).left;
  expect(left(d, { ...e, cases: [...e.cases] })).toEqual([]);
  expect(left({ ...d, lab: 'null' }, { ...e, cases: [...e.cases] })).toHaveLength(1);
  expect(left({ ...d, real: 'null' }, { ...e, cases: [...e.cases] })).toHaveLength(1);
  expect(left(d, { ...e, cases: ['gpu-hot/*'] })).toEqual([]);
});
it('takes * for one segment, never for several', () => {
  const e = { cases: ['*'], part: 'answer', path: 'body.*', real: 'missing', lab: 'object', reason: 'r' } as const;
  expect(applyExceptions([d], [{ ...e, cases: ['*'] }]).left).toHaveLength(1);
  expect(applyExceptions([d], [{ ...e, cases: ['*/*'] }]).left).toHaveLength(1);
});
it('gives back each case that matched nothing', () => {
  const e: Exception = { cases: ['gpu-hot/host', 'gone/host'], part: 'answer', path: d.path, real: 'missing', lab: 'object', reason: 'r' };
  expect(applyExceptions([d], [e]).unused).toEqual([{ exception: e, cases: 'gone/host' }]);
});
```

`audit.test.ts`: a log of seven lines (an Apache access line, a mark of `healthy/probe`, an `AUDIT` line of a probe, `END`, an `AUDIT` line of an acknowledge that belongs to no case, a mark of `healthy/ack`, `END`) gives `healthy/probe` one line, with `user`, `pack`, `action`, `hosts`, `result`, `job` and `message` read from their JSON quotes, and `healthy/ack` an empty list. A `message` that holds `\" job=\"case:x\"` starts no case.

`report.test.ts`, each on two small runs built in the test:

| Test | Expected |
|---|---|
| Two equal runs | `ok`, and the first line is `lab-packs: supervision, <source>` |
| A difference with no exception | Not ok; the text has the case, the path, `real:` and `lab:` |
| The same with its exception | `ok`; the count of covered differences is printed |
| An exception that matches nothing | Not ok; `matches nothing any more, remove it:` and its reason |
| The real side gives 500 where 200 is expected, and so does the lab | Not ok; `the case does not do what it says: status 500, 200 expected` |
| `real.failure` is set and the lab has two cases more | Not ok; the failure's text, and both names after `only the lab answered:` |
| A case is in `expected` and on neither side | Not ok; `never ran:` and its name |
| `names: { ssh_check_gpu_nvidia: /Xid/ }`, the real `stdout` has `Xid 79`, the lab's `stderr` has the heat | One difference at `body.probes.probes.ssh_check_gpu_nvidia.output`, real `names /Xid/`, lab `does not name /Xid/` |
| The same, and neither output has `Xid` | Not ok; `the case does not do what it says: ssh_check_gpu_nvidia does not name /Xid/` |
| `AUDIT` lines differ by `job` | One difference with part `audit` and path `body.0.job` |

- [ ] **Step 2: Run them**

Run: `./devctl run pnpm vitest run --project lab lab/packs/`
Expected: FAIL on the three missing modules, `compare.test.ts` passes

- [ ] **Step 3: Write the three modules**

The report groups the new differences by case, and shows an identical path and pair of values once, with the list of its cases. A case that only one side has is an error by itself and gives no difference.

- [ ] **Step 4: Run them, then the types and the lint**

Expected: PASS, exit 0

- [ ] **Step 5: Commit**

```bash
git add lab/packs
git commit -m "feat(lab): report the differences that have no written reason"
```

---

### Task 4: Supervision's cases, and `make lab-packs`

**Files:**
- Create: `lab/packs/client.ts`, `lab/packs/nodes.ts`, `lab/packs/world.ts`, `lab/packs/cases/supervision.ts`, `lab/packs/ask.ts`
- Modify: `lab/packs/packs.sh`, `Makefile`, `tests/make/lab-packs.sh`, `tests/make/e2e-lock.sh`
- Test: `lab/packs/client.test.ts`, `lab/packs/nodes.test.ts`, `lab/packs/cases/supervision.test.ts`

**Interfaces**
- Consumes: Tasks 1 to 3.
- Produces:

```ts
// client.ts
export interface Step {
  method: string;
  /** After /webui/supervision. */
  path: (host: string) => string;
  /** null: no login. jdoe by default. */
  user?: 'alice' | 'jdoe' | 'akim' | null;
  password?: string;
  /** Sent as it is when a string. */
  json?: unknown;
  form?: string;
  headers?: Record<string, string>;
  status: number;
  /** Of an accepted probe: follow the job, and record its end. */
  follow?: true;
}
export class Client {
  readonly side: Side;
  readonly seen: Seen[];
  constructor(side: Side, urls: { base: string; exporter: string });
  /** Records the answer. Around a write, sends the case's mark, then `END` once its job is over. */
  run(caseName: string, host: string, step: Step): Promise<void>;
  /** For `prepare`: records nothing, and rejects when the status is not `step.status`. */
  write(host: string, step: Step): Promise<void>;
  /** Records the host's answers under `<situation>/host`, `events`, `summary`, `hosts`, `exporter`. */
  read(situation: string, host: string): Promise<void>;
  /** From now on, `events` gives only those after the last one the host has. */
  forgetEvents(host: string): Promise<void>;
  /** Drops every mark of `forgetEvents`. */
  rememberEvents(): void;
  /** For `prepare`: asks for a probe and waits for its end. Records nothing. */
  probe(host: string): Promise<{ state: string; message: string }>;
}
export function until(what: string, check: () => Promise<boolean>, ms: number): Promise<void>;

// nodes.ts, the real side
export type Fault = 'dmesg' | 'gpus' | 'stopped' | 'no-ssh';
/** `folder` is the volume, /faults by default. */
export function setFault(host: string, fault: Fault, text: string, folder?: string): void;
export function clearFaults(host: string, folder?: string): void;
export function sshAnswers(host: string, port?: number): Promise<boolean>;
/** Waits for every node, writes start-probes, then waits until each host was probed. */
export function startProbes(o: {
  nodes: { host: string; port?: number }[];
  probed: (host: string) => Promise<boolean>;
  folder?: string;
}): Promise<void>;

// world.ts, the lab side
/** A new world. Its events are numbered from 1 again, so the client's marks go. */
export function reset(c: Client): Promise<void>;
export function nextStep(id: 'gpu'): Promise<void>;
export function power(host: string, to: 'on' | 'off'): Promise<void>;
export function gpuAbove(host: string, gpu: number, celsius: number): Promise<void>;

// cases/supervision.ts
export interface Situation {
  name: string;
  real: { host: string; prepare: (c: Client) => Promise<void> };
  lab: { host: string; prepare: (c: Client) => Promise<void> };
  /** Run before the reads. */
  first?: { name: string; step: Step }[];
  /** What `Client.read` records, after `first`. Every situation has it but the two that say no. */
  reads?: false;
  /** Run after the reads. */
  cases?: { name: string; step: Step }[];
  names?: Record<string, RegExp>;
}
export const SITUATIONS: Situation[];
export function expectedOf(situations: Situation[]): Map<string, Expected>;
```

**The situations,** in this order on both sides:

| Name | Goes on from the one before | Real side | Lab side | `names` |
|---|---|---|---|---|
| `never` | | `c001`, before `startProbes` | `c301` | |
| `healthy` | | `c001`, a probe | `c001`, a probe | |
| `healthy-gpu` | yes | `g001`, a probe | `g001`, a probe | |
| `protocol` | yes | `c001`. No reads | `c001`. No reads | |
| `maintenance` | yes | `c001` | `c001` | |
| `klog` | | `c001`, `dmesg` with `crit\|EXT4-fs error (device nvme0n1p3)`, a probe | `c017`, acknowledged, a probe | `ssh_check_dmesg_errors`: `/EXT4-fs error/` |
| `no-ssh` | | `c002`, `no-ssh`, a probe | `c002`, powered off, a probe | `ssh_check_services`: `/SSH connection to the host failed/` |
| `over` | yes | `c002`, fault cleared, a probe | `c002`, powered on, a probe | |
| `gpu-hot` | | `g001`, `gpus` 52, 52, 92, 52, a probe | `g042`, the scenario's first step, once GPU 2 is above 85, a probe | |
| `gpu-xid` | yes | `g001`, `dmesg` with `err\|NVRM: Xid (PCI:0000:c1:00): 79, pid=0, name=, GPU has fallen off the bus.`, a probe | `g042`, acknowledged, the second step, a probe | `ssh_check_gpu_nvidia`: `/Xid/` |
| `gpu-lost` | yes | `g001`, acknowledged, `gpus` with three lines, a probe | `g042`, acknowledged, the third and fourth steps, a probe | `ssh_check_gpu_nvidia`: `/Xid/` |
| `starting-events` | | `c001`, the `klog` fault, a probe: `events` only | `c017`: `events` only | |

- **A situation that does not go on starts clean.** The lab is reset. On the real side, the faults go, a maintenance ends, each node that was touched gets a probe, and its error is acknowledged. State is prepared per situation, not per case (my call): its cases run in order on what it left, which keeps a run near one minute.
- **`over` follows `no-ssh`, on `c002`** (my call), where the spec has a kernel fault on `c001`: the error that is over then names the same probes on both sides, and its event can be compared.
- **The acknowledges of `gpu-xid` and `gpu-lost`** make the lab write a new Error: its host is latched since `gpu-hot`, which the real pack passes.
- **`forgetEvents` comes just before what makes the situation:** the fault, the power off, the scenario's step, and after an acknowledge. `over` forgets nothing: it reads the Error of `no-ssh`. Neither does the lab's side of `starting-events`.
- **`power`** posts to `/webui/operation/api/power` with `{"action": …, "hosts": …}` and waits until the node's exporter (`http://site:9100/metrics` with that host in the `Host` header, sent with `node:http`) stops or starts answering. **`gpuAbove`** polls `http://site:9400/metrics` the same way.
- **A new error on a lab host with an `on_fail`** adds an Action event 1.6 s later. `prepare` waits for it with `until`.
- **`sshAnswers`** opens a TCP connection and wants a line that starts with `SSH-`. `startProbes` is given the three nodes, and `probed` reads `last_probe` through the client. The real side of `healthy` calls it, first.

**The cases of `protocol`** (`h` is the host), with the status of the real pack:

| Cases | Status |
|---|---|
| `GET /api/hosts`: no login, wrong password | 401 |
| the same as akim (viewer), and `POST …/h/probe` as akim | 403 |
| `POST …/h/probe` as a form | 415 |
| `GET /api/hosts/nope`, `POST /api/hosts/nope/acknowledge` | 404 |
| `GET` and `POST /api/nope`, `GET /api/hosts/` | 404 |
| `PUT`, `POST`, `DELETE` on `/api/hosts`; `GET …/h/probe`, `GET …/h/maintenance`, `PATCH …/h/maintenance` | 405 |
| `HEAD` and `OPTIONS /api/hosts` | 200 |
| `GET /api/jobs/nope`, `GET /api/jobs/00000000-0000-4000-8000-000000000000` | 404 |
| `POST …/h/acknowledge` with no reason, a blank one, 1001 characters, two lines, a number, and `{` as the body | 400 |
| `POST …/h/acknowledge`, nothing to acknowledge; `DELETE …/h/maintenance`, not in maintenance | 409 |
| `POST …/h/probe` with an `X-BlueBanquise-Job`, followed to its end | 202 |
| `GET …/h/summary`, `GET /`, `GET /hosts/h` | 200 |
| `GET /static/bluebanquise-webui.css` | 200 |
| `GET ''` (no slash) | 302 |
| `POST …/h/notes` with `{"text": "a note"}`, last | 200 |

`maintenance` starts it in `first` (200), then after the reads starts it again (409) and stops it (200). `klog` and `no-ssh` end with a probe followed to its end (202, then a job that failed). `over` ends with the acknowledge (200). Supervision refuses no request because a host is busy; that refusal of the spec comes with Operation. `GET …/config` and `GET /api/groups`, which BBUI proposes, are 404 on both sides: one case each.

- [ ] **Step 1: Write the failing tests**

`client.test.ts`, against a `node:http` server the test starts on port 0:

- `run` records the status, and of the headers only `content-type`, `www-authenticate`, `allow`, `location` and `cache-control`. It does not follow a redirect.
- A write sends its mark first, a form `POST` to `/api/hosts/<host>/probe` with `X-BlueBanquise-Job: case:<name>`, and `case:` after it, once the job it follows is over. A `GET` sends none.
- `write` and `probe` record nothing and send no mark. `write` rejects on another status.
- With `follow`, a server that answers `running` twice and then `success` gives one `Seen` of part `job`, with the last answer.
- `read` after `forgetEvents` gives the events with a higher `number` than the last one, and all of them without it, or after `rememberEvents`.
- A connection refused rejects, with the case's name in the message.

`nodes.test.ts`: `sshAnswers` is false on a closed port, false on a server that says `HTTP/1.1`, and true on one that says `SSH-2.0-OpenSSH_9.9`. `startProbes` does not write `start-probes` while one of three servers is silent (Review Focus 3).

`cases/supervision.test.ts`: the names `<situation>/<case>` are unique and match `/^[a-z0-9-]+\/[a-z0-9-]+$/`, since they travel in a header; every situation but `protocol` and `starting-events` has its reads; `expectedOf` has an entry for each.

`tests/make/lab-packs.sh`, as `tests/make/lab.sh` does for `lab-test` (Review Focus 1):

1. `packs.sh test`: `--profile runner down --volumes --remove-orphans` first, since a run killed outright leaves its containers and its faults, then `up -d --wait`, the runner with `node lab/packs/ask.ts`, the logs of `packs` and of `site`, the runner with `node lab/packs/report.ts`, then the same `down` again. The test compares the whole commands.
2. The report exits 1: so does `packs.sh`, after `down`.
3. `ask.ts` exits 1: the report still runs, and the status is 1.
4. The results folder is the test's own, and exists before the runner starts.
5. TERM during `up` and during the runner: the status is not 0, and `down` ran after the interrupted command ended.
6. `down` fails: the message names the project.

And in `tests/make/e2e-lock.sh`, `real_run lab-packs`: its builds and its runner `held`.

- [ ] **Step 2: Run them**

Run: `./devctl run pnpm vitest run --project lab lab/packs/` and, in the same call, `bash tests/make/lab-packs.sh`
Expected: FAIL on the missing modules, and on `test`, which `packs.sh` does not know

- [ ] **Step 3: Write the client, the nodes, the world and the cases**

- [ ] **Step 4: Write `ask.ts`, `packs.sh test` and the target**

`ask.ts` runs the situations on both sides in parallel, each side in order. A side that throws keeps what it has seen, sets `failure`, and does not stop the other. It writes `real.json` and `lab.json` to `dist-lab/packs/`, and exits 1 when a side failed.

```make
lab-packs: ## Compare the lab with the real packs: the same requests to both, each difference fixed or written down (no host port, under the machine lock)
	tests/e2e-lock.sh lab/packs/packs.sh image site
	tests/e2e-lock.sh lab/packs/packs.sh test
```

`packs.sh test` empties its results folder first, and creates it: docker would create it as root, and the runner could not write there. The folder is `dist-lab/packs/`, or `LAB_PACKS_RESULTS`, a folder under `dist-lab/`. The make tests set that to one of their own, so that `make check` leaves the last real run's alone. It passes `LAB_PACKS_SOURCE`: `bluebanquise dfaa2f15`, or `the clone at <path>, not the pinned commit`. When the `packs` container has stopped, it prints the last 20 lines of its log.

- [ ] **Step 5: Run the tests**

Run: the two commands of Step 2, `bash tests/make/e2e-lock.sh`, `make typecheck`, `make lint`
Expected: PASS, exit 0

- [ ] **Step 6: Run the comparison**

Run: `make lab-packs`
Expected: exit 1, with differences and no line `the case does not do what it says`, `never ran` or `only the … answered`. Fix the cases until that holds. The differences are Task 5's.

Then stop a run with Ctrl-C twice, once during `up` and once while the runner works. After each, `docker ps -a`, `docker network ls` and `docker volume ls`, filtered on `label=com.docker.compose.project=<project>`, must all be empty.

- [ ] **Step 7: Commit**

```bash
git add lab/packs tests/make Makefile
git commit -m "feat(lab): ask the real Supervision pack and the lab the same questions"
```

---

### Task 5: Every difference fixed or written down

**Files:**
- Modify: `lab/packs/exceptions.ts`, `README.md`, `CLAUDE.md`, `lab/reference/README.md`, `Makefile` (the description of `test-make`), and files of `lab/site/` if a fix belongs there
- Create: `lab/packs/recorded/real.json`, `lab.json`, `packs.log`, `site.log`
- Test: `lab/packs/recorded.test.ts`

**Interfaces — consumes:** `report`, `SUPERVISION`, `SITUATIONS`, `expectedOf`.

The trials found these. A difference that is not here follows section 6 of the spec.

| Difference: real / lab | What to do |
|---|---|
| An Xid on a hot GPU: the real probe names the Xid / the lab names the heat | Issue, PR 1b |
| `probes.probes.ssh`: missing / object | Issue, PR 1b, with `normalize/supervision.ts` |
| Drift: `gpu: expected 4 (<name>, <name>, …), found 3 (…)` / `gpu: expected 4 × <name>, found 3` | Issue, PR 1b: the page shows this text |
| Starting events: `Failed: …` / `failed: …` | Issue, PR 1b. The Action event beside it reads `on_fail: scontrol … → exit 0` where the real pack writes `on_fail exited with code 0`. The run cannot show it before PR 3, so the issue says it |
| `check_bmc` in the probes, the names and the series: missing / there | Until PR 2 |
| An Action event after an error: missing / there | Until PR 3 |
| GPU 2 hot, no Xid: passes / fails, with what follows (state, latch, event, series, job) | On purpose, proposal 5 |
| `args`: null or number / empty string or string | Not read: the normalizer takes both |
| Failed probe: text in `stdout`, `exit_code` 2 / in `stderr`, 1 | Not read: the normalizer takes both |
| Skipped probe: `exit_code` null / 1. Skipped drift: text in `stderr` / in `findings` | Not read; the text is read in both |
| `request_id`: string / null | Not read |
| Times: with an offset / with `Z` | `Date.parse` reads both |
| 404 and 405: HTML / JSON | To check in #262 |
| `Allow`: with `HEAD` and `OPTIONS` / without. `HEAD` and `OPTIONS` on `api/hosts`: 200 / 405 | Not sent by BBUI |
| `job` of the `AUDIT` line of an accepted write: the header / empty | BBUI does not send it |
| Never probed, exporter: no `probe_ok` / `probe_ok` at 1 | No page reads them |
| `…/summary`, `…/notes`, `/hosts/<host>`, `/static/…`: 200 / 404 | The lab serves what BBUI reads |
| `/`: no `Cache-Control` / `no-cache` | A page of the lab's own |

- [ ] **Step 1: Read the report of `make lab-packs` and settle each line**

For each difference: is it in the table? If so, write its exception. If not, decide by the spec's section 6, and add the reason. A fix in `lab/site/` gets a unit test there that fails first, and its own commit.

- [ ] **Step 2: Open the issue of the fixes**

One issue, `Lab: Supervision answers that differ from the real pack`, labels `lab` and `phase 2`, with the first four rows of the table, what each side gives. Its number goes in the `issue` of those exceptions. Then tell the session that holds #262 about `probes.probes.ssh`.

- [ ] **Step 3: Run it until it passes, twice**

Run: `make lab-packs`, two times
Expected: exit 0 both times, with the same count of differences. A difference that comes and goes is a case that reads too early: make its `prepare` wait for the condition.

- [ ] **Step 4: Write the failing test of the recorded run**

```ts
it('holds on a recorded run: each difference has its exception, each exception its difference', () => {
  const { text, ok } = report({
    source: 'recorded', real: json('real.json'), lab: json('lab.json'),
    realLog: file('packs.log'), labLog: file('site.log'),
    expected: expectedOf(SITUATIONS), exceptions: SUPERVISION,
  });
  expect(ok, text).toBe(true);
});
it('fails when an exception is taken away', () => {
  for (const gone of SUPERVISION) {
    expect(reportWithout(gone).ok, gone.reason).toBe(false);
  }
});
```

Run it before the files exist. Expected: FAIL, `ENOENT … recorded/real.json`. Then copy the four files of the last run from `dist-lab/packs/` (about 150 kB in the trial), keeping of the two logs their `AUDIT` lines only, and run `make format`. Expected: PASS. An exception that this test calls useless is covered by another: merge the two.

- [ ] **Step 5: Try the two ways it must fail**

1. Remove one exception, run `make lab-packs`: exit 1, and the difference with both sides. Put it back.
2. With a clone at the pinned commit, change the text of one probe and run `make lab-packs PACKS_DIR=<clone>`: the first line names the clone. Then `make lab-packs-up PACKS_DIR=<clone>`, edit a probe, ask for a probe by the API: the new text is in the answer, with no build.

- [ ] **Step 6: Measure the memory**

During `make lab-packs`, read `memory.peak` of each container (`/sys/fs/cgroup/memory.peak`). Set each limit to twice the peak, rounded up to 64 MiB, and give the peaks and the date in the header of `compose.yml`.

- [ ] **Step 7: Write the docs**

- `README.md`: a row in the target table for each of the four targets, the row of `test-make`, and the section "The real packs": what is compared, how to read a line of the report, how to add an exception, how to move the pinned commit, how to try a changed probe with `PACKS_DIR`, how to set a fault by hand, and the memory it takes.
- `CLAUDE.md`: in Commands, `make lab-packs` runs when the lab's packs or the pinned commit change; in Layout, `lab/packs/`.
- `lab/reference/README.md`, proposal 5: the comparison has an exception for it, to remove the day the pack takes the proposal.

- [ ] **Step 8: Run everything**

Run: `make check`, then `make lab-packs`, then `make lab-test`
Expected: exit 0 for each. `make test-e2e` and `make test-e2e-image` too, as `CLAUDE.md` asks before a pull request.

- [ ] **Step 9: Commit, and open the pull request**

```bash
git add lab README.md CLAUDE.md Makefile
git commit -m "feat(lab): write down where the lab and the real Supervision pack differ"
```

Title: `feat(lab): compare the lab with the real Supervision pack`. Body: "Part of #272", the table of differences, the checks run, the measured memory. Base BBUI store reviews the build (the two Dockerfiles, `compose*.yml`, `packs.sh`); a second review covers the branch.

---

## After PR 1

- **PR 1b** (the issue of Task 5) takes its turn with #261 and #122 in `src/`: agree on the files with the coordinating session before it starts. #260, which the spec has it wait for, has merged. It removes its exceptions, runs `make test-screens`, and shows each change it means.
- **PR 2, 3 and 4** each start with their row of "What is unknown" in the spec, then their plan.

## My calls

1. Node runs the TypeScript of `lab/packs/` as it is: no bundle, no `node_modules` in the runner.
2. Two programs, `ask.ts` and `report.ts`, with the logs saved in between: no container needs the docker socket.
3. State per situation, not per case, and `over` on `c002` after `no-ssh`.
4. The recorded run is in the repository, so that `make check` holds the comparison and its exceptions together without a container.
5. The runner's limit, 256m, is a guess until Task 5 measures it.
