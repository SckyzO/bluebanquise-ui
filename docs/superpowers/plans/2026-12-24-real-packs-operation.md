# The real packs beside the lab, PR 2: Operation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `make lab-packs` also compares the real Operation pack with the lab, over simulated BMCs, and the simulator writes jobs and consoles as that pack does.

**Architecture:** The packs' image gains the roles `conman`, `bluebanquise_power` and `bluebanquise_operation`, and the project gains one container that plays the three BMCs in Redfish. The comparison's programs, written for Supervision, take a list of packs. The simulator's fixes come first, in a pull request of their own.

**Tech Stack:** As in PR 1, plus Python 3.9 (standard library only) for the BMCs.

**Spec:** `docs/superpowers/specs/2026-12-23-real-packs-design.md`, "the spec" below. PR 1's plan, `2026-12-23-real-packs.md`, explains the code this one changes. Issue #272.

## Two pull requests

| PR | Title | Waits on | Tasks |
|---|---|---|---|
| 2a | `fix(sim): answer as the real Operation pack` | #287, which edits the same files of `src/sim/`. Never beside S4c (#133), which edits `scenarios.ts` and `index.test.ts` | 1 and 2 |
| 2b | `feat(lab): compare the lab with the real Operation pack` | 2a | 3 to 6 |

The spec puts a simulator fix in a pull request of its own, after the comparison that finds it. Here a trial has already found the differences, so the fixes go first: #262's host page needs them, and 2b then has no exception to write and remove. If 2b finds one more, it is an exception with an issue number.

The order, with the other work on the same files:

1. #287, #122's PR A.
2. 2a and #122's PR B, side by side: PR B takes `src/sim/index.ts`, which 2a does not touch.
3. S4c (#133), never beside either of them.
4. #262's 3a, then 3b. 2b comes after 2a, when its files are free.

## Decisions

I settled the first four on 2026-12-24. The second, third and fourth accept a difference from the approved mockup.

1. **2a comes before 2b,** as above.
2. **The demo's console looks like a real one.** `conmand` writes the date in front of each line, and its own notes start with `<ConMan>`. It writes nothing when a host is powered off or on through its BMC. So the `[conman] power off through bluebanquise-power` lines go, and the notes and dates change. This differs from the approved mockup.
3. **The demo's results use the tool's words:** `reset`, `next boot: pxe`, `could not discover Redfish system`, in place of `reset sent, booting`, `next boot set to the network (PXE)`, `BMC error: no answer`. Also different from the mockup.
4. **A running power job shows no result before it ends.** The real pack gives `results: {}` until the tool has done every host; the simulator fills it 16 hosts at a time. So an action on 33 hosts reads "0/33" until it ends, then "Success", and its nodes are all done at once. Otherwise #264 would build on a progress that no site gives. Slurm's worker writes its results at the end too: PR 3's to settle.
5. **No `conmand` during a run.** The runner writes the log files, in the format the trial recorded. A real `conmand` would need a serial line behind each BMC, and would compare nothing more: the pack only reads files.
6. **The BMCs are a Python file in the node's image,** not a folder of their own as the spec says. The dev image has neither Python nor `openssl`, and the node's has the first and can install the second.
7. **The packs run one after the other,** Supervision then Operation, since the lab has one world. The run goes from about 1 to about 2 minutes.
8. **The lab sorts the hosts of a write,** as ClusterShell does. That fix is in `lab/site/`, so it goes in 2b.

## What the trial settled

Run on 2026-12-24 with the real pack at the pinned commit, thrown away since. Its files are in the maintainer's `.superpowers/sdd/2026-12-24-real-packs-operation-trial/`.

| Question of the spec | Answer |
|---|---|
| Does `bluebanquise-power` accept our Redfish server? | Yes, for `status`, `on`, `off`, `reset` and the three boot devices. So does `check_bmc` |
| Does the `conman` role install without systemd? | Yes, with `--skip-tags service`. The four roles: 70 tasks, none failed |
| What does `conmand` write with no console behind it? | `<ConMan>` notes: log opened, connected, disconnected |

- **What `conmand` writes** with the role's settings, a file standing in for the serial line (`^M` is a carriage return):

  ```text
  ^M
  <ConMan> Console [c001] log opened at 2026-12-24 09:30:33 UTC.^M
  ^M
  <ConMan> Console [c001] connected to "ssh.exp" (pid 1106).^M
  2026-12-24 09:30:33 Rocky Linux 9.6^M
  2026-12-24 09:30:33 ^M
  2026-12-24 09:30:33 c001 login: root^M
  ```

  The pack removes the carriage returns, the colors and the control characters before it answers. The role also sets `timestamp=1h`, so an idle console gets a `<ConMan>` note every hour. I read that one in the configuration, and did not see it written.
- **The console route:** the first answer has the last 64 KiB and `reset: true`. The next ones have what was written since `offset`, with `reset: false`, or the new file from its start after a rotation.
- A job takes about 2 s, 1.3 s in the lab. The whole list of requests took 44 s.
- A form sent to a path that does not exist, `/api/mark`, is refused with a 415 and an `AUDIT` line on both sides. One mark then serves every pack.
- Highest memory during Operation's requests: the packs' container 169 MiB, the BMCs 17 MiB. Not measured under a burst of logins.
- `conman` needs `conman-0.3.1-7.el9`; the `infrastructure` collection needs `ansible.posix`, 2.2.2 in the trial.

**The differences found:**

| Subject | Real pack | Lab | What to do |
|---|---|---|---|
| Console that grew | What is new, `reset: false` | All of it, `reset: true` | 2a |
| Console text | Dates, `<ConMan>` | No date, `[conman]` | 2a |
| Text of a result, and of a mute BMC | See decision 3 | | 2a |
| `results` of a running job | `{}` | Those of the batches done | 2a |
| `hosts` of a write, `g001,c001` | `c001,g001` | As sent | 2b, `lab/site/http/nodeset.ts` |
| `inode` without `offset` | Ignored | 400 | 2b, `lab/site/http/operation.ts` |
| A negative `offset` | 500 | 200 | Exception: BBUI never sends one. A fault of the pack: a note for upstream in `lab/reference/README.md` |
| Too many hosts | `this pack knows 3` | `this pack knows 488` | Exception: the size of each side |
| `hosts` of the job that keeps c001 busy | 2 hosts | 129 hosts | Exception: the lab's job must outlast the requests |
| `command` of a job | The command line | Absent | Exception: not read |
| The end of the message for a bad nodeset | ClusterShell's words | Ours | Exception: BBUI builds the nodeset itself |
| A host with no console log | 404, naming the file | Always a log | Exception |
| A power state never read | `unknown`, `power state not read yet` | Read from the start | Exception |
| `api/hosts`, `api/hosts/<host>`, its `summary`, `api/jobs/<job>/log`, the pages | Served | Absent | Exception, as for Supervision |
| 404 and 405, `HEAD` and `OPTIONS` | Flask's | JSON, 405 | Exception, as for Supervision |

## What this changes for #262

For its plan 3 (branch `docs/plan-live-packs`), read at `991057e`:

- **Task 7 waits for 2a.** `toneOf` looks for `[conman]` and for `[  OK  ]` at the start of a line. On a site it would match neither. 2a fixes it in `src/data/normalize/console.ts`, the file that Task 7 extends with `appendConsole`.
- **The lab's console then grows as a real one,** so `lab/tests/browser/host.spec.ts` can follow it, and the line on the console's `offset` in "Not checked" goes. `reset: true` stays possible in the lab without a rotation, when the reader is more than 400 lines late.
- **`offset` counts the bytes of the file, not of `text`,** which has lost its carriage returns and colors. Send back the one received, never compute it. Its rule on a first answer above 65,536 is right.
- **A color cut between two answers** leaves a few characters such as `[32m` on screen. That is a limit of the pack: nothing to do in BBUI.
- **The 404 of a host with no log** is `No console log for c001: /var/log/conman/c001.log does not exist (is the host in conman.conf, is conman running?)`. The lab never gives it: only a fixture can test it.
- **The recorded runs move:** Task 7 reads `lab/packs/recorded/real.json`, which becomes `supervision.real.json` in 2b. The second of the two to merge corrects the path.
- **For #264:** a job starts with the message `Waiting for the worker`, up to a second, and `results` is `{}` until it ends.
- The summary, the power states, the jobs and the refusals are as its plan has them.

## Global Constraints

- Those of PR 1's plan, but for "PR 1 changes nothing in `src/`".
- 2a: branch `fix/operation-wire`. 2b: branch `feat/lab-real-operation`. Each from the latest `origin/main`, in its own worktree.
- 2b changes nothing in `src/`, but for that path if #262's 3b is in.
- The simulator stays deterministic: dates come from `w.now`, in UTC.
- The commit stays named once, in `lab/packs/packs.sh`. The BMCs' password is `admin-lab`, and their key is made by the build of an image that is never pushed.
- The BMCs publish no port, and `lab-packs-up` still publishes `127.0.0.1:18180` only.

## Review Focus

1. **A reader that falls behind the 400 lines the simulator keeps.** It gets everything again with `reset: true`, never a text with a hole. Test: Task 2.
2. **A prompt left open, then a line.** The answers put end to end are the whole text. Test: Task 2.
3. **Supervision stops half way with a BMC dead.** Operation still runs, from clean nodes, and the report shows both packs. Test: Tasks 4 and 5.
4. **The worker starts too early.** The case of a state never read would pass on a state already read: its exceptions then match nothing, and the run fails. Test: Task 6, on the recorded run.
5. **`PACKS_DIR` is a clone without `collections/infrastructure`.** It stops before any build and names the missing file. Test: Task 3.

---

## PR 2a: the simulator

### Task 1: The jobs, as the worker writes them

**Files:**
- Modify: `src/sim/operation.ts`, `src/sim/serialize/jobs.ts`, `src/sim/baseline.ts`, and every other `state: 'bmc'` that `grep -rn "'bmc'" src/sim` finds
- Test: `src/sim/operation.test.ts`, `src/sim/slurm.test.ts` and `src/sim/supervision.test.ts` where they quote the old text

- [ ] **Step 1: Change the tests.** In `operation.test.ts`: `reset` gives `reset`; `pxe`, `disk` and `bios` give `next boot: pxe`, `next boot: disk`, `next boot: bios`; c330 gives `{ ok: false, detail: 'could not discover Redfish system' }`. Add: `operationSummary` gives c330 the text `BMC error: could not discover Redfish system`; in `packJobs`, a power off of 33 hosts has `results: {}` after its first batch, and 33 results once ended.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run src/sim/operation.test.ts`. Expected: FAIL on the old texts.
- [ ] **Step 3: Implement.** One exported constant, `NO_BMC = 'could not discover Redfish system'`, for the action and for `power.detail`. `BOOT_DEVICES` goes. The text of `check_bmc` stays: it is another tool's. `packJobs` empties `results` of an Operation job that runs; `startJob` does not change.
- [ ] **Step 4: Run it again,** then `src/sim` under the machine lock. Expected: PASS.
- [ ] **Step 5: Commit** `fix(sim): answer power jobs as the real worker`.

### Task 2: The console, as conmand writes it and the pack reads it

**Files:**
- Modify: `src/sim/world.ts`, `src/sim/operation.ts`, `src/sim/baseline.ts`, `src/sim/scenarios.ts`, `src/sim/serialize/console.ts`, `src/data/normalize/console.ts`, `lab/site/http/operation.ts`
- Test: `src/sim/operation.test.ts`, `src/sim/index.test.ts` (its last console line now has a date), `src/data/normalize/console.test.ts`, `lab/site/http/operation.test.ts`

**Interfaces — produces:**

```ts
// world.ts, SimHost
/** Bytes of the console log before `console`: the lines the cap has dropped, line feeds included. */
consoleDropped: number;

// operation.ts
export function initialConsole(name: string, at: number): string[];
/** Adds a line, dated `at`, `w.now` by default. */
export function consolePush(w: World, h: SimHost, text: string, at?: number): void;

// serialize/console.ts
export function consoleWire(h: SimHost, since?: { offset: number; inode: number }): OperationConsole;
```

- **`consoleWire`:** `offset` is always `consoleDropped` plus the UTF-8 bytes of the kept text. Without `since`, or with another inode, an offset past the end or one before `consoleDropped`: all the kept text, `reset: true`. Otherwise the bytes after `since.offset`, `reset: false`.
- **The text:** each line starts with `YYYY-MM-DD HH:MM:SS `, UTC, the prompt included. `initialConsole` starts with the four lines of the trial above, an empty line before each note, the notes without a date, `at` being the host's `upAt`. The device is `"ssh.exp"` and the pid `1106`, the same for every host.
- **The `[conman] power …` lines go,** in `operation.ts` and `baseline.ts`, with the empty line before them. A boot keeps its length, which the scenarios and `upAt` rely on: `SETTLE_MS` goes from 400 to 920, for the two lines of 260 ms. `bootLines` and `bootSequence` lose their `reason`.
- **c017's EXT4 line** is dated `now - 3 * HOUR`, when its error starts.
- **`toneOf`** drops a leading date before it looks: `<ConMan>` is `dim`, `[  OK  ]` is `ok`. `[conman]` goes. The date stays in `text`.
- **`lab/site/http/operation.ts`** passes `offset` and `inode` to `consoleWire`, and compares nothing itself.

- [ ] **Step 1: Write the failing tests.**
  - `consoleWire`: the first answer; nothing new gives `text: ''` and `reset: false`; three pushes read one by one, put end to end after the first answer, equal the whole text, with an open prompt before them and a line that holds `×`; 450 pushes, then an offset from before them gives `reset: true` and the 400 lines kept, and an offset from after the 100th push reads on; an offset at the end of a line that has no line feed yet, once that line is dropped, gives `reset: true`; another inode, and an offset past the end, give `reset: true`.
  - `fromConsole`: `2026-12-24 09:30:36 [  OK  ] Started OpenSSH` is `ok`, `<ConMan> Console [c001] log opened at 2026-12-24 09:30:33 UTC.` is `dim`, `2026-12-24 09:30:33 c001 login: ` has no tone, and each keeps its text.
  - `power off` adds no line, and the two tests that end on a `[conman] power` line change. `power on` adds the boot, its first line dated 260 ms after the action. The tests of `upAt` pass unchanged.
  - The route: a second call after a push, with the first answer's `offset` and `inode`, gives the new line alone.
- [ ] **Step 2: Run** `flock /tmp/bbui-e2e.lock ./devctl run pnpm vitest run src/sim/operation.test.ts src/sim/index.test.ts src/data/normalize/console.test.ts lab/site/http/operation.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit** `fix(sim): write and serve consoles as conman and its pack do`.
- [ ] **Step 6: Before the pull request:** `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-test`, and `make lab-packs`, since `src/sim/` changed. Then `make test-screens`: it fails on the host's Console pictures and on no other. List them in the pull request, with a before and after of the Console page at 2560 x 1440.

---

## PR 2b: the comparison

### Task 3: The real pack and its BMCs, on 127.0.0.1:18180

**Files:**
- Create: `lab/packs/node/bmc.py`
- Modify: `lab/packs/image/{Dockerfile,inventory.yml,playbook.yml,start.sh}`, `lab/packs/node/Dockerfile`, `lab/packs/compose.yml`, `lab/packs/packs.sh`, `tests/make/lab-packs.sh`

**Interfaces — produces**, in the shared volume:

| File | Effect |
|---|---|
| `/faults/<host>/bmc` | `dead`: the BMC closes the connection. `slow`: it holds each request until the file goes |
| `/faults/console/<host>.log` | The host's console log. No file: no log |
| `/faults/start-worker` | Lets Operation's worker start |

- **Image.** The packages and collections of "What the trial settled". One named context, `collections=…#$PACKS_COMMIT:collections`, replaces `management`. The roles, in order: `infrastructure.conman`, `infrastructure.bluebanquise_power`, `management.bluebanquise_supervision`, `management.bluebanquise_operation`. `/var/log/conman` becomes a link to `/faults/console`.
- **Inventory.** `bluebanquise_operation_status_interval: 3`; `bmc: { name: <host>-bmc }` for each node; `hw_board_authentication: [{ protocol: REDFISH, user: admin, password: admin-lab }]` in both hardware groups. `check_bmc` joins in Task 6, with its exceptions.
- **`start.sh`.** The API and the worker of Operation run as `conman`. The script removes `start-worker` and makes `/faults/console`, mode 1777, before anything starts. Apache waits for ports 8091 and 8092.
- **`bmc.py`.** One HTTPS server on 443, which tells the BMCs apart by the `Host` header and keeps each one's power state and boot device. It plays what `REDFISH.py` and `check_bmc` ask: `/redfish/v1`, `Systems`, `Systems/1` (GET with an etag, PATCH), its `ComputerSystem.Reset`, `Chassis`, `Chassis/1`. A request without the login gets a 401, any other path a 404 that names it. The certificate is made by the node image's build.
- **Compose.** Service `bmc`: the node's image, network `real`, aliases `c001-bmc`, `c002-bmc`, `g001-bmc`, the faults read-only, `mem_limit: 64m`, healthy when 443 accepts a connection. The packs' health check also wants a 401 from Operation's summary.
- **`packs.sh`.** `use_clone` wants `galaxy.yml` in `collections/management` and in `collections/infrastructure`. `up` starts `bmc` too, creates `start-worker` with `start-probes`, and prints Operation's address, a command that kills c001's BMC and one that writes a line in its console.

- [ ] **Step 1: Write the failing checks** in `tests/make/lab-packs.sh`: the new build context, for the pinned commit and for a clone; a clone without `collections/infrastructure/galaxy.yml` is refused with that path, and docker is not called; `up` starts `packs c001 c002 g001 bmc` and creates both start files; the new lines it prints.
- [ ] **Step 2: Run** `tests/make/lab-packs.sh`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Run** `make lab-packs-up`, then, as `jdoe`: the summary says `3 on`; a power off of c002 ends in `success`, and the summary says `off` within 5 s; c001's BMC dead gives `BMC error: could not discover Redfish system`. Then `make lab-packs-down`, and `make lab-packs`: Supervision's report passes as on `main`.
- [ ] **Step 6: Commit** `feat(lab): run the real Operation pack over simulated BMCs`.

### Task 4: A comparison of several packs

**Files:**
- Create: `lab/packs/cases/situation.ts`, `lab/packs/supervision.ts`, `lab/packs/registry.ts`
- Modify: `lab/packs/{seen,client,audit,ask,report,compare,nodes,world}.ts`, `lab/packs/cases/supervision.ts`, `lab/packs/packs.sh`, their tests; move `recorded/{real,lab}.json` to `recorded/supervision.{real,lab}.json`

**Interfaces — produces:**

```ts
// seen.ts
export type Pack = 'supervision' | 'operation';
export interface Run { pack: Pack; side: Side; seen: Seen[]; failure: string | null }

// client.ts: what every pack shares.
export class Client {
  readonly side: Side;
  readonly seen: Seen[];
  constructor(side: Side, base: string);
  run(caseName: string, host: string, step: Step): Promise<void>;
  write(host: string, step: Step): Promise<void>;
  /** An answer that must have the step's status. Records nothing. */
  get(host: string, step: Step): Promise<unknown>;
  /** Follows a job to its end. */
  end(host: string, job: string): Promise<Job>;
}
// Step, changed or added:
/** `seen`: what this side has given so far, for the id of a job or the offset of a console. */
path: (host: string, seen: readonly Seen[]) => string;
/** The body, when it names the host. */
jsonOf?: (host: string) => unknown;
/** What is recorded of the body, when the answer has the case's status. Another answer is recorded whole. */
keep?: (body: unknown, host: string) => unknown;

// supervision.ts: probe, hosts, events, forgetEvents, rememberEvents and read, moved as they are.
export class SupervisionClient extends Client {}

// world.ts: takes no client. Supervision's situations call rememberEvents after it.
export function reset(): Promise<void>;

// cases/situation.ts
type OnEach<C> = Record<Side, (c: C) => Promise<void>>;
export interface Case<C extends Client> {
  name: string;
  step: Step;
  /** Run before the request, outside the case's marks. */
  before?: OnEach<C>;
  /** The answer lists hosts, and must have the case's own. */
  listed?: true;
}
/** Today's fields, `prepare`, `first` and `cases` typed by C, and: */
export interface Situation<C extends Client> {
  /** Always run last, even when `prepare`, a `before` or a case has thrown. The first failure is the one reported. */
  after?: OnEach<C>;
}
/** The loop of today's ask.ts. A failure stops this pack on this side, and no other. */
export function askPack<C extends Client>(pack: Pack, client: C, situations: Situation<C>[],
  read?: (c: C, situation: Situation<C>, host: string) => Promise<void>): Promise<Run>;
export interface PackCases {
  pack: Pack;
  ask(side: Side): Promise<Run>;
  expected: Map<string, Expected>;
  exceptions: Exception[];
}

// registry.ts
export const PACKS: readonly PackCases[];

// audit.ts: only the lines whose `pack` is this one.
export function auditByCase(log: string, pack: Pack): Map<string, Record<string, string>[]>;

// nodes.ts
export type Fault = 'dmesg' | 'gpus' | 'stopped' | 'no-ssh' | 'bmc';
```

- `ask.ts` runs the two sides together, and on each the packs in order. It writes `<pack>.real.json` and `<pack>.lab.json`. `report.ts` prints one report per pack and fails if one fails.
- The mark goes to `/api/mark` for every pack.
- `compare.ts`: `results` follows the rule of `hosts`, the entry of the case's host only. `detail`, `ok`, `parameter`, `power` and the console's `reset` are compared by value: today `true` and `false` pass as the same.

- [ ] **Step 1: Write the failing tests:** `auditByCase` on a log that mixes two packs' lines; `compare` on two jobs whose `results` hold `c002` and `c330`, equal but for the host, then with another `detail`; two consoles that differ by `reset` alone; `jsonOf` and `path` get what they are typed for; `keep` is not called on an answer with another status; `after` runs when `prepare` has thrown and when a case has, and its own failure does not hide theirs; `askPack` with a pack whose `prepare` throws leaves the next one its run, and the report prints both and fails.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run lab/packs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Supervision's cases and exceptions do not change here. The recorded logs hold the old path of the marks, which nothing reads: Task 6 records them again.
- [ ] **Step 4: Run it again,** then `make lab-packs`. Expected: PASS, and Supervision's report counts as many differences and exceptions as on `main`.
- [ ] **Step 5: Commit** `refactor(lab): compare more than one pack`.

### Task 5: Operation's cases

**Files:**
- Create: `lab/packs/cases/operation.ts`, `lab/packs/cases/operation.test.ts`
- Modify: `lab/packs/{registry,exceptions,nodes}.ts`, `lab/site/http/{nodeset,operation}.ts` and their tests, `lab/reference/README.md`

Operation uses `Client` as it is, with no `read`. **"The reads"** below are four cases that a function gives: `summary` (as `akim`, `listed`, the case's host only), `console`, `host` and `host-summary`. **`jobs`** is `api/jobs?host=<host>`, its newest job kept.

**A console's text is replaced before it is recorded,** since each side has its own: an empty text stays empty, one whose first line that is not empty starts with `<ConMan> Console [<host>] log opened at` becomes `from the start`, any other `what is new`. The runner writes that note at the head of each log. `offset`, `inode` and `reset` stay as they are: the next requests read them.

| Situation | Real | Lab | Cases, in order |
|---|---|---|---|
| `never` | c001, worker not started, no log | c001, after a reset | The reads, `console` a 404 |
| `healthy` | c001, logs written, worker started, state `on` | c001 | The reads |
| `protocol` | c001 | c001 | No login, wrong password, `akim` on each operator route (403), a form (415), unknown path, host and job, a wrong method on each route, `HEAD`, `OPTIONS`, the pages; a body that is no object; an unknown `action` and `device`; `hosts` missing, blank, a number, too long, with a bad character, unknown, backwards, too many, with an open bracket, with an empty element |
| `order` | c001 | c001 | Power on of `g001,c001`, of `c002,c001` and of `c001,c001`, each followed |
| `power` | c002, on | c002, on | On, already on; boot `disk`; boot `bios`; reset, then that job's log, and that job as `akim`; power on of `c[001-002]` |
| `off` | c002, on | c002, on | Off; the reads, once the summary says `off`; `jobs`; off again; boot `pxe`; on |
| `busy` | c001, in a job on `c001,g001` that g001's `slow` BMC holds, once it says `Running bluebanquise-power` | c001, in a job on `c[001,033-160]`, 9 batches of 1.3 s | `jobs`; a reset of c001 and a boot of `c[001-002]` (409). After: `slow` removed, the job ended |
| `console` | g001 | g001 | First, nothing new, grown, another inode, an offset past the end, a negative one, `inode` alone, `offset` alone, and an offset that is empty, a decimal or a word |
| `bmc` | c002, its BMC `dead` | c330 | The reads; power on, boot `pxe`, power on of `<host>,g001`, each followed; `jobs` |

- Every write case checks its `AUDIT` line, or that there is none, as Supervision's do.
- `prepare` clears the faults of the three nodes, and waits for the summary to say the state the situation needs: the real one follows a job by up to 3 s.
- `grown`: the runner adds a line to the file on the real side, and in the lab calls `power()` of `world.ts` on g001, off then on, which waits for the end of the boot.
- **`lab/site/`:** `readHosts` gives the hosts in ClusterShell's order, by prefix then by number. Slurm's writes use it too, and its real pack reads a nodeset with ClusterShell as well. `inode` without `offset` is a first call.
- **Exceptions** in a new `OPERATION` list, from the table of differences. Those that Supervision has too share their reason.

- [ ] **Step 1: Write the failing tests:** `readHosts` on `g001,c010,c002`; a drain of `c002,c001` in `slurm.test.ts`; the route with `inode` alone; the console's text: a first answer is `from the start`, and what follows an open prompt, which starts with a line feed, is `what is new`; in `operation.test.ts`, as in `supervision.test.ts`, the names are unique and each situation has its expectations.
- [ ] **Step 2: Run** `./devctl run pnpm vitest run lab/packs lab/site/http`. Expected: FAIL.
- [ ] **Step 3: Implement,** then run `make lab-packs` and settle each difference as the spec's section 6 says. One that is in no row of the table above goes in the pull request's text.
- [ ] **Step 4: Run** `make lab-packs` three times. Expected: PASS, with the same counts.
- [ ] **Step 5: Commit** `feat(lab): compare the real Operation pack with the lab`.

### Task 6: `check_bmc`, the recorded run, the docs

**Files:** `lab/packs/image/inventory.yml`, `lab/packs/cases/supervision.ts`, `lab/packs/exceptions.ts`, `lab/packs/recorded/*`, `lab/packs/recorded.test.ts`, `lab/packs/compose.yml`, `README.md`, `CLAUDE.md`

- **The inventory** gives `check_bmc` to both hardware groups.
- **A Supervision situation, `bmc`:** the real c002 with a `dead` BMC, and the lab's c330, acknowledged then probed, whose Action event is waited for. `names: { check_bmc: /Could not read Systems|no answer from/ }`, `events: ['Error']`.
- **Exceptions:** "The real nodes have no BMC" goes, with its three patterns. `check_bmc` joins the probes of `never/exporter`, and `bmc` joins the lists for the Action event, `stderr` and `exit_code`.

- [ ] **Step 1: Change the inventory alone,** and run `make lab-packs`. Expected: FAIL, two patterns of "The real nodes have no BMC" listed as matching nothing. The third, `fn_compute`, still covers `never/exporter`.
- [ ] **Step 2: Implement the rest.** Run it again. Expected: PASS.
- [ ] **Step 3: Record the run,** `recorded/<pack>.{real,lab}.json` and the `AUDIT` lines of both logs. `recorded.test.ts` runs its first two tests for each pack, and gets a third for Operation: with `never/summary` of the real side saying `on`, the report fails.
- [ ] **Step 4: Measure** the memory over two runs, and the packs under 200 logins to Operation, 8 at a time, as `compose.yml` tells. Set the limits by its rule, and change its comment.
- [ ] **Step 5: Docs.** README, "The real packs": Operation is compared, the time a run takes, the two case files, the names of the recorded files, `bmc` and the console in the table of faults, the memory. CLAUDE.md: `lab/packs/`. In both, Slurm and the federator are what is left.
- [ ] **Step 6: Run** `make check`, `make test-e2e`, `make test-e2e-image`, `make lab-test`, `make lab-packs`. Expected: PASS.
- [ ] **Step 7: Commit** `feat(lab): probe the BMCs of the real nodes`.

## Not compared, or not known

- **A log's rotation, and the 64 and 256 KiB limits:** the simulator keeps 400 lines and never rotates. The trial saw the first two on the real side, and #262 tests them on fixtures.
- **`Waiting for the worker`,** the message of a job for its first second at most: the lab never gives it.
- **IPMI, and a real BMC.** With IPMI the tool's texts may differ.
- **A real `conmand` on a real serial line.** The format above comes from a file that stood in for one.
- **`make lab-packs` takes about 2 minutes** by addition: the two packs were never run in one go.
