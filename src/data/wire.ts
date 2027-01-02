// The formats of the real APIs, field names as they are on the wire. The simulator serializes its
// world into them, and normalize.ts reads them: phase 2 swaps the transport, not these shapes.

// ─── BlueBanquise packs ──────────────────────────────────────────────────────────
// bluebanquise/user_interface, collections/management/roles: bluebanquise_federator/README.md
// (summary contract), bluebanquise_supervision/files/bluebanquise-supervision-api and lib/common.py,
// bluebanquise_operation/files/bluebanquise-operation-api and lib/common.py.

/** State of a host or of the cluster in one pack (summary contract v1). */
export type PackState = 'ok' | 'error' | 'maintenance' | 'unknown';

/**
 * `GET /webui/<pack>/api/summary`, contract 1. Times are seconds since 1970: `as_of` is the time
 * of the data (the oldest host for the cluster), `refresh` the seconds between two refreshes.
 */
export interface SummaryV1 {
  contract: 1;
  pack: string;
  version: string;
  as_of: number;
  refresh: number;
  cluster: { state: PackState; text: string };
  hosts: Record<string, { state: PackState; text: string; url: string; as_of: number }>;
}

/** One probe of `probes.yml`, as written by bluebanquise-supervision-probe. */
export interface SupervisionProbeResult {
  args: string | number | null;
  /**
   * null when the probe could not run or timed out. 3 with no `error`: it ran and could not check, as
   * BBUI proposes to the pack. Today's calls any code but 0 an error.
   */
  exit_code: number | null;
  error: boolean;
  duration: number;
  stdout: string;
  stderr: string;
  /**
   * On a probe that could not check alone, as BBUI proposes to the pack: the last result that was
   * one, passed or failed, with the end of its pass. null when no pass had one.
   */
  last_checked?: { time: string; error: boolean } | null;
}

/** `GET /webui/supervision/api/hosts/<host>`. Times are ISO 8601 with the UTC offset. */
export interface SupervisionHostDetail {
  summary: {
    host: string;
    group: string;
    state: PackState;
    latched: boolean;
    maintenance: boolean;
    last_probe: string | null;
    failed: string[];
    /** The probes that ran and could not check. Today's packs have no such field. */
    not_checked?: string[];
  };
  maintenance: {
    active: boolean;
    since: string | null;
    by: string | null;
    reason: string | null;
  };
  /** The last probe pass, null when the host was never probed. */
  probes: {
    host: string;
    started: string;
    finished: string;
    /** Job id of an on-demand probe, null for the probe loop. */
    request_id: string | null;
    /** SSH gate: null when no probe of the host needs SSH. */
    ssh: boolean | null;
    /** Why the gate failed, null when it did not. The packs of `bluebanquise/bluebanquise` have no such field yet. */
    ssh_error?: string | null;
    failed: string[];
    probes: Record<string, SupervisionProbeResult>;
    drift?: { error: boolean; duration: number; findings: string[]; stderr: string };
  } | null;
}

/** A merged setting of a host: its value, the group that gives it, and the values that lost. */
export interface SupervisionSetting<T> {
  value: T;
  /** null for the role's default. */
  group: string | null;
  /** The values that lost, in merge order. */
  overrides: { group: string; value: T }[];
}

/** The arguments of a probe, null for none. */
type ProbeArgs = string | number | null;

/** `GET /webui/supervision/api/hosts/<host>/config`, a route proposed to the pack. */
export interface SupervisionHostConfig {
  host: string;
  /** The host's groups that set checks, in merge order, with the supervised hosts of each. */
  groups: { name: string; hosts: number }[];
  probes: Record<string, SupervisionSetting<ProbeArgs>>;
  drift_check: SupervisionSetting<boolean>;
  actions: Record<string, SupervisionSetting<string>>;
  ssh_username: SupervisionSetting<string>;
}

/**
 * `GET /webui/supervision/api/groups`, a route proposed to the pack: the block of each group before
 * any merge, in the order written. null is "not set by this group"; for a probe, "no argument".
 */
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

/**
 * The job of `POST /webui/supervision/api/hosts/<host>/test`, a route proposed to the pack: one probe,
 * once. `result` comes with the end.
 */
export interface SupervisionTestJob {
  job: string;
  action: 'test';
  host: string;
  by: string;
  state: 'running' | 'success';
  message: string;
  /** Seconds since 1970. */
  started: number;
  ended: number | null;
  result?: SupervisionProbeResult;
}

/** `GET /webui/supervision/api/probes`, a route proposed to the pack: the scripts installed. */
export interface SupervisionProbes {
  /** Whether the pack can run one probe alone. */
  test: boolean;
  probes: {
    name: string;
    runs_on: 'host' | 'management';
    /** The script's first "# Usage:" line, which starts with its name; null for none. */
    usage: string | null;
  }[];
}

/**
 * A node as `GET /webui/slurm/api/hosts` gives it (bluebanquise-slurm-api node_answer). `reason`
 * is Slurm's, empty when it has none; `reason_time` is the sinfo `%H` time, local time of the
 * Slurm server as `YYYY-MM-DDTHH:MM:SS`, empty when Slurm gives none (`Unknown`).
 */
export interface SlurmNodeAnswer {
  host: string;
  group: string;
  /** The state as sinfo writes it, flags included: `mixed`, `drained`, `down*`. */
  slurm_state: string;
  reason: string;
  reason_time: string;
  partitions: string[];
  state: PackState;
  text: string;
  /** True once a drained node has no job left. */
  drained: boolean;
  as_of: number;
}

/** `GET /webui/slurm/api/hosts`: the nodes, sorted by name, with the counts and the CPUs. */
export interface SlurmHosts {
  hosts: SlurmNodeAnswer[];
  counts: Record<PackState, number>;
  /** Empty, as `jobs`, until the pack has read Slurm once. */
  cpus: Partial<Record<'allocated' | 'idle' | 'other' | 'total', number>>;
  jobs: Partial<Record<'running' | 'pending', number>>;
  /** null until the pack has read Slurm once: `hosts` is then empty, and says nothing. */
  as_of: number | null;
  error: string | null;
  refresh: number;
}

/** `GET /webui/supervision/api/hosts`: the summary of every host, and the count per state. */
export interface SupervisionHosts {
  hosts: SupervisionHostDetail['summary'][];
  counts: Record<PackState, number>;
}

/** `GET /webui/supervision/api/hosts/<host>/events`, oldest first. */
export interface SupervisionEvents {
  events: {
    number: number;
    /** Error, Action, Acknowledge, MaintenanceStart, MaintenanceEnd or Note today. */
    kind: string;
    time: string;
    /** Missing for the events of the probe daemon (Error, Action). */
    by?: string;
    message: string;
  }[];
}

/**
 * A job of a pack API: `GET /webui/supervision/api/jobs/<job>` (an on-demand probe of one host,
 * `host`; bluebanquise_supervision/README.md "Probe jobs") or `GET /webui/operation/api/jobs/<job>`
 * (an action on a node set, `hosts`, with a result per host, `results` being `{}` until the job
 * ends; bluebanquise_operation/files/lib/common.py request_job). Times are seconds since 1970,
 * `ended` is null while the job runs.
 * The Slurm pack writes the reason of a drain in `reason`. The other packs' jobs have none: the
 * simulator gives the reason of their actions there, where Automation would hold it.
 */
export interface PackJob {
  job: string;
  action: string;
  /** Operation: `on`, `off`, `reset` of the `power` action, `pxe`, `disk`, `bios` of `boot`. */
  parameter?: string;
  host?: string;
  /** A node set, e.g. `c[001-004]`. */
  hosts?: string;
  by: string;
  state: 'running' | 'success' | 'failed';
  message: string;
  started: number;
  ended: number | null;
  /** `null` for a resume of the Slurm pack. */
  reason?: string | null;
  results?: Record<string, { ok: boolean; detail: string }>;
}

/** The jobs of every pack, newest first. */
export type PackJobs = Record<'supervision' | 'operation' | 'slurm', PackJob[]>;

/**
 * `GET /webui/operation/api/hosts/<host>/console`: the next part of the conman log. `offset` and
 * `inode` go back in the next call; `reset` is true when `text` starts the log again.
 */
export interface OperationConsole {
  offset: number;
  inode: number;
  reset: boolean;
  text: string;
}

/**
 * `GET /webui/cluster/api/hosts` of the federator, for a viewer too. `groups` is a field proposed
 * upstream (proposal 7 of lab/reference/README.md): absent on today's sites.
 */
export interface FederatorHosts {
  hosts: { host: string; group: string; groups?: string[] }[];
}

/** `ip4` is empty, null or missing for an interface with no address. */
export interface FederatorInterface {
  interface: string;
  ip4?: string | null;
  network: string;
}

/** `GET /webui/cluster/api/hosts/<host>` of the federator, the interfaces in the inventory's order. */
export interface FederatorHost {
  host: string;
  group: string;
  groups: string[];
  network_interfaces: FederatorInterface[];
}

// ─── Alertmanager API v2 ─────────────────────────────────────────────────────────
// prometheus/alertmanager v0.35.1, api/v2/openapi.yaml: gettableAlert, gettableSilence.

/** One item of `GET /api/v2/alerts`. Times are ISO 8601. */
export interface AmAlertV2 {
  fingerprint: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  receivers: { name: string }[];
  startsAt: string;
  endsAt: string;
  updatedAt: string;
  generatorURL?: string;
  status: {
    state: 'active' | 'suppressed' | 'unprocessed';
    silencedBy: string[];
    inhibitedBy: string[];
    mutedBy: string[];
  };
}

/** One item of `GET /api/v2/silences`. Times are ISO 8601. */
export interface AmSilenceV2 {
  id: string;
  status: { state: 'expired' | 'active' | 'pending' };
  updatedAt: string;
  matchers: { name: string; value: string; isRegex: boolean; isEqual?: boolean }[];
  startsAt: string;
  endsAt: string;
  /** These three are left out for a viewer (`unsignedSilence`). */
  createdBy?: string;
  comment?: string;
  annotations?: Record<string, string>;
}

// ─── Prometheus ──────────────────────────────────────────────────────────────────
// Prometheus HTTP API, GET /api/v1/alerts. Alertmanager never holds a pending alert: Prometheus
// keeps it until the `for` of its rule has elapsed, so pending alerts are read here.

export interface PromAlertsResponse {
  status: 'success';
  data: {
    alerts: {
      labels: Record<string, string>;
      annotations: Record<string, string>;
      state: 'pending' | 'firing' | 'inactive';
      /** ISO 8601: when the alert became active (pending). */
      activeAt: string;
      /** The value of the rule expression, as a string. */
      value: string;
      /** ISO 8601: when the condition ended, only for an alert `keep_firing_for` holds. */
      keepFiringSince?: string;
    }[];
  };
}

// GET /api/v1/rules?type=alert&exclude_alerts=true: the alert rules, without their alerts.

export interface PromRulesResponse {
  status: 'success';
  data: { groups: { name: string; file: string; rules: PromAlertingRule[] }[] };
}

export interface PromAlertingRule {
  type: 'alerting';
  name: string;
  query: string;
  /** The `for` of the rule, in seconds. */
  duration: number;
  /** Its `keep_firing_for`, in seconds. */
  keepFiringFor?: number;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  health: 'ok' | 'err' | 'unknown';
  lastError?: string;
}

// ─── Loki ────────────────────────────────────────────────────────────────────────
// Grafana Loki HTTP API, GET /loki/api/v1/query_range, log query (streams). `stats` is left out.

export interface LokiQueryResponse {
  status: 'success';
  data: {
    resultType: 'streams';
    /** `values` are [nanoseconds since 1970 as a string, log line]. */
    result: { stream: Record<string, string>; values: [string, string][] }[];
  };
}

/**
 * The same, metric query: a `matrix`, as Prometheus gives it. A count has whole numbers alone, and
 * no result for what it has found none of.
 */
export type LokiCountResponse = PromQueryRangeResponse;

/** `GET /loki/api/v1/label/<name>/values`. No `data` for a label that nothing has. */
export interface LokiLabelValues {
  status: 'success';
  data?: string[];
}

// ─── slurmrestd ──────────────────────────────────────────────────────────────────
// Slurm REST API, data_parser v0.0.46: GET /slurm/v0.0.46/jobs (v0.0.46_openapi_job_info_resp),
// only the fields the UI reads. The schema marks every field optional; slurmctld fills these
// ones for every job. BBUI's server refuses an answer with a job that has no `job_id` or no
// `job_state`, and fills any other that is missing. It sends no other field, and no job that is
// over (server/relay/slurmrestd.ts).

/** v0.0.46_uint32_no_val_struct and v0.0.46_uint64_no_val_struct. */
interface SlurmNoVal {
  set?: boolean;
  infinite?: boolean;
  number?: number;
}

export interface SlurmrestdJobs {
  jobs: {
    job_id: number;
    name: string;
    user_name: string;
    account: string;
    partition: string;
    /** Node set of the allocation, empty for a pending job. */
    nodes: string;
    cpus: SlurmNoVal;
    /** The base state then its flags, e.g. ["PENDING", "REQUEUED"]. */
    job_state: string[];
    /** Seconds since 1970. */
    start_time: SlurmNoVal;
    /** Seconds since 1970. */
    submit_time: SlurmNoVal;
    state_reason: string;
  }[];
}

// Prometheus HTTP API, GET /api/v1/query_range: the time series of the Overview and host pages.

/** A range query answers a `matrix`: one result per series, its samples oldest first. */
export interface PromQueryRangeResponse {
  status: 'success';
  data: {
    resultType: 'matrix';
    result: {
      /** The labels of the series; `__name__` is there for a plain metric or a recording rule. */
      metric: Record<string, string>;
      /** [unix time in seconds, sample value as a string]: `"NaN"` and `"+Inf"` are values. */
      values: [number, string][];
    }[];
  };
}

/** An instant query answers a `vector`: one result per series, its sample at the time asked. */
export interface PromQueryResponse {
  status: 'success';
  data: {
    resultType: 'vector';
    result: {
      metric: Record<string, string>;
      /** [unix time in seconds, sample value as a string]. */
      value: [number, string];
    }[];
  };
}

/**
 * What `query` answers to any expression: a scalar and a string are one sample, `[time, value]`. A
 * series of native histograms has `histogram` in place of `value`.
 */
export type PromAnyResponse =
  | {
      status: 'success';
      data: {
        resultType: 'vector';
        result: {
          metric: Record<string, string>;
          value?: [number, string];
          histogram?: [number, object];
        }[];
      };
    }
  | PromQueryRangeResponse
  | {
      status: 'success';
      data: { resultType: 'scalar' | 'string'; result: [number, string] };
    };

/**
 * The instant queries of a host's GPUs table. The numbers now, before the increases: these also
 * have the card that a GPU replaced in the range, and `fromGpuNow` takes the first card it finds.
 */
export const GPU_NOW_QUERIES = [
  'temperature',
  'memoryTemperature',
  'utilization',
  'memoryUsed',
  'memoryCapacity',
  'power',
  'smClock',
  'xid',
  'pcieReplays',
  'energy',
] as const;
export type GpuNowQuery = (typeof GPU_NOW_QUERIES)[number];

/**
 * What the GPUs table reads, each answer with the labels `gpu`, `modelName` and `pci_bus_id`, for
 * the host selected as the other host queries are:
 *
 * - temperature: `DCGM_FI_DEV_GPU_TEMP_CELSIUS`
 * - memoryTemperature: `DCGM_FI_DEV_MEMORY_TEMP_CELSIUS`
 * - utilization: `DCGM_FI_DEV_GPU_UTIL_RATIO * 100`
 * - memoryUsed: `DCGM_FI_DEV_FB_USED_BYTES`
 * - memoryCapacity: `DCGM_FI_DEV_FB_CAPACITY_BYTES`
 * - power: `DCGM_FI_DEV_BOARD_POWER_WATTS`
 * - smClock: `DCGM_FI_DEV_SM_CLOCK_HERTZ / 1e6`
 * - xid: `DCGM_FI_DEV_XID_ERROR`
 * - pcieReplays: the increase of `DCGM_FI_DEV_PCIE_REPLAY_TOTAL` over the range
 * - energy: the increase of `DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL` over the range, `/ 3.6e6`
 */
export type GpuNowWire = Record<GpuNowQuery, PromQueryResponse>;

// ─── BBUI store, API v1 ──────────────────────────────────────────────────────────

/** Who removed a text, when, and why. Null while the text is there. */
export interface BbuiRedacted {
  by: string;
  at: string;
  /** Null for a viewer. */
  reason: string | null;
}

/** A note on hosts, kept by BBUI. Times are ISO 8601 in UTC. */
export interface BbuiNote {
  id: string;
  /** The node set it was written on: a note on several nodes is one note. */
  hosts: string;
  /** Null for a viewer, and once removed. */
  text: string | null;
  redacted: BbuiRedacted | null;
  author: string;
  created_at: string;
}

/** Who is on a host, since when. Times are ISO 8601 in UTC. */
interface BbuiClaim {
  user: string;
  since: string;
}

/**
 * A node logbook entry: a repair, with the part, serial and ticket when there are any. For a viewer
 * the four are null. Once the text is removed, it alone is.
 */
export interface BbuiLogbookEntry {
  id: string;
  text: string | null;
  redacted: BbuiRedacted | null;
  part: string | null;
  serial: string | null;
  ticket: string | null;
  author: string;
  created_at: string;
}

/** The body of `POST /api/v1/hosts/<host>/logbook`: a blank optional field is stored as null. */
export interface BbuiLogbookPost {
  text: string;
  part: string | null;
  serial: string | null;
  ticket: string | null;
}

/**
 * `GET /api/v1/hosts/<host>`: what BBUI keeps about a host. Lists newest first. In phase 2 the
 * backend takes the author from the login, never from the body.
 *
 * The writes (an error answers `{ "error": "<message>" }`: 400 for a text or a window the checks
 * refuse, 404 for an unknown host, entry or plan, 409 for an overlap or a plan in the wrong state,
 * 413 for a body over 1 MiB, 503 when the database, the host list, the login check or, for a Drain
 * only plan, Slurm's pack cannot answer; 403 for a viewer, on every write but the last visit, and on
 * the journal, the thread and the records, which are free text; when the database did not confirm a
 * write, which may then be saved, the 503 has `"unconfirmed": true` beside `error`, and no other
 * answer has that field):
 *
 * | Call                                | Body                                                              | Answer                                                                                                 |
 * | ----------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
 * | `PUT /api/v1/claims`                | `{ hosts, take_over }`                                            | 200, the new claim (`c-`): the free nodes, with `take_over` the others' too; `null` when nothing was left to take |
 * | `POST /api/v1/claims/release`       | `{ hosts }`                                                       | 204: the user's nodes among them leave their claims; 409 when the user holds none                      |
 * | `POST /api/v1/hosts/<host>/logbook` | `BbuiLogbookPost`                                                 | 201, `BbuiLogbookEntry`                                                                                |
 * | `POST /api/v1/notes`                | `{ hosts, text }`                                                 | 201, `BbuiNote`: one note on a node set                                                                |
 * | `POST /api/v1/entries/<id>/redact`  | `{ reason }`                                                      | 200, `BbuiNote` or `BbuiLogbookEntry`: its text is removed; 403 but for an admin, 404 for an unknown entry, 409 when it is removed already |
 * | `POST /api/v1/journal`              | `{ hosts, action, text, out_since, batches }`                     | 201, `BbuiJournalEntry`: the record of an action; `out_since` for End maintenance and Resume only, `batches` for a power change sent in batches |
 * | `PUT /api/v1/me/last-visit`         | none                                                              | 200, `{ last_visit }`: now                                                                             |
 * | `PUT /api/v1/first-seen`            | `{ at, keys, ended, held_only }`                                  | 204: a key held keeps its time, a new one takes `at`, or now when `at` is later; a key not sent for a day goes, and one of `ended`, `{ key, at }`, at once; with `held_only`, none is added. 5000 keys at most, each of 1000 characters and 2000 bytes in UTF-8: a larger set goes in several reports, and a key left out of one keeps its time |
 * | `POST /api/v1/plans`                | `{ kind, hosts, reason, drain_at, starts_at, ends_at, assignee }` | 201, `BbuiPlan`; 503 on a site with no service account                                                |
 * | `POST /api/v1/plans/<id>/cancel`    | `{ reason }`                                                      | 200, `BbuiPlan`; 409 unless scheduled or waiting                                                       |
 * | `POST /api/v1/plans/<id>/end`       | `{ reason }`                                                      | 200, `BbuiPlan`; 409 unless running and not already ending                                             |
 * | `POST /api/v1/plans/<id>/start`     | none                                                              | 200, `BbuiPlan`; 409 unless waiting; 503 on a site with no service account                             |
 * | `POST /api/v1/silence-links`        | `{ silence_id, hosts }`                                           | Not served yet: 201; expired once none of these nodes is in maintenance; 404 for an unknown silence    |
 *
 * Notes, logbook entries, claims and plans write their own journal entries in the store; the client
 * writes only the actions'. A claim emptied by a take-over or a release ends with that entry; the
 * store's worker ends a claim once all its nodes are clear, with `ended` by `bbui`. A firing alert
 * on a node holds its claim, silenced or not: only a pending or resolved one does not. The worker
 * also expires a linked silence once none of its nodes is in maintenance, with `Expire silence` by
 * `bbui`. The board shows no link, so a link moves no revision.
 */
export interface BbuiHostRecord {
  host: string;
  /** The notes whose node set holds the host. */
  notes: BbuiNote[];
  claim: BbuiClaim | null;
  logbook: BbuiLogbookEntry[];
}

/**
 * `GET /api/v1/board?today=<ISO>`: what Now, the news and the Overview tiles need, for the user of
 * the request. `today` is midnight in the user's zone. The answer carries `ETag:
 * "<revision>-<today>-<user>-<role>-<minute>"`, `<minute>` being the time in whole minutes: a client
 * asks again with `If-None-Match` and keeps what it has on a 304. The revision alone is not enough:
 * the windows of `back` and `since_last_visit` slide with the clock with no write, and the user and
 * the role change what the board holds. For a viewer every `text` and `title` is null and
 * `first_seen` is empty, as its keys carry Slurm reasons: who, when, node and kind stay.
 */
export interface BbuiBoard {
  /** Goes up with every write, the store's own included: a claim ended, a visit. */
  revision: number;
  /** One per "Assign to me": the nodes taken together. */
  claims: { id: string; hosts: string; user: string; since: string }[];
  /**
   * The scheduled, waiting and running plans, those whose nodes are still to come back, and those
   * that ended, were held or were cancelled in the last 7 days.
   */
  plans: BbuiPlan[];
  /** The user of the request. */
  me: { user: string; last_visit: string | null };
  /**
   * The newest entry on each node in the last 7 days, newest first, but for the removal of a text,
   * which says nothing new of its nodes. `hosts` has the nodes it is the
   * newest on, so a node is in one entry only.
   */
  last_updates: BbuiBoardEntry[];
  /**
   * The End maintenance and Resume entries, whatever their kind, since the earlier of `today` and
   * the last visit (with none, the last 24 hours), 7 days at most. `title` is the newest logbook
   * entry on those nodes written while they were out, else the newest note, else the entry's text.
   * One whose text was removed is not taken.
   */
  back: (BbuiBoardEntry & { title: string | null })[];
  /**
   * Written by someone else strictly after the last visit (a visit at T has read what was written at
   * T), or in the last 24 hours with none: the notes, and the maintenances started (Start
   * maintenance and Take out of production, whatever the kind).
   */
  since_last_visit: { notes: number; maintenances: number };
  /** By `<host>|<cause>`: when BBUI first saw a signal that has no time of its own. */
  first_seen: Record<string, string>;
}

/** `GET /api/v1/status`, as far as the pages read it. Times are ISO 8601 in UTC. */
export interface BbuiStatus {
  /** Null on a site with no service account: it runs no plan. */
  worker: {
    /** Whether a server of BBUI does its work now, this one or another; null when it cannot say. */
    running: boolean | null;
    /** Why this server cannot use its account on the packs, one sentence; null while it can. */
    fault: string | null;
    /** Null with no `fault`. */
    fault_since: string | null;
  } | null;
}

/** A planned maintenance, as the board gives it. Times are ISO 8601 in UTC. */
export interface BbuiPlan {
  /** `p-`. */
  id: string;
  kind: 'maintenance' | 'drain' | 'update';
  /** A node set. */
  hosts: string;
  /** Null for a viewer. */
  reason: string | null;
  drain_at: string;
  starts_at: string;
  ends_at: string;
  assignee: string;
  author: string;
  created_at: string;
  /** `waiting`: its drain or its start was missed. It holds its nodes until it is started or cancelled. */
  state: 'scheduled' | 'waiting' | 'running' | 'ended' | 'held' | 'cancelled';
  /** The nodes not brought back, or that a step failed on, as a node set; null otherwise. */
  held: string | null;
  /** The nodes that its drain took, as a node set, empty for none; null until its drain has run. */
  drained: string | null;
  /** The nodes that it put in maintenance, as a node set; null for none. */
  maintained: string | null;
  /** The nodes that one of its steps failed on, as a node set; null for none. */
  failed: string | null;
}

/** A journal entry as the board gives it. */
export interface BbuiBoardEntry {
  id: string;
  /**
   * `note`, `logbook`, `action`, `claim` or `plan` today, and never `removal`. A client keeps a
   * kind it does not know.
   */
  kind: string;
  /** A node set. */
  hosts: string;
  /**
   * As in the journal. Null too for a viewer when an `action` entry has a name that is not one of
   * BBUI's own: it is free text.
   */
  action: string | null;
  author: string;
  created_at: string;
  /** End maintenance and Resume: when the nodes left production; null when unknown or another action. */
  out_since: string | null;
  /** The text or the reason; null for a viewer, and for a text that was removed. */
  text: string | null;
}

/**
 * What was done through BBUI: a note, a logbook entry, the record of an action, a claim event, the
 * removal of a text. The
 * store keeps one list of them, so the host record's notes and logbook are these same entries.
 */
export interface BbuiJournalEntry {
  /** `n-` a note, `l-` a logbook entry, `j-` the others. Opaque to the client. */
  id: string;
  /**
   * `note`, `logbook`, `action`, `claim`, `plan` or `removal` today. v1 only grows, so a client
   * keeps a kind it does not know.
   */
  kind: string;
  /** A node set; empty for an action on no host (a silence with no host matcher). */
  hosts: string;
  /**
   * The action's name ("Drain", "Start maintenance"); `take`, `take over`, `release` or `ended` for
   * a claim; `Removed the text of a note by mlefevre` for a removal. Null for a note or a logbook
   * entry.
   */
  action: string | null;
  /**
   * The note, the logbook text, or the reason; empty for an action that asked none, null for a text
   * that was removed.
   */
  text: string | null;
  redacted: BbuiRedacted | null;
  part: string | null;
  serial: string | null;
  ticket: string | null;
  /** The plan an entry belongs to: a plan's entries only. */
  plan: string | null;
  /** A power change sent in batches: how many. Absent when it was not. */
  batches?: number;
  author: string;
  created_at: string;
}

/**
 * `POST /api/v1/journal/search` with `{ q, chip, hosts, by, plan, since, offset, limit }`, which
 * writes nothing: the node set may be longer than an address holds. Newest first. `q` looks in
 * the action, text, part, serial, ticket and author, in any case, and in the reason of a removed
 * text, and a node name finds the entries whose set holds it. `chip` is `notes`, `maintenances`,
 * `logbook` or `actions`. `hosts` is a node set: an entry matches when its set holds one of them. A
 * group is sent as its hosts: the store holds no groups. `plan` is a plan id: only the entries of
 * that plan. The window is `since <= created_at`, ISO 8601 in UTC. A field left out, null or an
 * empty text filters nothing; `offset` and `limit` are numbers, 0 and 50 when left out or null, and
 * `limit` is 200 at most.
 *
 * `GET /api/v1/journal?q=&chip=&hosts=&by=&plan=&since=&offset=&limit=` answers the same, for
 * scripts, with at most 2048 characters of node set.
 */
export interface BbuiJournalPage {
  entries: BbuiJournalEntry[];
  /** The entries found, all pages. */
  total: number;
  /** The authors of the entries in the window, sorted: the Person filter's options. */
  authors: string[];
}

/**
 * `POST /api/v1/thread/search` with `{ hosts, since }`, which writes nothing: the entries on those
 * nodes since then (an entry matches when its set holds one of them), the 200 newest, oldest first.
 * `more` is true when older ones were left out. Both fields are needed, and an empty `hosts` is no
 * node: an empty thread. 403 for a viewer, as for the journal.
 */
export interface BbuiThread {
  entries: BbuiJournalEntry[];
  more: boolean;
}

/**
 * `POST /api/v1/records/search` with `{ hosts }`, which writes nothing: the newest note or logbook
 * entry of each of those nodes, newest first. A record's `hosts` holds the nodes asked for that it
 * is the newest of, so a node is in one record at most, and in none when it has no record. A note
 * wins over a logbook entry of the same millisecond. `hosts` is needed and may be empty. The
 * inventory is not asked: a node it does not have is no error, and is in no record unless one was
 * written while it had it. 403 for a viewer, as for the journal.
 */
export interface BbuiRecords {
  records: {
    id: string;
    kind: 'note' | 'logbook';
    /** A node set. */
    hosts: string;
    /** Null for a text that was removed. */
    text: string | null;
    redacted: BbuiRedacted | null;
    author: string;
    created_at: string;
  }[];
}

// ─── One read of every source ────────────────────────────────────────────────────

/**
 * What one refresh reads when every source answers, as the simulator does: `partsOf`
 * (normalize/parts.ts) makes it the input of `fromWire`, one part per read. The board of BBUI's store
 * is read apart, behind its ETag, so a source keeps the same board while the store answers 304.
 */
export interface WireBundle {
  /** `GET /webui/<pack>/api/summary` of every pack that answered. */
  summaries: SummaryV1[];
  supervisionHosts: SupervisionHosts;
  slurmHosts: SlurmHosts;
  /** Alertmanager `GET /api/v2/alerts` and `GET /api/v2/silences`. */
  alerts: AmAlertV2[];
  silences: AmSilenceV2[];
  /** Prometheus `GET /api/v1/alerts`, for the pending alerts. */
  pending: PromAlertsResponse;
  /**
   * Loki, the AUDIT lines of the pack APIs (`auditQuery`): one line per write action, as the journal
   * has it.
   */
  audit: LokiQueryResponse;
  /** `GET /webui/supervision/api/hosts/<host>/events` of every host that has events. */
  supervisionEvents: Record<string, SupervisionEvents>;
  packJobs: PackJobs;
  /** slurmrestd `GET /slurm/v0.0.46/jobs`. */
  jobs: SlurmrestdJobs;
}
