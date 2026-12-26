# The real packs beside the lab, PR 3: Slurm

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `make lab-packs` also compares the real Slurm pack with the lab, a probe that fails drains its node on both sides, and the simulator answers a drain and a resume as that pack does.

**Architecture:** The packs' image gains the role `bluebanquise_slurm` and one Python file that stands in for `sinfo`, `squeue` and `scontrol`, on a small state file. No Slurm runs. The simulator's fixes come first, in a pull request of their own.

**Tech Stack:** As in PR 2. The stand-in uses the standard library of the image's Python 3.9.

**Spec:** `docs/superpowers/specs/2026-12-23-real-packs-design.md`, "the spec" below. PR 2's plan, `2026-12-24-real-packs-operation.md`, explains the comparison this one extends. Issue #272.

## Two pull requests

| PR | Title | Waits on | Tasks |
|---|---|---|---|
| 3a | `fix(sim): answer as the real Slurm pack` | #262's 3a (#308), which edits `src/data/{wire,normalize/jobs}.ts` too | 1 |
| 3b | `feat(lab): compare the lab with the real Slurm pack` | 3a | 2 to 4 |

3a edits none of S4c's files (#133). 3b edits `README.md` and `CLAUDE.md`: check them against the other work of that day, #302 included.

## Decisions

Decisions 2 to 5 change what the demo shows, or leave a known gap in it. I confirmed them on 2026-12-26.

1. **Stand-in commands, no real `slurmctld`.** The trial below says they are enough. Their rules come from Slurm's source, 22.05 to 26.05. They play 25.11 without accounting, as BlueBanquise's Slurm role sets it up by default, and were never compared with a Slurm that runs.
2. **The results say what the pack says.** `drained` and `resumed`, in place of `drained (idle)` and `drained, 2 jobs still running`. The pack writes `c001 drained`; BBUI drops the name, which its row already shows. The count of jobs goes, since no site gives it there. The Operations spec (`2026-12-15-operations-page-design.md`) has that count in an example: a gap from an approved design.
3. **A running job shows no result before it ends,** as decided for Operation. The real worker writes them all at the end. A drain of 33 nodes reads "0/33", then "Success".
4. **A resume of a node already in production fails.** Slurm refuses it, so the job ends `failed` with Slurm's words, and the other nodes of the job are resumed all the same. BBUI can send one: the form of the Slurm page takes any node, two people can resume the same one, and the menus still offer Resume on a node that is `idle*` after a first resume, since BBUI reads it as Down. In the demo that is c145, for the 5 minutes before Slurm sets it down again.
5. **Two gaps stay, each an issue of its own:**
   - **The demo's `on_fail` requeues the jobs of the node (#310).** A real drain lets them end. The GPU scenario is built on that requeue: its load falls, and its job waits. Changing it is a change of the scenario.
   - **A node just resumed is "not responding" (#311)** until its `slurmd` has registered again. The pack says `error`, `idle* (not responding): [jdoe] why`. BBUI reads that as Down, with the reason of the old drain where Slurm keeps it, until its next read. The lab puts the node back at once.
6. **Slurm runs last,** after Supervision and Operation. The run goes from about 2 to about 4 minutes.

## What the trial settled

Run on 2026-12-24 with the real pack at the pinned commit, thrown away since. Its files are in the maintainer's `.superpowers/sdd/2026-12-24-real-packs-slurm-trial/`.

| Question | Answer |
|---|---|
| Are three stand-in commands with a state file enough for a drain, then a resume? | Yes, through the API, the worker, `sudo` and the pack's own wrapper |
| Does Supervision's `on_fail` drain the node? | Yes, with `sudo /usr/bin/scontrol`, which the role allows through `bluebanquise_supervision_sudoers_commands` |
| Is the Action event there when the probe's job ends? | Yes. Nothing to wait for on the real side |
| Does the Slurm role install without systemd? | Yes, with `--skip-tags service`, once the user `slurm` exists |
| Does `lab/site/http/nodeset.ts` order hosts as ClusterShell? | Yes: 406 sets of the lab's names, no difference in the order nor in the folded text |

- **The pack calls five command lines,** and the trial met no other: `sinfo --noheader --Node --format=%N|%T|%C|%H|%P|%E`, the same with `%N`, `squeue --noheader --format=%T`, `scontrol update NodeName=… State=DRAIN Reason="…"`, and `… State=RESUME`. `on_fail` adds `scontrol update nodename=… state=drain reason="…"`.
- **`on_fail` only runs on a new error.** A host whose error is not acknowledged is not drained again. c001 is in that state when Supervision's cases end.
- A reason with quotes, `é`, `—`, `%` and `|` comes back whole.
- `on_fail` was seen by hand, then in a run of Supervision and Slurm together, once the case acknowledged c001 first.
- The three packs took 197 s to ask. The highest memory of the packs' container was 210 MiB. Not measured under a burst of logins.

**The differences found:**

| Subject | Real pack | Lab | What to do |
|---|---|---|---|
| Text of a result | `c001 drained`, `c001 resumed` | `drained (idle)`, `drained, 1 job still running`, `resumed` | 3a, decision 2 |
| `results` of a running job | `{}` | Those of the nodes done | 3a, decision 3 |
| Resume of a node in production | `failed`, with `scontrol`'s refusal | `success` | 3a, decision 4 |
| `reason` of a resume | `null` | Absent | 3a |
| A node just resumed | `idle*`, `error` | `idle`, `ok` | Exception, decision 5 |
| Reason and its time, after a resume | Kept until a job starts on the node, by Slurm 23.11 to 25.11 without accounting. The other versions, and accounting, clear them | Cleared | Exception: where Slurm keeps the reason, BBUI still shows it in the journal line of an `on_fail` drain, and on a node just resumed (#311) |
| A drained node that stops answering | `drained*`, `error`, ` : Not responding` after the reason, a new time | `drained`, `maintenance`, the reason and time of the drain | Exception, #315. Found in review, not in the trial |
| Before the worker's first read | No node, `as_of: null`, `cpus` and `jobs` empty | Always read | Exception |
| `slurmctld` does not answer | `error` set, the old states kept, a drain `failed` | Never happens | Exception |
| `hosts` of the job that keeps c001 busy | 2 nodes | 99 nodes | Exception: the lab's job must outlast the requests |
| Partitions of a down node | 3, on c002 | 2, on c145 | Exception: not the same node |
| Too many hosts | `Slurm has 3` | `Slurm has 448` | Exception: the size of each side |
| The end of the message for a bad nodeset | ClusterShell's words | Ours | Exception, as for Operation |
| `api/hosts/<host>`, its `summary`, the pages | Served | Absent | Exception, as for the others |
| 404 and 405, `HEAD` and `OPTIONS` | Flask's | JSON, 405 | Exception, as for the others |
| Zone of the Action event's time | `+00:00` | `Z` | Exception, the one the Error event has |

## What this changes for #262 and #264

- **`SlurmHosts.as_of` is `null`, `cpus` and `jobs` are `{}`** until the worker's first read, as #262's plan says. The summary then says `unknown`, `no node`.
- **When Slurm does not answer,** `api/hosts` is a 200 with `error` set and the nodes of the last read. Their `as_of` ages.
- **For #264:** a job starts with `Waiting for the worker`, up to a second. After a resume, expect decision 5's `idle*`: the host page's run waits three periods for the state, so it does not stop on it. The other pages show Down.

## Global Constraints

- Those of PR 2's plan.
- 3a: branch `fix/slurm-wire`. 3b: branch `feat/lab-real-slurm`. Each from the latest `origin/main`, in its own worktree.
- 3b changes nothing in `src/`.
- The stand-in is the image's own: nothing of Slurm is installed, and no Slurm source is copied.
- `lab-packs-up` still publishes `127.0.0.1:18180` only.

## Review Focus

1. **Two people resume the same node.** The second job fails and says why, and the node stays in production. Test: Task 1.
2. **A resume of three nodes, one of them never drained.** The two others are back, the job is `failed`, and its message counts `2 done, 1 failed`. Test: Task 1.
3. **A node whose name starts another's.** `c1` never loses the start of `c10 drained`. Test: Task 1.
4. **A new version of the pack asks the stand-in for something else.** The job fails, and the run prints the command line that was refused. Test: Task 2.
5. **Slurm's cases on a host whose error is not acknowledged.** `on_fail` would not run, and the case would wait for nothing. It acknowledges first. Test: Task 4, by running the packs in order.

---

## PR 3a: the simulator

### Task 1: A drain and a resume, as the worker writes them

**Files:**
- Modify: `src/sim/slurm-actions.ts`, `src/sim/serialize/jobs.ts`, `src/data/normalize/jobs.ts`, `src/data/wire.ts`
- Test: `src/sim/slurm.test.ts`, `src/data/normalize/jobs.test.ts`, `src/components/actions/ResultView.test.tsx` (its `DRAINED` quotes a text that no longer exists)

**Interfaces — produces:**

```ts
// slurm-actions.ts
/** What Slurm says of a resume it refuses (_valid_node_state_change, slurmctld/node_mgr.c). */
export const notDown = (name: string) =>
  `scontrol update NodeName=${name} State=RESUME failed: slurm_update error: Invalid node state transition`;

// wire.ts, PackJob
/** `null` for a resume of the Slurm pack. */
reason?: string | null;
```

- **`launch`** takes a `perHost` that gives `{ ok, detail }`, as `startJob` does.
- **`drain`** gives `<host> drained`, with or without jobs on the node. **`resume`** gives `<host> resumed` for a node that is drained or down. For another it gives `{ ok: false, detail: notDown(name) }`, and changes nothing.
- **`packJobs`** empties `results` of a Slurm job that runs, as it does for Operation, and writes `reason: null` for a Slurm job with no reason.
- **`fromPackJobs`** drops the host's own name and the space after it from the start of a detail of the Slurm pack, and of no other: Supervision's refusals start with it too (`c001 is not in maintenance`). `done` stays the number of results.

- [ ] **Step 1: Write the failing tests.**
  - `slurm.test.ts`: the texts above, for an idle node and for one with jobs. A resume of `c145` (down), `c098` (drained) and `c001` ends `failed`, with `c001`'s detail `notDown('c001')`, the message `3 hosts: 2 done, 1 failed (c001)`, and the two others in production. A second resume of `c098` fails, and it stays in production. So does a second one of `c145` while it is `idle*`.
  - `slurm.test.ts`, on `packJobs`: a drain of three nodes has `results: {}` after its first node, and three once ended; a resume has `reason: null`.
  - `jobs.test.ts` of the normalizer: `c1 drained` reads `drained` for `c1`; `c10 drained` in the result of `c1` stays whole; `scontrol update NodeName=c1 …` stays whole; so does Supervision's `c1 is not in maintenance`; `reason: null` gives `''`.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/slurm.test.ts src/data/normalize/jobs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again,** then `src/sim`, `src/data` and `src/components/actions` under the machine lock. Expected: PASS. In the trial, four tests of `slurm.test.ts` quoted the old texts, and those of the scenarios and of the plans passed unchanged.
- [ ] **Step 5: Commit** `fix(sim): answer a drain and a resume as the real worker`.
- [ ] **Step 6: Before the pull request:** `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-test` and `make lab-packs`. `make test-screens` finds no difference: no picture shows a result. Put in the pull request a before and after, at 2560 x 1440, of the result of a drain on a node with jobs.

---

## PR 3b: the comparison

### Task 2: The real pack and its stand-in, on 127.0.0.1:18180

**Files:**
- Create: `lab/packs/image/slurm/lab-slurm`
- Modify: `lab/packs/image/{Dockerfile,inventory.yml,playbook.yml,start.sh}`, `lab/packs/compose.yml`, `lab/packs/packs.sh`, `tests/make/lab-packs.sh`, `tests/make/e2e-lock.sh`

**Interfaces — produces**, in the shared volume:

| File | Effect |
|---|---|
| `/faults/<host>/slurm` | A word per line. `job`: a job runs on the node. `down`: the node is down and not responding, drained or not |
| `/faults/slurm-ctld` | `slow`: each command waits until the file goes. `dead`: each command fails, as when `slurmctld` does not answer |
| `/faults/start-slurm` | Lets Slurm's worker start |

- **`lab-slurm`** is one file, linked as `/usr/bin/sinfo`, `/usr/bin/squeue` and `/usr/bin/scontrol`. It keeps the nodes in `/var/lib/lab-slurm/nodes.json`, under a lock, since `on_fail` and the worker may write at once. Its rules:

  | Asked | Answer |
  |---|---|
  | A drain | `drained`, or `draining` with a job. The reason loses one pair of quotes around it. No reason: refused |
  | A resume of a drained or down node | `idle*` for 4 s, then `idle`, or `mixed` with a job. The reason and its time stay |
  | A job that starts on a node in production | The reason and its time go |
  | A node that goes down | `down*`, or `drained*` when it was drained. Its reason is `Not responding`, or the one it had with ` : Not responding` after it, once. The time is new |
  | A resume of another | Exit 1, `slurm_update error: Invalid node state transition` |
  | An unknown node | Exit 1, `slurm_update error: Invalid node name specified` |
  | `dead` | Exit 1, `Unable to contact slurm controller (connect failure)` after `slurm_load_partitions: `, `slurm_load_jobs error: ` or `slurm_update error: ` |
  | Any command line that is not one of the five, or `on_fail`'s | Exit 1, and `lab-slurm: refused: <the line>` on stderr. The worker and `on_fail` log it. The stand-in cannot write to the container's log itself: it runs as `slurm`, and that log is root's |

  `sinfo` prints one line per node and partition, as `--Node` does. A node with a job has a quarter of its CPUs allocated. Those of a drained or down node count in `other`.
- **Image.** `useradd --system slurm` before the playbook, whose last role is `management.bluebanquise_slurm`.
- **Inventory.** `bluebanquise_slurm_refresh_interval: 3`. `on_fail` joins in Task 4, with its exceptions.
- **`start.sh`** writes the three nodes, idle, c001 and c002 in `cpu*`, `debug` and `preempt` with 128 CPUs, g001 in `gpu` and `preempt` with 96. The API runs as `bluebanquise-slurm-api`, the worker as `bluebanquise-slurm` after `start-slurm`. Apache waits for port 8095 too.
- **`packs.sh`.** `up` creates `start-slurm` with the two others, and prints Slurm's address and a command that puts a job on c001. After a run, the lines of `packs.log` that hold `lab-slurm: refused`, wherever it is in them, are printed, as the BMCs' log is.

- [ ] **Step 1: Write the failing checks** in `tests/make/lab-packs.sh`: `up` creates the three start files; the new lines it prints; a `packs.log` with a refused line prints it, and one without prints nothing.
- [ ] **Step 2: Run** `tests/make/lab-packs.sh`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again,** and `tests/make/e2e-lock.sh`. Expected: PASS.
- [ ] **Step 5: Run** `make lab-packs-up`, then, as `jdoe`: a drain of `g001,c001` answers `drain requested on c001,g001` and ends `success`; a resume of `c[001-002],g001` ends `failed`, `3 hosts: 2 done, 1 failed (c002)`; c001 says `idle*`, then `idle` within 10 s. `runuser -u slurm -- sinfo --version`, in the container, is refused with that line on stderr. Then `make lab-packs-down`, and `make lab-packs`: both reports pass as on `main`.
- [ ] **Step 6: Commit** `feat(lab): run the real Slurm pack over stand-in commands`.

### Task 3: Slurm's cases

**Files:**
- Create: `lab/packs/cases/slurm.ts`, `lab/packs/cases/slurm.test.ts`
- Modify: `lab/packs/{seen,registry,exceptions,nodes}.ts`, `lab/packs/nodes.test.ts`; record `lab/packs/recorded/*`

**Interfaces — produces:**

```ts
// seen.ts
export type Pack = 'supervision' | 'operation' | 'slurm';
// nodes.ts
export type Fault = 'dmesg' | 'gpus' | 'stopped' | 'no-ssh' | 'bmc' | 'slurm';
export function startSlurm(folder?: string): void;
/** Of /faults/slurm-ctld. null removes the file. */
export function setController(state: 'slow' | 'dead' | null, folder?: string): void;
// exceptions.ts
export const SLURM: Exception[];
```

**"The reads"** are four cases: `summary` (as `akim`, `listed`, the case's host only), `hosts` (`listed`, the case's host only), `host` and `host-summary`. **`jobs`** is `api/jobs?host=<host>`, its newest job kept. Each write is followed to its end.

| Situation | Real | Lab | Cases, in order |
|---|---|---|---|
| `never` | c001, worker not started | c001 | The reads, not `listed`, the last two a 404 on both sides |
| `healthy` | c001, worker started | c001 | The reads |
| `protocol` | c001 | c001 | No login, wrong password, `akim` on each operator route (403), a form (415), unknown path, host and job, a wrong method on each route, `HEAD`, `OPTIONS`, the pages; a body that is no object; `hosts` missing, blank, a number, too long, with a bad character, unknown, backwards, too many, nested, with an open or a lone closing bracket, with an empty element; `reason` missing, blank, a number, starting with `-`, on two lines, with a tab, with U+2028, of 194 characters |
| `order` | c001 | c001 | Drain of `g001,c001`, of `c002,c001` and of `c001,c001`; resume of `g001,c002,c001` |
| `drain` | c002 | c002 | Drain with the reason `  disk "swap" é — 50 % \| done"  `; the reads, once the summary says so; `jobs`; that job as `akim` (403); a drain again, with a reason of 193 characters; resume |
| `resumed` | c002, drained then resumed | c002, the same | The reads; `settled`: `hosts` once the summary says `idle`; resume again; resume of `c[001-002]`; `jobs` |
| `draining` | g001, with a job | g042 | Drain; the reads; resume |
| `down` | c002, `down`, after a job that cleared its reason | c145 | The reads |
| `lost` | c002, drained, then `down` | c002, drained, then powered off | The reads. After: the node back in production |
| `busy` | c001, in a drain of `c001,g001` that a `slow` controller holds | c001, in a drain of `c[001,003-100]` | `jobs`; that job; a drain of c001 and a resume of `c[001-002]` (409). After: `slow` removed, the job ended |
| `ctld` | c002, controller `dead`, once the summary says `Slurm not read` | c002 | The reads; drain; `jobs`. After: the controller back |

- `prepare` clears the faults of the three nodes and the controller's, resumes those that are out, and waits for `idle`.
- Every write case checks its `AUDIT` line, or that there is none.
- **Exceptions** in a new `SLURM` list, from the table of differences. Those that the other packs have share their reason.

- [ ] **Step 1: Write the failing tests** in `slurm.test.ts`, as in `operation.test.ts`: the names are unique, and each situation has its expectations. In `nodes.test.ts`, `setController` writes and removes its file.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run lab/packs`. Expected: FAIL.
- [ ] **Step 3: Implement,** then run `make lab-packs` and settle each difference as the spec's section 6 says. One that is in no row of the table above goes in the pull request's text.
- [ ] **Step 4: Run** `make lab-packs` three times. Expected: PASS, with the same counts. Then record the run: `recorded.test.ts` reads one for each pack of the registry. Run step 2's command again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(lab): compare the real Slurm pack with the lab`.

### Task 4: `on_fail`, the recorded run, the docs

**Files:** `lab/packs/image/inventory.yml`, `lab/packs/cases/{supervision,slurm}.ts`, `lab/packs/exceptions.ts`, `lab/packs/recorded/*`, `lab/packs/recorded.test.ts`, `lab/packs/compose.yml`, `README.md`, `CLAUDE.md`

- **Inventory.** `bluebanquise_supervision_sudoers_commands: [/usr/bin/scontrol]`, and for `fn_compute` and `fn_gpu`:

  ```yaml
  actions:
    on_fail: 'sudo /usr/bin/scontrol update nodename=$SUPERVISION_HOST state=drain reason="[supervision] $SUPERVISION_PROBES"'
  ```

  The comment "No on_fail yet" goes.
- **Supervision's cases.** Each `events: ['Error']` becomes `['Error', 'Action']`, but for `gpu-hot`.
- **Exceptions.** "The real nodes have no on_fail" goes. `gpu-hot/events` keeps its Action event, missing on the real side, under the reason of proposal 5: that probe does not fail there. The exception for the time of an event covers `body.1.time` as well. Supervision's cases now drain c001, and the stand-in keeps the reason after the resume: the exceptions of the kept reason cover `healthy` too, whose `reason` is `[supervision] ssh_check_dmesg_errors` on the real side.
- **A Slurm situation, `on-fail`,** after `lost`: the real c001, probed and acknowledged, then given `crit|EXT4-fs error (device nvme0n1p3)` in its kernel log and probed again; the lab's c017, which starts drained by the same probe. Cases: the reads. The reason is `[supervision] ssh_check_dmesg_errors` on both sides. After: the fault removed, c001 probed and acknowledged.

- [ ] **Step 1: Change the inventory alone,** and run `make lab-packs`. Expected: FAIL. "The real nodes have no on_fail" matches nothing, but for `gpu-hot/events`. New differences: the time of the Action events, and the reason of Slurm's `healthy` cases.
- [ ] **Step 2: Implement the rest.** Run it again. Expected: PASS.
- [ ] **Step 3: Record the run again,** `recorded/<pack>.{real,lab}.json` for the three packs and the `AUDIT` lines of both logs. In `recorded.test.ts`, "lets no other event pass for the Action event of the lab" keeps its name and changes `gpu-hot/events`. A new test: with `never/hosts` of the real side holding what `healthy/hosts` does, the report fails.
- [ ] **Step 4: Measure** the memory over two runs, and the packs under 200 logins to Slurm, 8 at a time, as `compose.yml` tells. Set the limits by its rule, and change its comment.
- [ ] **Step 5: Docs.** README, "The real packs": Slurm is compared, with stand-in commands written from Slurm's source; the time a run takes; the case file; the names of the recorded files; `slurm` and `slurm-ctld` in the table of faults; the memory. CLAUDE.md: `lab/packs/`. In both, the federator is what is left.
- [ ] **Step 6: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-test`, `make lab-packs`. Expected: PASS.
- [ ] **Step 7: Commit** `feat(lab): drain a real node when its probe fails`.

## Not compared, or not known

- **A Slurm that runs.** The refusals, `idle*` and what becomes of a reason come from reading `slurmctld/node_mgr.c`. The stand-in plays 25.11 without accounting. 23.11 to 25.05 differ by one text: they refuse a resume with `Invalid node state specified`, where 25.11 and later say `transition`. A resume that clears the reason, as the other versions and accounting do, is not compared. How long a real node stays `idle*` depends on its `slurmd`.
- **The CPUs of a node that is out.** `sinfo` counts them in `other`, the simulator in `idle`: its `other` is always 0. The comparison only looks at their type, and BBUI does not read them.
- **Host names the lab does not have.** With two numbers or a suffix, `r1c10n1,r1c2n1` or `c10-ib,c2-ib`, ClusterShell sorts by number and the lab by text. With mixed widths, `c[9-11]` folds to `c9,c[10-11]` in the lab: the same hosts, written otherwise.
- **The pack's job page.** No case asks for it, as for Operation: BBUI reads the API.
- **`Waiting for the worker`,** the message of a job for its first second at most: the lab never gives it.
