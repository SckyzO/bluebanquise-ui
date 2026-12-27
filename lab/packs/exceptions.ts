// The differences between the real packs and the lab that stay, each with its reason. A new one fails
// make lab-packs, and so does an exception that matches nothing any more.
import type { Difference } from './compare.ts';
import type { Pack, Part } from './seen.ts';

export interface Exception {
  /** `*` stands for one segment: `healthy/*`, `*\/events`. Each one must match something. */
  cases: string[];
  part: Part;
  /** The path of the difference. `*` stands for one segment between dots. */
  path: string;
  real: string;
  lab: string;
  reason: string;
}

type Covered = Omit<Exception, 'reason'>;

/** One reason, and the differences it covers. */
const because = (reason: string, differences: Covered[]): Exception[] =>
  differences.map((difference) => ({ ...difference, reason }));
const on = (part: Part, cases: string[], path: string, real: string, lab: string): Covered => ({
  cases,
  part,
  path,
  real,
  lab,
});

/** Of Supervision: paths outside the routes, and routes asked with a method they do not have. */
const NO_ROUTE = [
  'protocol/path-unknown',
  'protocol/path-unknown-write',
  'protocol/hosts-slash',
  'protocol/hosts-put',
  'protocol/hosts-post',
  'protocol/hosts-delete',
  'protocol/probe-get',
  'protocol/maintenance-get',
  'protocol/maintenance-patch',
  'protocol/hosts-options',
  'protocol/host-config',
  'protocol/groups',
];
const HTML_TYPE = '"text/html; charset=utf-8"';
const JSON_TYPE = '"application/json"';
const NOT_FOUND = '"Not found"';
const HOT_GPU = 'body.probes.probes.ssh_check_gpu_nvidia';
const HOST_ENTRY = 'body.hosts.<host>';
const gpuSeries = (name: string, label = '') =>
  `body.bluebanquise_supervision_${name}{host="<host>",group="fn_gpu"${label}}`;

// The reasons that several packs share, and what they cover in each.
const NOT_SERVED = 'The lab serves what BBUI reads: neither this route nor the page';
const FLASK_PAGE = 'A 404 or a 405 of Flask is a page: to have in mind in #262';
const FLASK_METHODS = 'BBUI sends neither HEAD nor OPTIONS, which Flask adds to every route';
const OWN_SIZE = 'Each side counts its own hosts';
const LONG_JOB = "The job that keeps the lab's host busy must outlast the requests";
const NODESET_WORDS =
  'BBUI builds the nodeset itself: what follows the refusal is the words of its reader';
/** Of the cases `protocol/page` and `protocol/css`, but for their status and the lab's error. */
const PAGES: Covered[] = [
  on('answer', ['protocol/page'], 'headers.content-type', HTML_TYPE, JSON_TYPE),
  on('answer', ['protocol/page'], 'body', 'HTML', 'object'),
  on('answer', ['protocol/css'], 'headers.content-type', '"text/css; charset=utf-8"', JSON_TYPE),
  on('answer', ['protocol/css'], 'headers.cache-control', '"no-cache"', 'missing'),
  on('answer', ['protocol/css'], 'body', 'string', 'object'),
];
const badNodeset = (name: string, real: string, lab: string): Covered =>
  on(
    'answer',
    [`protocol/hosts-${name}`],
    'body.error',
    JSON.stringify(`hosts is not a valid nodeset: ${real}`),
    JSON.stringify(`hosts is not a valid nodeset: ${lab}`)
  );
/** Refused by Operation and by Slurm. */
const BAD_NODESETS: Covered[] = [
  badNodeset(
    'backwards',
    'bad range: "invalid values in range : "005-002""',
    'The range 005-002 goes backwards in "c[005-002]"'
  ),
  badNodeset('open-bracket', 'missing bracket: "c[001"', 'c[001'),
  badNodeset(
    'empty-element',
    'missing nodeset operand with \',\' operator: "<host>"',
    'Empty element in "<host>,"'
  ),
];
const labRoot = (...cases: string[]) =>
  because("The root is a page of the lab's own", [
    on('answer', cases, 'headers.cache-control', 'missing', '"no-cache"'),
  ]);

/** Of the federator: routes asked with a method they do not have. */
const FEDERATOR_WRONG_METHOD = ['hosts-post', 'host-put', 'host-delete', 'host-delete-viewer'].map(
  (name) => `protocol/${name}`
);
/** Those, and paths outside the routes. */
const FEDERATOR_NO_ROUTE = [
  ...[
    'host-slash',
    'hosts-slash',
    'host-summary',
    'summary',
    'path-unknown',
    'path-unknown-write',
  ].map((name) => `protocol/${name}`),
  ...FEDERATOR_WRONG_METHOD,
  'protocol/hosts-options',
];
export const FEDERATOR: Exception[] = [
  ...because(NOT_SERVED, [
    on('answer', ['protocol/page', 'protocol/packs-page', 'protocol/css'], 'status', '200', '404'),
    ...PAGES,
    on('answer', ['protocol/packs-page'], 'headers.content-type', HTML_TYPE, JSON_TYPE),
    on('answer', ['protocol/packs-page'], 'body', 'HTML', 'object'),
    on('answer', ['protocol/page-viewer'], 'status', '403', '404'),
    on(
      'answer',
      ['protocol/page-viewer'],
      'body.error',
      '"operator level needed, akim is viewer"',
      NOT_FOUND
    ),
  ]),
  ...labRoot('protocol/root', 'protocol/root-viewer'),
  ...because(FLASK_METHODS, [
    on('answer', ['protocol/hosts-head', 'protocol/hosts-options'], 'status', '200', '405'),
    on('answer', ['protocol/hosts-head'], 'headers.allow', 'missing', '"GET"'),
    on(
      'answer',
      [...FEDERATOR_WRONG_METHOD, 'protocol/hosts-options'],
      'headers.allow',
      '"GET, HEAD, OPTIONS"',
      '"GET"'
    ),
  ]),
  ...because(FLASK_PAGE, [
    on('answer', FEDERATOR_NO_ROUTE, 'headers.content-type', HTML_TYPE, JSON_TYPE),
    on('answer', FEDERATOR_NO_ROUTE, 'body', 'HTML', 'object'),
  ]),
];

export const SUPERVISION: Exception[] = [
  // On purpose.
  ...because(
    'The real probe reads the first GPU only: proposal 5 of lab/reference/README.md, which the lab has',
    [
      on('answer', ['gpu-hot/host'], `${HOT_GPU}.error`, 'false', 'true'),
      on('answer', ['gpu-hot/host'], `${HOT_GPU}.exit_code`, '0', '1'),
      ...['body.probes.failed.0', 'body.summary.failed.0'].map((path) =>
        on('answer', ['gpu-hot/host'], path, 'missing', '"ssh_check_gpu_nvidia"')
      ),
      on('answer', ['gpu-hot/host'], 'body.summary.latched', 'false', 'true'),
      on('answer', ['gpu-hot/host'], 'body.summary.state', '"ok"', '"error"'),
      on('events', ['gpu-hot/events'], 'body.0', 'missing', 'Error event'),
      on('events', ['gpu-hot/events'], 'body.1', 'missing', 'Action event'),
      on('answer', ['gpu-hot/summary', 'gpu-hot/hosts'], `${HOST_ENTRY}.state`, '"ok"', '"error"'),
      on(
        'answer',
        ['gpu-hot/summary'],
        `${HOST_ENTRY}.text`,
        '"ok"',
        '"failed: ssh_check_gpu_nvidia"'
      ),
      on(
        'answer',
        ['gpu-hot/hosts'],
        `${HOST_ENTRY}.failed.0`,
        'missing',
        '"ssh_check_gpu_nvidia"'
      ),
      on('answer', ['gpu-hot/hosts'], `${HOST_ENTRY}.latched`, 'false', 'true'),
      on('series', ['gpu-hot/exporter'], gpuSeries('host_latched'), '"0"', '"1"'),
      on('series', ['gpu-hot/exporter'], gpuSeries('host_state', ',state="error"'), '"0"', '"1"'),
      on('series', ['gpu-hot/exporter'], gpuSeries('host_state', ',state="ok"'), '"1"', '"0"'),
      on(
        'series',
        ['gpu-hot/exporter'],
        gpuSeries('probe_ok', ',probe="ssh_check_gpu_nvidia"'),
        '"1"',
        '"0"'
      ),
    ]
  ),
  ...because(NOT_SERVED, [
    on(
      'answer',
      ['protocol/host-summary', 'protocol/page', 'protocol/css', 'protocol/notes'],
      'status',
      '200',
      '404'
    ),
    on('answer', ['protocol/host-summary', 'protocol/notes'], 'body.error', 'missing', NOT_FOUND),
    // as_of, contract and refresh, last_probe, failed, latched, state and text, url.
    ...['number', 'ISO time with an offset', 'empty list', 'false', '"ok"', '"hosts/<host>"'].map(
      (real) => on('answer', ['protocol/host-summary'], 'body.*', real, 'missing')
    ),
    on('answer', ['protocol/notes'], 'body.message', '"Note added to <host>"', 'missing'),
    on('audit', ['protocol/notes'], 'body.0', 'object', 'missing'),
    ...PAGES,
  ]),
  ...labRoot('protocol/root'),

  // Not read, or read both ways.
  ...because('The normalizer takes a number, a null and a string', [
    on('answer', ['*/host'], 'body.probes.probes.*.args', 'null', 'empty string'),
    on('answer', ['*/host'], `${HOT_GPU}.args`, 'number', 'string'),
  ]),
  ...because('The normalizer reads stderr, else stdout, and only of a probe that failed', [
    on('answer', ['*/host'], 'body.probes.probes.*.stdout', 'string', 'empty string'),
    on(
      'answer',
      ['klog/host', 'bmc/host', 'gpu-hot/host', 'gpu-xid/host', 'gpu-lost/host'],
      'body.probes.probes.*.stderr',
      'empty string',
      'string'
    ),
  ]),
  ...because('The exit code of a probe is not read', [
    on(
      'answer',
      ['klog/host', 'bmc/host', 'gpu-xid/host', 'gpu-lost/host'],
      'body.probes.probes.*.exit_code',
      '2',
      '1'
    ),
    on('answer', ['no-ssh/host'], 'body.probes.probes.*.exit_code', 'null', '1'),
  ]),
  ...because('Why the drift check was skipped is read in both places', [
    on(
      'answer',
      ['no-ssh/host'],
      'body.probes.drift.findings.0',
      'missing',
      '"Skipped: SSH connection to the host failed"'
    ),
    on('answer', ['no-ssh/host'], 'body.probes.drift.stderr', 'string', 'empty string'),
  ]),
  ...because('Which job asked for a pass is not read', [
    on('answer', ['*/host'], 'body.probes.request_id', 'string', 'null'),
  ]),
  ...because('Date.parse reads both', [
    ...['body.probes.started', 'body.probes.finished', 'body.summary.last_probe'].map((path) =>
      on('answer', ['*/host'], path, 'ISO time with an offset', 'ISO time with Z')
    ),
    on(
      'answer',
      ['maintenance/host'],
      'body.maintenance.since',
      'ISO time with an offset',
      'ISO time with Z'
    ),
    on(
      'answer',
      ['*/hosts'],
      `${HOST_ENTRY}.last_probe`,
      'ISO time with an offset',
      'ISO time with Z'
    ),
    ...['body.0.time', 'body.1.time'].map((path) =>
      on('events', ['*/events'], path, 'ISO time with an offset', 'ISO time with Z')
    ),
  ]),
  ...because(FLASK_PAGE, [
    on('answer', NO_ROUTE, 'headers.content-type', HTML_TYPE, JSON_TYPE),
    on('answer', NO_ROUTE, 'body', 'HTML', 'object'),
  ]),
  ...because(FLASK_METHODS, [
    on('answer', ['protocol/hosts-head', 'protocol/hosts-options'], 'status', '200', '405'),
    on('answer', ['protocol/hosts-head'], 'headers.allow', 'missing', '"GET"'),
    on(
      'answer',
      [
        'protocol/hosts-put',
        'protocol/hosts-post',
        'protocol/hosts-delete',
        'protocol/hosts-options',
      ],
      'headers.allow',
      '"GET, HEAD, OPTIONS"',
      '"GET"'
    ),
    on('answer', ['protocol/probe-get'], 'headers.allow', '"OPTIONS, POST"', '"POST"'),
    on(
      'answer',
      ['protocol/maintenance-get', 'protocol/maintenance-patch'],
      'headers.allow',
      '"DELETE, OPTIONS, POST"',
      '"DELETE, POST"'
    ),
  ]),
  ...because('BBUI sends no X-BlueBanquise-Job: the lab writes it on a refused write only', [
    on('audit', ['protocol/probe'], 'body.0.job', '"lab-packs"', '""'),
  ]),
  ...because('No page reads the probes of a host that was never probed', [
    ...[
      'ssh',
      'check_bmc',
      'ssh_check_disk_smart',
      'ssh_check_dmesg_errors',
      'ssh_check_fs_usage',
      'ssh_check_ib_errors',
      'ssh_check_mce_errors',
      'ssh_check_ram_ecc_errors',
      'ssh_check_services',
      'drift',
    ].map((probe) =>
      on(
        'series',
        ['never/exporter'],
        `body.bluebanquise_supervision_probe_ok{host="<host>",group="fn_compute",probe="${probe}"}`,
        'missing',
        '"1"'
      )
    ),
  ]),
];

/** Of Operation: paths outside the routes, and routes asked with a method they do not have. */
const NO_OPERATION_ROUTE = [
  'protocol/path-unknown',
  'protocol/path-unknown-write',
  'protocol/summary-post',
  'protocol/console-post',
  'protocol/jobs-post',
  'protocol/job-delete',
  'protocol/power-get',
  'protocol/boot-put',
  'protocol/summary-options',
];
/** What the real pack says of the host in each situation that reads it: its state, the text and the power. */
const POWER_STATES = [
  ['never', '"unknown"', '"power state not read yet"', 'null'],
  ['healthy', '"ok"', '"on"', '"on"'],
  ['off', '"ok"', '"off"', '"off"'],
  ['bmc', '"error"', '"BMC error: could not discover Redfish system"', 'null'],
];

export const OPERATION: Exception[] = [
  // On purpose.
  ...because(NOT_SERVED, [
    on(
      'answer',
      ['*/host', '*/host-summary', 'power/log', 'protocol/hosts', 'protocol/page', 'protocol/css'],
      'status',
      '200',
      '404'
    ),
    on(
      'answer',
      ['*/host', '*/host-summary', 'power/log', 'protocol/hosts'],
      'body.error',
      'missing',
      NOT_FOUND
    ),
    ...['bmc', 'host', 'protocol'].map((field) =>
      on('answer', ['*/host'], `body.${field}`, 'string', 'missing')
    ),
    on('answer', ['*/host'], 'body.group', '"fn_compute"', 'missing'),
    on('answer', ['*/host', '*/host-summary'], 'body.refresh', 'number', 'missing'),
    on('answer', ['*/host-summary'], 'body.contract', 'number', 'missing'),
    on('answer', ['*/host-summary'], 'body.url', '"hosts/<host>"', 'missing'),
    on('answer', ['never/host'], 'body.as_of', 'null', 'missing'),
    on(
      'answer',
      ['healthy/host', 'off/host', 'bmc/host', '*/host-summary'],
      'body.as_of',
      'number',
      'missing'
    ),
    ...POWER_STATES.flatMap(([situation, state, text, power]) => {
      const cases = [`${situation}/host`, `${situation}/host-summary`];
      return [
        on('answer', cases, 'body.state', state, 'missing'),
        on('answer', cases, 'body.text', text, 'missing'),
        on('answer', cases, 'body.power', power, 'missing'),
      ];
    }),
    on('answer', ['power/log'], 'body.text', '"the log of the reset"', 'missing'),
    on('answer', ['protocol/hosts'], 'body.hosts', 'object', 'missing'),
    on('answer', ['protocol/hosts'], 'body.counts', 'object', 'missing'),
    on('answer', ['protocol/hosts'], 'body.refresh', 'number', 'missing'),
    ...PAGES,
  ]),
  ...labRoot('protocol/root'),
  ...because('The simulated site has read every power state when it starts', [
    on('answer', ['never/summary'], `${HOST_ENTRY}.state`, '"unknown"', '"ok"'),
    on('answer', ['never/summary'], `${HOST_ENTRY}.text`, '"power state not read yet"', '"on"'),
  ]),
  ...because('Every host of the simulated site has a console log', [
    on('answer', ['never/console'], 'status', '404', '200'),
    on(
      'answer',
      ['never/console'],
      'body.error',
      '"No console log for <host>: /var/log/conman/<host>.log does not exist (is the host in conman.conf, is conman running?)"',
      'missing'
    ),
    on('answer', ['never/console'], 'body.offset', 'missing', 'number'),
    on('answer', ['never/console'], 'body.inode', 'missing', 'number'),
    on('answer', ['never/console'], 'body.reset', 'missing', 'true'),
    on('answer', ['never/console'], 'body.text', 'missing', '"from the start"'),
  ]),
  ...because(OWN_SIZE, [
    on(
      'answer',
      ['protocol/hosts-too-many'],
      'body.error',
      '"hosts gives 99999999 hosts, this pack knows 3"',
      '"hosts gives 99999999 hosts, this pack knows 488"'
    ),
  ]),
  ...because(LONG_JOB, [
    on('answer', ['busy/jobs'], 'body.jobs.0.hosts', '"<host>,g001"', '"c[001,033-160]"'),
  ]),

  // BBUI never sends it.
  ...because(
    'BBUI sends back the offset it was given, never a negative one: proposal 8 of lab/reference/README.md',
    [
      on('answer', ['console/negative'], 'status', '500', '200'),
      on('answer', ['console/negative'], 'headers.content-type', HTML_TYPE, JSON_TYPE),
      on('answer', ['console/negative'], 'body', 'HTML', 'object'),
    ]
  ),
  ...because(NODESET_WORDS, BAD_NODESETS),
  ...because(FLASK_METHODS, [
    on('answer', ['protocol/summary-head', 'protocol/summary-options'], 'status', '200', '405'),
    on('answer', ['protocol/summary-head'], 'headers.allow', 'missing', '"GET"'),
    on(
      'answer',
      [
        'protocol/summary-post',
        'protocol/console-post',
        'protocol/jobs-post',
        'protocol/job-delete',
        'protocol/summary-options',
      ],
      'headers.allow',
      '"GET, HEAD, OPTIONS"',
      '"GET"'
    ),
    on(
      'answer',
      ['protocol/power-get', 'protocol/boot-put'],
      'headers.allow',
      '"OPTIONS, POST"',
      '"POST"'
    ),
  ]),

  // Not read.
  ...because('The command line of a job is not read', [
    on('job', ['*/*'], 'body.command', 'string', 'missing'),
    on('answer', ['*/jobs'], 'body.jobs.0.command', 'string', 'missing'),
  ]),
  ...because(FLASK_PAGE, [
    on('answer', NO_OPERATION_ROUTE, 'headers.content-type', HTML_TYPE, JSON_TYPE),
    on('answer', NO_OPERATION_ROUTE, 'body', 'HTML', 'object'),
  ]),
];

/** Of Slurm: the two routes about a host, which the lab does not have. */
const HOST_VIEWER = ['protocol/host-viewer', 'protocol/host-summary-viewer'];
const HOST_POST = ['protocol/host-post', 'protocol/host-summary-post'];
/** Of Slurm: paths outside the routes, and routes asked with a method they do not have. */
const NO_SLURM_ROUTE = [
  ...HOST_POST,
  'protocol/path-unknown',
  'protocol/path-unknown-write',
  'protocol/summary-post',
  'protocol/hosts-post',
  'protocol/jobs-post',
  'protocol/job-delete',
  'protocol/drain-get',
  'protocol/resume-put',
  'protocol/summary-options',
];
const WHY = '[jdoe] why';
/** Of a node drained with WHY that Slurm then lost. */
const LOST = `${WHY} : Not responding`;
const PROBE = '[supervision] ssh_check_dmesg_errors';
const SWAP = '[jdoe] disk "swap" é — 50 % | done"';
/**
 * What the real pack says of the host in each situation that reads it: its state, Slurm's, whether
 * it is drained, the text and the reason. That of `healthy` is left by Supervision's cases, which run
 * first: when they stop early, Slurm may report a difference that only follows from it.
 */
const NODE_STATES = [
  ['healthy', 'ok', 'idle', false, 'idle', PROBE],
  ['drain', 'maintenance', 'drained', true, `drained: ${SWAP}`, SWAP],
  ['resumed', 'error', 'idle*', false, `idle* (not responding): ${WHY}`, WHY],
  ['draining', 'maintenance', 'draining', false, `draining: ${WHY}`, WHY],
  ['down', 'error', 'down*', false, 'down* (not responding): Not responding', 'Not responding'],
  ['lost', 'error', 'drained*', true, `drained* (not responding): ${LOST}`, LOST],
  ['on-fail', 'maintenance', 'drained', true, `drained: ${PROBE}`, PROBE],
  ['ctld', 'ok', 'idle', false, 'idle', LOST],
];
/** What a command of Slurm says when the controller does not answer. */
const noController = (format: string) =>
  `sinfo --noheader --Node --format=${format} failed: slurm_load_partitions: Unable to contact slurm controller (connect failure)`;
const STATES_NOT_READ = JSON.stringify(noController('%N|%T|%C|%H|%P|%E'));
const NODES_NOT_READ = noController('%N');

export const SLURM: Exception[] = [
  // On purpose.
  ...because(NOT_SERVED, [
    on(
      'answer',
      ['*/host', '*/host-summary', 'protocol/page', 'protocol/css'],
      'status',
      '200',
      '404'
    ),
    on('answer', ['*/host'], 'body.error', 'null', NOT_FOUND),
    on('answer', ['ctld/host'], 'body.error', STATES_NOT_READ, NOT_FOUND),
    on('answer', ['*/host-summary'], 'body.error', 'missing', NOT_FOUND),
    on(
      'answer',
      ['never/host', 'never/host-summary'],
      'body.error',
      '"<host> is not a Slurm node"',
      NOT_FOUND
    ),
    on('answer', ['protocol/host-unknown'], 'body.error', '"nope is not a Slurm node"', NOT_FOUND),
    on('answer', ['*/host'], 'body.host', 'string', 'missing'),
    on('answer', ['*/host'], 'body.group', '"fn_compute"', 'missing'),
    on('answer', ['draining/host'], 'body.group', '"fn_gpu"', 'missing'),
    on('answer', ['*/host'], 'body.partitions', 'list', 'missing'),
    on('answer', ['*/host'], 'body.reason_time', 'string', 'missing'),
    ...['as_of', 'refresh'].map((field) =>
      on('answer', ['*/host', '*/host-summary'], `body.${field}`, 'number', 'missing')
    ),
    ...NODE_STATES.flatMap(([situation, state, slurmState, drained, text, reason]) => {
      const cases = [`${situation}/host`, `${situation}/host-summary`];
      return [
        on('answer', cases, 'body.state', JSON.stringify(state), 'missing'),
        on('answer', cases, 'body.slurm_state', JSON.stringify(slurmState), 'missing'),
        on('answer', cases, 'body.drained', JSON.stringify(drained), 'missing'),
        on('answer', cases, 'body.text', JSON.stringify(text), 'missing'),
        on('answer', cases, 'body.reason', JSON.stringify(reason), 'missing'),
      ];
    }),
    on('answer', ['*/host-summary'], 'body.contract', 'number', 'missing'),
    on('answer', ['*/host-summary'], 'body.url', '"hosts/<host>"', 'missing'),
    on('answer', HOST_VIEWER, 'status', '403', '404'),
    on('answer', HOST_VIEWER, 'body.error', '"operator level needed, akim is viewer"', NOT_FOUND),
    on('answer', HOST_POST, 'status', '405', '404'),
    on('answer', HOST_POST, 'headers.allow', '"GET, HEAD, OPTIONS"', 'missing'),
    ...PAGES,
  ]),
  ...labRoot('protocol/root'),
  ...because('The simulated site has read every node when it starts', [
    on('answer', ['never/summary', 'never/hosts'], HOST_ENTRY, 'missing', 'object'),
    on('answer', ['never/hosts'], 'body.as_of', 'null', 'number'),
    ...[
      'cpus.allocated',
      'cpus.idle',
      'cpus.other',
      'cpus.total',
      'jobs.pending',
      'jobs.running',
    ].map((field) => on('answer', ['never/hosts'], `body.${field}`, 'missing', 'number')),
  ]),
  ...because(
    "The controller of the simulated site always answers. The cluster's text differs too, which the comparison takes by type only, and its state is error on both sides: the lab's c145 is down",
    [
      on('answer', ['ctld/hosts'], 'body.error', STATES_NOT_READ, 'null'),
      ...(
        [
          ['job', 'ctld/drain', 'body'],
          ['answer', 'ctld/jobs', 'body.jobs.0'],
        ] as const
      ).flatMap(([part, name, path]) => [
        on(part, [name], `${path}.state`, '"failed"', '"success"'),
        on(
          part,
          [name],
          `${path}.message`,
          JSON.stringify(`<host>: ${NODES_NOT_READ}`),
          '"<host>: <host> drained"'
        ),
        on(part, [name], `${path}.results.<host>.ok`, 'false', 'true'),
        on(
          part,
          [name],
          `${path}.results.<host>.detail`,
          JSON.stringify(NODES_NOT_READ),
          '"<host> drained"'
        ),
      ]),
    ]
  ),
  ...because('The two nodes that are down are not in the same partitions', [
    on('answer', ['down/hosts'], `${HOST_ENTRY}.partitions.2`, 'string', 'missing'),
  ]),
  ...because(OWN_SIZE, [
    on(
      'answer',
      ['protocol/hosts-too-many'],
      'body.error',
      '"hosts gives 99999999 nodes, Slurm has 3"',
      '"hosts gives 99999999 nodes, Slurm has 448"'
    ),
  ]),
  ...because(LONG_JOB, [
    on('answer', ['busy/jobs'], 'body.jobs.0.hosts', '"<host>,g001"', '"c[001,003-100]"'),
    on('answer', ['busy/job'], 'body.hosts', '"<host>,g001"', '"c[001,003-100]"'),
  ]),

  // Known gaps of the simulator.
  ...because(
    'A real node does not respond after a resume, until its slurmd registers. The lab puts it back at once: #311',
    [
      on('answer', ['resumed/summary', 'resumed/hosts'], `${HOST_ENTRY}.state`, '"error"', '"ok"'),
      on('answer', ['resumed/hosts'], `${HOST_ENTRY}.slurm_state`, '"idle*"', '"idle"'),
      on(
        'answer',
        ['resumed/summary', 'resumed/hosts'],
        `${HOST_ENTRY}.text`,
        `"idle* (not responding): ${WHY}"`,
        '"idle"'
      ),
    ]
  ),
  ...because(
    "Slurm 23.11 to 25.11 without accounting, BlueBanquise's default, keeps the reason of a drain and its time after the resume: read in its source, not checked on a Slurm that runs. The other versions, and accounting, clear them, as the lab does. BBUI shows a kept reason in the journal line of an on_fail drain, and on a node just resumed (#311)",
    [
      on('answer', ['resumed/hosts', 'resumed/settled'], `${HOST_ENTRY}.reason`, `"${WHY}"`, '""'),
      on('answer', ['ctld/hosts'], `${HOST_ENTRY}.reason`, `"${LOST}"`, '""'),
      // Of the drain by Supervision's last situation.
      on('answer', ['healthy/hosts'], `${HOST_ENTRY}.reason`, `"${PROBE}"`, '""'),
      on(
        'answer',
        ['healthy/hosts', 'resumed/hosts', 'resumed/settled', 'ctld/hosts'],
        `${HOST_ENTRY}.reason_time`,
        'string',
        'empty string'
      ),
    ]
  ),
  ...because(
    'Slurm marks a drained node that stops answering, in its state and after its reason, and gives it a new time. The simulator keeps it as it was: #315',
    [
      on(
        'answer',
        ['lost/summary', 'lost/hosts'],
        `${HOST_ENTRY}.state`,
        '"error"',
        '"maintenance"'
      ),
      on('answer', ['lost/hosts'], `${HOST_ENTRY}.slurm_state`, '"drained*"', '"drained"'),
      on('answer', ['lost/hosts'], `${HOST_ENTRY}.reason`, `"${LOST}"`, `"${WHY}"`),
      on(
        'answer',
        ['lost/summary', 'lost/hosts'],
        `${HOST_ENTRY}.text`,
        `"drained* (not responding): ${LOST}"`,
        `"drained: ${WHY}"`
      ),
    ]
  ),

  // BBUI never sends it.
  ...because(NODESET_WORDS, [
    ...BAD_NODESETS,
    badNodeset('close-bracket', 'illegal closing bracket: "<host>]"', '<host>]'),
  ]),
  ...because(FLASK_METHODS, [
    on('answer', ['protocol/summary-head', 'protocol/summary-options'], 'status', '200', '405'),
    on('answer', ['protocol/summary-head'], 'headers.allow', 'missing', '"GET"'),
    on(
      'answer',
      [
        'protocol/summary-post',
        'protocol/hosts-post',
        'protocol/jobs-post',
        'protocol/job-delete',
        'protocol/summary-options',
      ],
      'headers.allow',
      '"GET, HEAD, OPTIONS"',
      '"GET"'
    ),
    on(
      'answer',
      ['protocol/drain-get', 'protocol/resume-put'],
      'headers.allow',
      '"OPTIONS, POST"',
      '"POST"'
    ),
  ]),

  // Not read.
  ...because(FLASK_PAGE, [
    on('answer', NO_SLURM_ROUTE, 'headers.content-type', HTML_TYPE, JSON_TYPE),
    on('answer', NO_SLURM_ROUTE, 'body', 'HTML', 'object'),
  ]),
];

// What the packs of user_interface add to those of bluebanquise, which the lab plays. These come on top
// of the lists above, with PACKS_FROM=user_interface only.
const ADDED = 'The lab plays the packs of bluebanquise, which do not have this yet';
/** Supervision's situations where the nodes answer SSH, and Slurm's where the controller answers. */
const SSH_ANSWERS = [
  ...['healthy', 'healthy-gpu', 'maintenance', 'klog', 'over', 'bmc'],
  ...['gpu-hot', 'gpu-xid', 'gpu-lost'],
];
const SLURM_READ = ['never', 'healthy', 'drain', 'resumed', 'draining', 'down', 'lost', 'on-fail'];
/** Three fields of every summary. `bluebanquise` is null: the image has no controller to read it from. */
const addedToSummaries = (cases: string[]): Covered[] => [
  on('answer', cases, 'body.bluebanquise', 'null', 'missing'),
  on('answer', cases, 'body.collection', 'string', 'missing'),
  on('answer', cases, 'body.cluster.facts', 'list', 'missing'),
];
export const USER_INTERFACE: Record<Pack, Exception[]> = {
  cluster: [],
  supervision: because(ADDED, [
    ...addedToSummaries(['*/summary']),
    on('answer', ['no-ssh/host'], 'body.probes.ssh_error', 'string', 'missing'),
    on(
      'answer',
      SSH_ANSWERS.map((name) => `${name}/host`),
      'body.probes.ssh_error',
      'null',
      'missing'
    ),
  ]),
  operation: because(ADDED, addedToSummaries(['*/summary'])),
  slurm: because(ADDED, [
    ...addedToSummaries(SLURM_READ.map((name) => `${name}/summary`)),
    ...addedToSummaries(['ctld/summary']).slice(0, 2),
    // Slurm is not read: there is nothing to count.
    on('answer', ['ctld/summary'], 'body.cluster.facts', 'empty list', 'missing'),
    on('answer', ['login/logout-button'], 'status', '200', '401'),
    on('answer', ['login/logout-button'], 'headers.content-type', JSON_TYPE, HTML_TYPE),
    on(
      'answer',
      ['login/logout-button'],
      'headers.www-authenticate',
      'missing',
      JSON.stringify('Basic realm="BlueBanquise"')
    ),
    on('answer', ['login/logout-button'], 'body', 'object', 'HTML'),
    // Every client has the address of Apache: the packs' server, waitress, drops X-Forwarded-For. When
    // upstream reads the client's own, this matches nothing any more.
    on('answer', ['login/throttled'], 'status', '429', '404'),
    on(
      'answer',
      ['login/throttled'],
      'body.error',
      '"Too many failed logins from 127.0.0.1, try again in <n> seconds"',
      NOT_FOUND
    ),
  ]),
};

/** Whether `name` is `pattern`, where a `*` stands for one whole segment between separators. */
function matches(pattern: string, name: string, separator: string): boolean {
  const wanted = pattern.split(separator);
  const given = name.split(separator);
  return (
    wanted.length === given.length &&
    wanted.every((segment, i) => segment === '*' || segment === given[i])
  );
}

export function applyExceptions(
  found: Difference[],
  exceptions: Exception[]
): {
  left: Difference[];
  /** Each case pattern that matched no difference. */
  unused: { exception: Exception; cases: string }[];
} {
  const patterns = exceptions.flatMap((exception) =>
    exception.cases.map((cases) => ({ exception, cases }))
  );
  const used = new Set<(typeof patterns)[number]>();
  const left = found.filter((difference) => {
    const covering = patterns.filter(
      ({ exception, cases }) =>
        exception.part === difference.part &&
        exception.real === difference.real &&
        exception.lab === difference.lab &&
        matches(exception.path, difference.path, '.') &&
        matches(cases, difference.case, '/')
    );
    covering.forEach((pattern) => used.add(pattern));
    return covering.length === 0;
  });
  return { left, unused: patterns.filter((pattern) => !used.has(pattern)) };
}
