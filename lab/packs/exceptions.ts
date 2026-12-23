// The differences between the real packs and the lab that stay, each with its reason. A new one fails
// make lab-packs, and so does an exception that matches nothing any more.
import type { Difference } from './compare.ts';
import type { Part } from './seen.ts';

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

type Covered = Omit<Exception, 'reason' | 'issue'>;

/** One reason, and the differences it covers. */
const because = (reason: string, differences: Covered[], issue?: number): Exception[] =>
  differences.map((difference) => ({ ...difference, reason, ...(issue && { issue }) }));
const on = (part: Part, cases: string[], path: string, real: string, lab: string): Covered => ({
  cases,
  part,
  path,
  real,
  lab,
});

/** Paths outside the routes, and routes asked with a method they do not have. */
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
const HOT_GPU = 'body.probes.probes.ssh_check_gpu_nvidia';
const HOST_ENTRY = 'body.hosts.<host>';
const gpuSeries = (name: string, label = '') =>
  `body.bluebanquise_supervision_${name}{host="<host>",group="fn_gpu"${label}}`;

export const SUPERVISION: Exception[] = [
  // To fix: BBUI reads these.
  ...because(
    'On a hot GPU with an Xid, the real probe names the Xid and the lab names the heat',
    [on('answer', ['gpu-xid/host'], `${HOT_GPU}.output`, 'names /Xid/', 'does not name /Xid/')],
    279
  ),
  ...because(
    'The real pack gives the result of SSH in probes.ssh alone. The normalizer reads the entry',
    [on('answer', ['*/host'], 'body.probes.probes.ssh', 'missing', 'object')],
    279
  ),
  ...because(
    'The host page shows this text: the lab writes the drift finding its own way',
    [
      on(
        'answer',
        ['gpu-lost/host'],
        'body.probes.drift.findings.0',
        '"gpu: expected 4 (NVIDIA H100 80GB HBM3, NVIDIA H100 80GB HBM3, NVIDIA H100 80GB HBM3, NVIDIA H100 80GB HBM3), found 3 (NVIDIA H100 80GB HBM3, NVIDIA H100 80GB HBM3, NVIDIA H100 80GB HBM3)"',
        '"gpu: expected 4 × NVIDIA H100 80GB HBM3, found 3"'
      ),
    ],
    279
  ),
  ...because(
    'The events the world starts with are not written as those of a probe',
    [
      on(
        'events',
        ['starting-events/events'],
        'body.0.message',
        '"Failed: ssh_check_dmesg_errors"',
        '"failed: ssh_check_dmesg_errors"'
      ),
    ],
    279
  ),

  // Until the next packs of #272.
  ...because('The real nodes have no BMC, and no check_bmc, before Operation joins', [
    on('answer', ['*/host'], 'body.probes.probes.check_bmc', 'missing', 'object'),
    ...['fn_compute', 'fn_gpu'].map((group) =>
      on(
        'series',
        ['*/exporter'],
        `body.bluebanquise_supervision_probe_ok{host="<host>",group="${group}",probe="check_bmc"}`,
        'missing',
        '"1"'
      )
    ),
  ]),
  ...because('The real nodes have no on_fail, and no Action event, before Slurm joins', [
    on(
      'events',
      [
        'klog/events',
        'no-ssh/events',
        'over/events',
        'gpu-hot/events',
        'gpu-xid/events',
        'gpu-lost/events',
        'starting-events/events',
      ],
      'body.1',
      'missing',
      'Action event'
    ),
  ]),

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
  ...because('The lab serves what BBUI reads: neither this route nor the page', [
    on(
      'answer',
      ['protocol/host-summary', 'protocol/page', 'protocol/css', 'protocol/notes'],
      'status',
      '200',
      '404'
    ),
    on(
      'answer',
      ['protocol/host-summary', 'protocol/notes'],
      'body.error',
      'missing',
      '"Not found"'
    ),
    // as_of, contract and refresh, last_probe, failed, latched, state and text, url.
    ...['number', 'ISO time with an offset', 'empty list', 'false', '"ok"', '"hosts/<host>"'].map(
      (real) => on('answer', ['protocol/host-summary'], 'body.*', real, 'missing')
    ),
    on('answer', ['protocol/notes'], 'body.message', '"Note added to <host>"', 'missing'),
    on('audit', ['protocol/notes'], 'body.0', 'object', 'missing'),
    on('answer', ['protocol/page'], 'headers.content-type', HTML_TYPE, JSON_TYPE),
    on('answer', ['protocol/page'], 'body', 'HTML', 'object'),
    on('answer', ['protocol/css'], 'headers.content-type', '"text/css; charset=utf-8"', JSON_TYPE),
    on('answer', ['protocol/css'], 'headers.cache-control', '"no-cache"', 'missing'),
    on('answer', ['protocol/css'], 'body', 'string', 'object'),
  ]),
  ...because("The root is a page of the lab's own", [
    on('answer', ['protocol/root'], 'headers.cache-control', 'missing', '"no-cache"'),
  ]),

  // Not read, or read both ways.
  ...because('The normalizer takes a number, a null and a string', [
    on('answer', ['*/host'], 'body.probes.probes.*.args', 'null', 'empty string'),
    on('answer', ['*/host'], `${HOT_GPU}.args`, 'number', 'string'),
  ]),
  ...because('The normalizer reads stderr, else stdout, and only of a probe that failed', [
    on('answer', ['*/host'], 'body.probes.probes.*.stdout', 'string', 'empty string'),
    on(
      'answer',
      ['klog/host', 'gpu-hot/host', 'gpu-xid/host', 'gpu-lost/host'],
      'body.probes.probes.*.stderr',
      'empty string',
      'string'
    ),
  ]),
  ...because('The exit code of a probe is not read', [
    on(
      'answer',
      ['klog/host', 'gpu-xid/host', 'gpu-lost/host'],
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
    on('events', ['*/events'], 'body.0.time', 'ISO time with an offset', 'ISO time with Z'),
  ]),
  ...because('A 404 or a 405 of Flask is a page: to have in mind in #262', [
    on('answer', NO_ROUTE, 'headers.content-type', HTML_TYPE, JSON_TYPE),
    on('answer', NO_ROUTE, 'body', 'HTML', 'object'),
  ]),
  ...because('BBUI sends neither HEAD nor OPTIONS, which Flask adds to every route', [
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
