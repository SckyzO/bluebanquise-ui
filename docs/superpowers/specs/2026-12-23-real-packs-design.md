# The real packs beside the lab: check the imitation

Status: approved by the maintainer (2026-12-23). Issue #272.

**Since 2026-12-27, two repositories** (#335, maintainer): the packs are developed in `bluebanquise/user_interface`, ahead of `bluebanquise/bluebanquise`, and the two count the same. `make lab-packs` compares the lab with both at once, each at a pinned commit, and fails when either differs. `PACKS_FROM` takes one of them, and `PACKS_DIR` a clone of either. What only `user_interface` answers has its exceptions apart. Where this spec says "the pinned commit", there are now two.

The lab plays the BlueBanquise packs itself (`lab/site/`), and phase 2 is built against it. Nothing checks that it answers as the real packs do. This design runs the real packs on three small nodes, sends the same requests to them and to the lab, and fails on every difference that is neither fixed nor written down.

It completes the lab spec, `2026-12-16-lab-design.md`. "(maintainer)" marks a decision of 2026-12-23. "(my call)" marks mine. "Unverified" marks what I read in the code and did not see run.

## Why

- **BBUI's sources are written against the lab's answers.** A field the lab gets wrong becomes a bug on the first real site. #262 (read the packs) comes next, and should be planned on real answers.
- **The packs move.** Upstream is at version 0.1.0 of the collection. Moving a pinned commit and reading a list of differences is the cheapest way to follow it.
- **Probes need somewhere to run.** The lab proposes changes to the packs (proposals 5 to 7 of `lab/reference/README.md`), and there is no place to try a changed probe or route.

## Goals

1. **One command compares the lab with the real packs** and lists each difference: `make lab-packs`.
2. **The real code runs:** the packs' daemons, their Apache configuration, their configuration files as their roles render them, and the probe scripts themselves.
3. **Every difference is fixed in the lab or written down with its reason** (maintainer).
4. **A changed probe or pack can be tried** from a local clone of BlueBanquise, with the real API to call by hand.
5. **Supervision first,** then Operation, Slurm and the federator (maintainer).

## Non-goals

- BBUI on the real packs, and the simulator driving them (maintainer). A larger lab on the real packs is not planned for now (maintainer, 2026-12-26).
- Any change to `src/sim/` to run this. A difference may lead to a fix there, in a pull request of its own.
- Deploying a cluster: PXE, DNS, the `prometheus` and `loki` roles, high availability.
- A CI job: the lab has none.
- Real Slurm, real BMCs, real hardware.
- Comparing values, speed or timings. The two sides hold different hosts at different times.
- Checking `mg1` itself, on the real side: the container that runs the packs has no `sshd`, and no group of its own gives it probes.

## Anti-goals

- A copy of the packs' code or templates in this repository.
- An exception with no reason, or one that no longer matches anything and stays.
- A comparison that passes because a request failed on both sides.
- A published port during the comparison, port 8080 at any time.
- A container that needs `--privileged` or the docker socket.

## What this reopens in the lab spec

| The lab spec, 2026-12-16 | Here | Why it changes |
|---|---|---|
| "Running Ansible or the BlueBanquise roles" is out of scope | The pack roles run, once, while the image is built | They render the packs' real configuration. Writing it by hand would be a second imitation |
| "One container per host" is rejected | One container per node | It was rejected for 488 hosts. Here there are three, at about 5 MB each |

The lab itself keeps both decisions.

## What I checked

**The trial of 2026-12-23,** thrown away since: the Supervision pack of `bluebanquise/bluebanquise` at `dfaa2f15db1d652fd3c0d881b120425c1ef31113`, the commit the lab spec reads, on Rocky Linux 9 with three nodes.

- Its role installs while the image is built, with `--skip-tags service`, as upstream's own CI runs it: 29 tasks, none failed.
- The three daemons run as their own user, with no systemd and no `--privileged`.
- Worked through the pack's Apache: 401 without a login or with a wrong password, 415 on a form, a probe job followed to `success` and `failed`, the latched error, the acknowledge, the exporter, the `AUDIT` lines.
- A probe script edited in the running container is used by the next probe, with no restart.
- Memory in use: 71 MB for the packs' container, 4 to 6 MB for a node. Images: 1.5 GB and 305 MB.
- Two traps. The daemon probes as soon as it starts, so it latches an error on every node that is not up yet. A stopped container loses its DNS name.

**The code of the four packs, at that commit** (read, not run, for the last three):

- Every daemon is a single command that reads one settings file, and logs to stdout.
- The four copies of the login library, `webui_auth.py`, are identical.
- **Operation** calls `bluebanquise-power`, which speaks IPMI through `ipmitool` or Redfish over HTTPS, without checking the certificate. Its role stops unless the `bluebanquise_power` role and the `conman` user are there. A console is a log file that `conmand` writes.
- **Slurm** calls `sinfo`, `squeue` and `scontrol` only, through one wrapper run with `sudo` as the user `slurm`. Its role stops unless that user exists.
- **The federator** serves the inventory its role rendered. It calls no pack: the browser does.
- `conman` 0.3.1 and `bluebanquise-venv` 1.2.2 (Flask 3.1.3, Werkzeug 3.1.9, waitress 3.0.2) are in the package repositories for EL9.

**The lab's site** starts without the other tools: it needs their addresses in its environment, and retries syslog when nobody listens. `make lab-up` relies on it: Prometheus waits for the site to be healthy, and that check asks the site's own ports only.

## Differences already known

The real side was seen in the trial, except where noted. The lab's side is read in the code.

| Subject | Real pack | Lab | Matters to BBUI? |
|---|---|---|---|
| An Xid in the kernel log, alone | `ssh_check_gpu_nvidia` fails | The probe does not look at it (read): it fails on a hot GPU, or on the fault the scenario sets two steps later | Yes: on a site, a probe run after the scenario's second step names the Xid. In the lab it names the heat |
| A GPU too hot that is not the first one | `ssh_check_gpu_nvidia` passes: it reads the first GPU only (read) | It fails and names the GPU | A choice of the lab: proposal 5 of `lab/reference/README.md`. An exception, not a fix |
| Output of a probe that ran and failed | In `stdout`, `stderr` empty, `exit_code` 2 | In `stderr`, `stdout` empty, `exit_code` 1 | No: `normalize/supervision.ts` reads `stderr`, else `stdout` |
| A probe skipped because SSH failed (read) | `exit_code` null, the reason in `stderr` | `exit_code` 1 | Not read |
| `args` of a probe | The YAML type: `85` is a number, no argument is null (read) | Always a string, empty with no argument | To check in #262 |
| Times | `2026-12-23T01:23:50+00:00` | `2026-12-23T01:23:50.000Z` | No: `Date.parse` reads both |
| Unknown path, and a wrong method (read) | 404 and 405 in HTML, from Flask | In JSON | To check in #262. If it matters, fix `lab/site/http/pack.ts` |
| The pack's pages and their static files (read) | Its web interface | A page of the lab's own at the root, nothing else | No: a choice of the lab (lab spec, section 3) |
| A host never probed, in the exporter (read) | No `probe_ok` series | `probe_ok` series | No page reads them |
| `request_id` of a probe pass (read) | The job that asked for it | Always null | Not read |
| A drift check skipped because SSH failed (read) | The reason in `stderr` | In `findings` | No: the text is read in both |
| The text of an Error event | `Failed: …` | The same after a probe, `failed: …` for the errors the world starts with | No |
| `job` of an `AUDIT` line (read) | The `X-BlueBanquise-Job` header, on every write | On refused writes only | No: BBUI does not send it |
| `GET api/hosts/<host>/summary`, on Supervision, Operation and Slurm (read) | Served | Absent | No: the lab serves only what BBUI reads (lab spec, section 3) |
| `POST api/hosts/<host>/notes` on Supervision (read) | Served | Absent | No: a decision of the store spec |
| `GET api/hosts` and `api/hosts/<host>` on Operation, `api/jobs/<job>/log` on Operation, `api/hosts/<host>` on Slurm (read) | Served | Absent | No, as above |

So the comparison has something to find from its first run.

## Approaches

| Approach | Trade-off |
|---|---|
| **The real packs beside the lab, the same requests to both** (maintainer) | Finds what differs, soon and with little code. BBUI does not run on the real packs yet |
| A second lab mode: about 20 nodes driven by the simulator, BBUI on top | Closest to a site. The simulator's world must shrink, in files that #260 and #122 are changing |
| Record the real answers once, as fixtures | Fast tests with no container. They age in silence, and no probe can be tried |

## Design

### 1. The containers

A compose project of its own, under `lab/packs/`:

```
         network "real"
runner ──┬──> packs:80   Apache ─> the real packs ──ssh──> c001, c002, g001
         │                                        ──https─> bmc        (with Operation)
         │  network "lab"
         └──> apache:80  the lab's Apache ─> site  the lab's imitation, LAB_PROPOSED=0
runner ──> a shared volume: the faults of the nodes
```

| Service | What it is |
|---|---|
| `packs` | Rocky Linux 9 (pinned by digest), host name `mg1`: the real daemons and their Apache |
| `c001`, `c002`, `g001` | One image, one container per node: `sshd`, the real `bash`, and stand-ins for the commands the probes call |
| `bmc` | One HTTPS server that plays the three BMCs in Redfish. Joins with Operation |
| `site`, `apache` | The lab's own image, and its Apache with `packs.conf` and an `httpd.conf` that includes nothing else. `site` carries the alias `mg1` that `packs.conf` names |
| `runner` | The dev image, as in `compose.test.yml` |

- **Two networks,** since both sides have a host named `mg1`: on one network, Docker would give that name to either. Only the runner is on both.
- **Nothing else of the lab runs:** no Prometheus, Loki, Alertmanager, Grafana or BBUI. The site needs their addresses in its environment all the same, and the names of the production rules.
- **The APIs start first, the probe daemon when the runner says so,** by a file in the shared volume. The daemon probes every node as soon as it starts. It must come after the nodes answer on SSH, or it latches errors, and after the cases of a host never probed.
- **The accounts are the lab's.** `lab/users/` is mounted on both sides.
- **The lab's proposals are off** (`LAB_PROPOSED=0`): it then answers as today's packs, but for the GPU probe, which keeps proposal 5 and has an exception.
- **A daemon that ends stops the `packs` container,** and the run fails with its log.

### 2. The packs' image

1. The base, the packages and `ansible-core`, each at a fixed version.
2. The upstream repository at the pinned commit, fetched by the build and not copied into this repository. One place holds the commit.
3. The roles, with our inventory and `--skip-tags service`.
4. A start script that runs each daemon as the user its systemd unit names, then Apache.

**The inventory** has `mg1` and the three nodes, and gives each node the probes of a host of the lab (my call), so that both sides answer with the same probe names: `c001` and `c002` those of a compute node, `g001` those of a GPU node, function and hardware groups together (`GROUP_CHECKS` in `src/sim/checks.ts`). The arguments keep the type an administrator would write: `85`, not `"85"`.

- **The drift check runs,** since BBUI reads it. The inventory expects a processor, and GPUs on `g001`: `lscpu` and `nvidia-smi` are stand-ins, so a healthy node has no finding. The network interfaces, which only the federator reads, carry `skip: true`: the check leaves them out.
- **`check_bmc` joins in PR 2, the `on_fail` drain in PR 3.** Until then an exception covers each. It matches nothing once they are there, so the run asks for its removal.

**Long intervals** (my call): the probe loop waits longer than any run, so that only the probes a test asks for run. The power and Slurm reads go down to a few seconds, since a test waits for them.

**What the build cannot pin:** the package repository serves `releases/latest`. A version that disappears from it fails the build with its name, and the pin moves in a pull request.

**A local clone:** `make lab-packs PACKS_DIR=../bluebanquise` builds from that folder instead of the pinned commit, says so in the first line of its report, and mounts its probe scripts, so that an edited probe needs no new build.

### 3. The nodes and their faults

**The probe scripts are the real ones.** The pack sends them over SSH to `bash`. The commands they call are stand-ins: `dmesg`, `nvidia-smi`, `systemctl`, `smartctl`, `lscpu`, and the others the scripts of the three nodes need. Each reads its node's folder in the shared volume, and answers as a healthy node when there is nothing in it.

**What a stand-in cannot replace** is a file the script reads itself: the memory errors under `/sys/devices/system/edac` and the PCI links are those of the machine underneath. If one makes a healthy node fail, that probe is left out, with an exception (my call).

**The runner sets a fault by writing a file:** an Xid or a disk error in the kernel log, a stopped service, a GPU temperature, a GPU missing, a node that refuses SSH. That last one keeps the node's name in DNS. A test clears its faults when it ends.

### 4. The cases

A case is one request in one situation: a name, the situation, the login, the method, the path and the body, with the host to use on each side. The hosts differ: the lab has 488 of them, in states of their own.

| Situation | Real side | Lab side |
|---|---|---|
| Healthy host | `c001` | a healthy compute node |
| Never probed | `c001`, before the probe daemon starts | `c301`, in the starting world |
| Kernel log error, latched | `c001` with a fault | `c017`, whose fault is in the starting world: acknowledged, then probed |
| Error over, not acknowledged | `c001` with a fault, probed, cleared, probed | a compute node powered off, probed, powered on, probed |
| GPU 2 too hot, no Xid | `g001` with GPU 2 at 92 °C | `g042`, after the scenario's first step, once GPU 2 is above 85 °C |
| An Xid on a hot GPU | `g001` with an Xid and GPU 2 at 92 °C | `g042`, after the scenario's second step, then a probe |
| A GPU lost | `g001` with an Xid and 3 GPUs out of 4: the probe and the drift check fail | `g042`, after the scenario's fourth step |
| Host that does not answer | `c002` refusing SSH | a compute node powered off through the API, its BMC alive |
| In maintenance | set by the API | set by the API |

**Each case starts from a known state.** On the lab's side, a reset of the world by its control API. On the real side, the faults cleared, the maintenance ended, a probe that passes, and the error acknowledged. The real history of events stays, so a case looks only at the events and jobs it added.

- **A new error on a Slurm node of the lab drains it 1.6 s later,** with an Action event. A case that causes one waits for that event before it reads, or the list would differ from run to run.
- **A case ends within 100 s of the reset.** After that, the world's own probe loop may reach a host.
- **One case reads the lab's starting events,** those of `c017`, to hold their text against the real one.

**For each pack, the cases cover:**

- every route the lab serves, with each situation that changes its answer, the Supervision exporter included;
- every route the real pack serves and the lab does not, so that the list stays true when upstream moves;
- the login: none, wrong password, level too low (403), a form instead of JSON (415);
- the refusals: missing or too long reason, unknown host, acknowledge with nothing to acknowledge, a host already in maintenance, a busy host;
- an unknown path and a wrong method;
- a write followed to the end of its job;
- the `AUDIT` line, or its absence, after each write.

**The first check of each case is that the real pack gives the status the case expects.** Without it, two identical failures would look like a match.

### 5. The comparison

| Part | Compared | Not compared |
|---|---|---|
| Status | Equal | |
| Headers | `Content-Type`, `WWW-Authenticate`, `Allow`, `Location`, `Cache-Control` | `Date`, `Server`, lengths, connection |
| JSON | The fields and their types. Null, missing and empty are three different things | Other values, field order |
| What the case controls | The value: booleans of the case's host (`latched`, `maintenance`, `active`, `ssh`, `error`), and what the request sets (`by`, `reason`, `action`) | |
| A list or a map of hosts | The entry of the case's host, and the fields around the list | The entries of the other hosts |
| Events | Those the case added, in order | The older ones |
| The state and text of the whole cluster | Their type: they depend on hosts the case does not control | Their value |
| Times | Their format: ISO with an offset, ISO with `Z`, seconds | The time |
| `state` and `kind` of the case's host | The value: the case puts both sides in the same situation | |
| Messages, and the names of the failed probes | The text, once host names, job ids and times are replaced by a mark. Other numbers stay: a limit of 1000 characters or an exit code is part of the answer | |
| Probe output | Which of `stdout` and `stderr` holds it, `exit_code`, and the cause: a case that sets a fault says what both outputs must name (the Xid, the heat, the service) | The rest of its text: the commands are stand-ins |
| Drift findings | The text, as a message: the pack writes it itself | |
| `AUDIT` lines | As messages, field by field | Order between two requests |
| A job | Its last state and message | The states before, which depend on when it is read |
| Exporter | For the case's host, the names of the series, their labels, and the 0 or 1 of a state | Times, comments, order |

**The exporter** has no login and is not behind Apache. The inventory makes it listen on the project's network, through the variable its role has for that.

**The `AUDIT` lines** come from the stdout of both containers. The script that drives the run saves their logs once the requests are done, and the comparison reads them last: no container needs the docker socket.

**The report** lists the differences by pack and case, with the path of the field and both sides. The exit status is not 0 when a difference has no exception.

### 6. The exceptions

One file, `lab/packs/exceptions.ts`. An exception names the pack, the case or cases, the field, what each side gives, and the reason, with an issue number when a fix is planned.

- It matches that difference only: another value on either side is a new difference.
- **An exception that matches nothing fails the run,** so that the file stays true.

What to do with a difference (my call):

1. BBUI reads it, or will: fix the lab, with a unit test that fails first. When the fix changes a type in `src/data/wire.ts`, tell the session that holds #262.
2. BBUI does not read it: an exception with its reason.
3. The real pack looks wrong, or the lab is ahead of it on purpose: an exception, and the proposal or the note for upstream in `lab/reference/README.md` that it names.

**Where the fixes go.** A fix in `lab/site/` goes in the pull request that finds it, except `lab/site/http/federator.ts`. That file, `src/data/wire.ts` and `src/sim/`, where most of Supervision's answers are written, wait for #260 to merge: until then the difference has an exception that names the issue of its fix. The first fixes in `src/sim/` then make a pull request of their own, before the plan of #262. They change what the demo shows, so that pull request runs `make test-screens` and shows each change it means. #122 works in `src/sim/` too: the files are agreed with it first.

### 7. The commands

| Command | Does |
|---|---|
| `make lab-packs` | Builds, starts, compares with both repositories at once, removes the containers whatever happened |
| `make lab-packs-up` | The real packs and the nodes only, on `127.0.0.1:18180`, to call the API and open the packs' own pages |
| `make lab-packs-down` | Stops them |
| `make clean-lab-packs` | Removes the images |

- `PACKS_FROM` and `PACKS_DIR` work with the first two. `lab-packs-up` has one port, so one repository: `bluebanquise` by default.
- The build and the comparison take the machine lock (`E2E_LOCK`), as `lab-test` does. `lab-packs-up` holds it for the build only.
- The project and the images carry the worktree's hash, as the lab's do.
- `make lab-test` does not run the comparison. It is run when the lab's packs or the pinned commit change.
- `make check` covers the comparison's own code with unit tests, on recorded answers.

### 8. Security

- Nothing is published during the comparison. `lab-packs-up` publishes on `127.0.0.1` only.
- The passwords are those of the lab's README, and the SSH key is made during the build, in an image that is never pushed.
- The `packs` container needs `sudo` for the Slurm wrapper, so it cannot run with `no-new-privileges` or as a single user.
- The upstream code runs in containers that hold no secret of the machine and mount only `lab/users/`, the faults and, with `PACKS_DIR`, the probe scripts, read-only except for the faults.

## What is unknown

| Pack | To find out | If it fails |
|---|---|---|
| All | The memory of the four packs together, and a limit for each container, measured as `lab/compose.yml` does | |
| Operation | Whether `bluebanquise-power` accepts our Redfish server | Stand-in for `ipmitool`, and IPMI |
| Operation | Whether the `conman` role installs without systemd | Create its user, and leave the role out |
| Operation | What `conmand` writes with no console behind it | Write the console logs as a fault, without `conmand` |
| Slurm | Whether three stand-in commands with a small state file are enough for a drain, then a resume | Real `slurmctld`, a decision for the maintainer |
| Federator | Whether its host list depends on more than our inventory | It does not: the daemon serves the list that its role rendered, and never asks a pack |

Each is answered at the start of its pull request.

## Files

| File | Content |
|---|---|
| `lab/packs/compose.yml`, `compose.up.yml` | The services, and the published port |
| `lab/packs/image/` | The packs' image: Dockerfile, inventory, playbook, start script |
| `lab/packs/node/`, `lab/packs/bmc/` | The node's image and its stand-in commands, the BMCs |
| `lab/packs/cases/` | The cases, one file per pack |
| `lab/packs/compare.ts`, `exceptions.ts`, with their tests | The comparison, the exceptions |
| `lab/packs/packs.sh` | What the `lab-packs` targets run |
| `lab/packs/httpd.conf` | The lab's Apache without BBUI and the control page |
| `vite.config.ts` | The Vitest project of the lab, with `lab/packs/` |
| `Makefile`, `README.md`, `CLAUDE.md` | The targets, a paragraph in "The lab", the commands |

## Delivery

| PR | Content | Needs |
|---|---|---|
| 1 | The images, the nodes, the comparison, the commands, and Supervision's cases, with the fixes in `lab/site/` and the exceptions | This spec, and its plan |
| 1b | Supervision's fixes in `src/sim/`, their exceptions removed | PR 1, #260 merged |
| 2 | Operation, the BMCs, `check_bmc` | PR 1 |
| 3 | Slurm, and Supervision's `on_fail` drain | PR 1 |
| 4 | The federator | PR 1, and #260 for a fix in `federator.ts` |

- **PR 1 comes before the plan of #262,** and PR 1b too if #260 is merged by then. The others help it, and do not hold it.
- PR 2 and PR 3 can swap. Each stops with a useful result if the next is not built.
- **No larger lab on the real packs after PR 4** for now (maintainer, 2026-12-26, decision 3 of [PR 4's plan](../plans/2026-12-26-real-packs-federator.md)): the differences found are fixed or written down. An issue of its own if a real site shows more.

## Left to the builder

- How the nodes refuse SSH, and how the build fetches the pinned commit.
- The language of the stand-ins, and of the BMC server. `dmesg` must honour `--level`, or an Xid also fails `ssh_check_dmesg_errors`; the probes call `sudo -n`.
- How an `AUDIT` line is tied to its case. The lab's job ids can repeat after a reset, so they will not do; a refused form with the case's name in `X-BlueBanquise-Job` marks both logs.
- The names of the cases and the layout of the report.
- Which healthy host stands for that situation on the lab's side.
- The memory limits, after measuring.

## My calls

1. A compose project of its own in `lab/packs/`, not a profile of the lab.
2. The four packs in one container, as on a management host.
3. The simulator's probe lists for the same groups.
4. Shapes and normalized messages are compared, not values, and in a list only the case's own host.
5. An exception that matches nothing fails the run.
6. `make lab-packs` stays out of `make lab-test`.
7. `lab-packs-up` on port 18180, for goal 4.
8. Redfish for the BMCs, since HTTPS is simpler to play than IPMI.
