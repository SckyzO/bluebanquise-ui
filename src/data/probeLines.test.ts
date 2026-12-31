import { describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import type { ProbeGroup } from './model';
import {
  ansibleRanges,
  groupPiece,
  hostArgsError,
  probePiece,
  queryOfArgs,
  quoteArg,
  takeBackText,
  templateError,
  wholeBlock,
  type ProbeEntry,
} from './probeLines';

const FILE = 'group_vars/all/bluebanquise_supervision.yml';
const MOUNT: ProbeEntry = {
  key: 'ssh_check_fs_mount',
  args: '/scratch 10.20.5.1@o2ib:/scratch',
};
const MOUNT_LINE = '      ssh_check_fs_mount: "/scratch 10.20.5.1@o2ib:/scratch"';
const UNKNOWN_NOTE =
  'If the group has this probe already, replace its line. If its block has no probes: line, add that line too. If it has no block, add the line with its name as well, after every other group. Never add a second bluebanquise_supervision_checks: line.';
const HEAD = ['bluebanquise_supervision_checks:', '  fn_gpu:', '    probes:'];

const block = (probes: ProbeGroup['probes']): ProbeGroup => ({
  name: 'fn_gpu',
  kind: 'function',
  hosts: ['g001'],
  probes,
  driftCheck: null,
  onFail: null,
  sshUser: null,
});

/** The value read back for a probe with these arguments in the lines of `fn_gpu`. */
const readBack = (args: string, version: '1.1' | '1.2' = '1.2'): unknown => {
  const { code } = probePiece({ key: 'p', args }, 'fn_gpu', 'none');
  return parse(code, { version, uniqueKeys: true }).bluebanquise_supervision_checks.fn_gpu.probes.p;
};

/** As Python's `shlex.split`, for the quotes that `quoteArg` writes. */
const shlexSplit = (text: string): string[] =>
  (text.match(/(?:[^\s"']|"[^"]*"|'[^']*')+/g) ?? []).map((word) =>
    word.replace(/"([^"]*)"|'([^']*)'/g, (_, double?: string, single?: string) => double ?? single!)
  );

describe('a folded value', () => {
  const folded = (query: string): ProbeEntry => ({
    key: 'check_prometheus@x',
    args: `${quoteArg(query)} above 95`,
    folded: true,
  });
  const GPU = 'max by (host) (DCGM_FI_DEV_MEMORY_TEMP_CELSIUS)';
  const LINES = ['      check_prometheus@x: >-', `        '${GPU}' above 95`];

  it('goes on a line of its own, both lines marked and copied', () => {
    const has = { name: 'fn_gpu', kind: 'function' as const, hosts: ['g001'] };
    const none = { probes: [], driftCheck: null, onFail: null, sshUser: null };
    const probes = [{ id: 'ssh', args: '' }];
    const copy = `${LINES.join('\n')}\n`;
    expect(probePiece(folded(GPU), 'fn_gpu', { ...has, ...none, probes })).toMatchObject({
      code: [...HEAD, ...LINES].join('\n'),
      marked: [4, 5],
      copy,
    });
    expect(probePiece(folded(GPU), 'fn_gpu', null)).toMatchObject({ marked: [4, 5], copy });
    expect(probePiece(folded(GPU), 'fn_gpu', { ...has, ...none })).toMatchObject({
      marked: [3, 5],
      copy: `    probes:\n${copy}`,
    });
    expect(probePiece(folded(GPU), 'fn_gpu', 'none')).toMatchObject({
      marked: [3, 6],
      copy: `  fn_gpu:\n    probes:\n${copy}`,
    });
  });

  it.each([
    GPU,
    `up{a='b', c="d"} # note`,
    `'`,
    String.raw`x{y=~"\\d+: .*"}`,
    `sum(${'a'.repeat(300)}) by (host)`,
    'x{y="é"}',
    'a\u0085b',
    'a\u2028b\tc',
  ])('reads back as the query typed, one argument for the pack: %s', (query) => {
    const entry = folded(query);
    for (const version of ['1.1', '1.2'] as const) {
      const both = [
        probePiece(entry, 'fn_gpu', 'none').code,
        wholeBlock(entry, ['fn_gpu', 'fn_login']),
      ];
      for (const code of both) {
        const read = parse(code, { version, uniqueKeys: true });
        const value: string =
          read.bluebanquise_supervision_checks.fn_gpu.probes['check_prometheus@x'];
        expect(value).toBe(`${quoteArg(query)} above 95`);
        expect(shlexSplit(value)).toEqual([query, 'above', '95']);
      }
    }
  });

  it('is quoted instead when it holds what PyYAML refuses as it is', () => {
    expect(probePiece(folded('a\u0085b'), 'fn_gpu', null).copy).toContain(
      '"\'a\\u0085b\' above 95"'
    );
  });
});

describe('probePiece', () => {
  const other = [{ id: 'ssh', args: '' }];

  it('marks the probe alone in a group that has probes', () => {
    expect(probePiece(MOUNT, 'fn_gpu', block(other))).toEqual({
      file: FILE,
      code: [...HEAD, MOUNT_LINE].join('\n'),
      marked: [4, 4],
      copy: `${MOUNT_LINE}\n`,
      note: null,
    });
  });

  it('marks probes: and the probe in a block without probes, and warns of an empty one', () => {
    expect(probePiece(MOUNT, 'fn_gpu', block([]))).toEqual({
      file: FILE,
      code: [...HEAD, MOUNT_LINE].join('\n'),
      marked: [3, 4],
      copy: `    probes:\n${MOUNT_LINE}\n`,
      note: 'If fn_gpu has an empty probes: line, replace it.',
    });
  });

  it('marks the group, after every other one, when it has no block', () => {
    expect(probePiece(MOUNT, 'fn_gpu', 'none')).toEqual({
      file: FILE,
      code: [HEAD[0], '  # … after every other group', HEAD[1], HEAD[2], MOUNT_LINE].join('\n'),
      marked: [3, 5],
      copy: `  fn_gpu:\n    probes:\n${MOUNT_LINE}\n`,
      note: null,
    });
  });

  it.each([
    ['/ 90', 'This replaces the line fn_gpu has: / 90.'],
    ['', 'This replaces the line fn_gpu has, with no arguments.'],
  ])('says which line it replaces, arguments %j', (args, note) => {
    const has = block([...other, { id: MOUNT.key, args }]);
    expect(probePiece(MOUNT, 'fn_gpu', has)).toMatchObject({
      marked: [4, 4],
      copy: `${MOUNT_LINE}\n`,
      note,
    });
  });

  it('says what to check when the groups of the site are not known', () => {
    expect(probePiece(MOUNT, 'fn_gpu', null)).toEqual({
      file: FILE,
      code: [...HEAD, MOUNT_LINE].join('\n'),
      marked: [4, 4],
      copy: `${MOUNT_LINE}\n`,
      note: UNKNOWN_NOTE,
    });
    // It names no group: several groups give it once.
    expect(probePiece(MOUNT, 'fn_login', null).note).toBe(UNKNOWN_NOTE);
  });

  it('writes a probe with no arguments as a key alone, read back as null', () => {
    const piece = probePiece({ key: 'ssh_check_ib_errors', args: '' }, 'fn_gpu', null);
    expect(piece.copy).toBe('      ssh_check_ib_errors:\n');
    expect(readBack('')).toBeNull();
  });

  it.each(['85', 'true', 'yes', '1:30', 'a: b', '#x', "it's", '"q"', 'a\\b'])(
    'writes the arguments %s so that they read back as the same text',
    (args) => {
      expect(readBack(args, '1.1')).toBe(args);
      expect(readBack(args, '1.2')).toBe(args);
    }
  );

  // PyYAML, which Ansible uses, refuses these characters as they are, or reads another value.
  it.each([0x7f, 0x85, 0x9f, 0x2028, 0x2029])(
    'escapes the character %i in a key and in arguments',
    (code) => {
      const text = `a${String.fromCharCode(code)}b`;
      const piece = probePiece({ key: text, args: text }, text, 'none');
      expect(piece.code).not.toContain(String.fromCharCode(code));
      expect(piece.code).toContain(`"a\\u${code.toString(16).padStart(4, '0')}b"`);
      expect(parse(piece.code, { version: '1.1' })).toEqual({
        bluebanquise_supervision_checks: { [text]: { probes: { [text]: text } } },
      });
    }
  );

  it.each(['1.1', '1.2'] as const)('writes any typed key so that YAML %s reads it', (version) => {
    const names = ['check_prometheus@gpu', 'y', 'N', 'Yes', 'no', 'ON', 'off', 'True', 'false'];
    for (const name of [...names, 'null', '123', 'a: b', 'c #d', '"q"', '~', '*x', 'fn.gpu-1']) {
      const { code } = probePiece({ key: name, args: '' }, name, 'none');
      const read = parse(code, { version, uniqueKeys: true });
      expect(read).toEqual({
        bluebanquise_supervision_checks: { [name]: { probes: { [name]: null } } },
      });
    }
  });

  it('leaves an ordinary key unquoted', () => {
    const { copy } = probePiece({ key: 'check_prometheus@gpu', args: '' }, 'fn_gpu', null);
    expect(copy).toBe('      check_prometheus@gpu:\n');
  });
});

describe('the copied lines, pasted in a file that has other groups', () => {
  const checks = {
    fn_compute: { probes: { ssh: null, ssh_check_fs_usage: '/ 90' }, on_fail: 'drain' },
    fn_gpu: { probes: { ssh_check_gpu_nvidia: '8' }, drift_check: true },
    fn_storage: { probes: { ssh_check_services: 'sshd,cron' } },
  };
  const paste = (data: object, after: (line: string) => boolean, copy: string) => {
    const lines = stringify({ bluebanquise_supervision_checks: data }).split('\n');
    const at = lines.findIndex(after);
    expect(at).toBeGreaterThan(-1);
    lines.splice(at + 1, 0, ...copy.slice(0, -1).split('\n'));
    return parse(lines.join('\n'), { uniqueKeys: true }).bluebanquise_supervision_checks;
  };
  const added = { [MOUNT.key]: MOUNT.args };

  it('keeps every group and probe when the group has probes', () => {
    const { copy } = probePiece(
      MOUNT,
      'fn_gpu',
      block([{ id: 'ssh_check_gpu_nvidia', args: '8' }])
    );
    expect(paste(checks, (l) => l.includes('ssh_check_gpu_nvidia'), copy)).toEqual({
      ...checks,
      fn_gpu: { ...checks.fn_gpu, probes: { ...checks.fn_gpu.probes, ...added } },
    });
  });

  it('keeps every other probe and group when the line of the probe is replaced', () => {
    const lines = stringify({ bluebanquise_supervision_checks: checks }).split('\n');
    const at = lines.findIndex((l) => l.includes('ssh_check_fs_usage'));
    expect(at).toBeGreaterThan(-1);
    const entry = { key: 'ssh_check_fs_usage', args: '/ 80' };
    const had = block([
      { id: 'ssh', args: '' },
      { id: entry.key, args: '/ 90' },
    ]);
    const { copy } = probePiece(entry, 'fn_compute', had);
    lines.splice(at, 1, ...copy.slice(0, -1).split('\n'));
    expect(parse(lines.join('\n'), { uniqueKeys: true }).bluebanquise_supervision_checks).toEqual({
      ...checks,
      fn_compute: { ...checks.fn_compute, probes: { ssh: null, [entry.key]: entry.args } },
    });
  });

  it('keeps every group when the group has no probes', () => {
    const data = { ...checks, fn_gpu: { drift_check: true } };
    const { copy } = probePiece(MOUNT, 'fn_gpu', block([]));
    expect(paste(data, (l) => l === '  fn_gpu:', copy)).toEqual({
      ...checks,
      fn_gpu: { drift_check: true, probes: added },
    });
  });

  it('keeps every group when the group is new', () => {
    const { copy } = probePiece(MOUNT, 'fn_new', 'none');
    expect(paste(checks, (l) => l.includes('ssh_check_services'), copy)).toEqual({
      ...checks,
      fn_new: { probes: added },
    });
  });

  it('keeps every group when an empty probes: line is replaced, as the note says', () => {
    const data = { ...checks, fn_gpu: { probes: {}, drift_check: true } };
    const lines = stringify({ bluebanquise_supervision_checks: data }).split('\n');
    const at = lines.indexOf('    probes: {}');
    expect(at).toBeGreaterThan(-1);
    const { copy, note } = probePiece(MOUNT, 'fn_gpu', block([]));
    expect(note).toBe('If fn_gpu has an empty probes: line, replace it.');
    lines.splice(at, 1, ...copy.slice(0, -1).split('\n'));
    expect(parse(lines.join('\n'), { uniqueKeys: true }).bluebanquise_supervision_checks).toEqual({
      ...checks,
      fn_gpu: { probes: added, drift_check: true },
    });
  });

  // BBUI cannot see the block: the reader follows the note, a sentence for each case.
  describe('by the note of a group whose block is not known', () => {
    const { code, copy } = probePiece(MOUNT, 'fn_gpu', null);
    // The line of the group and `probes:`, as the block shows them.
    const [, nameLine, probesLine] = code.split('\n');

    it('replaces the line of a probe that is there already', () => {
      const had = { ssh: null, [MOUNT.key]: '/old source', ssh_check_gpu_nvidia: '8' };
      const data = { ...checks, fn_gpu: { probes: had, actions: { on_fail: 'drain' } } };
      const lines = stringify({ bluebanquise_supervision_checks: data }).split('\n');
      const at = lines.findIndex((l) => l.includes(MOUNT.key));
      expect(at).toBeGreaterThan(-1);
      lines.splice(at, 1, copy.slice(0, -1));
      expect(parse(lines.join('\n'), { uniqueKeys: true }).bluebanquise_supervision_checks).toEqual(
        { ...checks, fn_gpu: { probes: { ...had, ...added }, actions: { on_fail: 'drain' } } }
      );
    });

    it('adds the line alone to a block that has probes', () => {
      expect(paste(checks, (l) => l.includes('ssh_check_gpu_nvidia'), copy)).toEqual({
        ...checks,
        fn_gpu: { ...checks.fn_gpu, probes: { ...checks.fn_gpu.probes, ...added } },
      });
    });

    it('adds probes: too to a block that has none, and keeps its on_fail', () => {
      const data = { ...checks, fn_gpu: { actions: { on_fail: 'drain' } } };
      expect(paste(data, (l) => l === nameLine, `${probesLine}\n${copy}`)).toEqual({
        ...checks,
        fn_gpu: { actions: { on_fail: 'drain' }, probes: added },
      });
    });

    it('adds the line with its name as well when it has no block, after every other group', () => {
      const data = { fn_compute: checks.fn_compute, fn_storage: checks.fn_storage };
      const lines = `${nameLine}\n${probesLine}\n${copy}`;
      const read = paste(data, (l) => l.includes('ssh_check_services'), lines);
      expect(read).toEqual({ ...data, fn_gpu: { probes: added } });
      expect(Object.keys(read).at(-1)).toBe('fn_gpu');
    });
  });
});

describe('wholeBlock', () => {
  it('writes one variable with every group and no comment', () => {
    const text = wholeBlock(MOUNT, ['fn_gpu', 'fn_compute']);
    expect(text.endsWith('\n')).toBe(true);
    expect(text).not.toContain('#');
    const group = { probes: { [MOUNT.key]: MOUNT.args } };
    expect(parse(text, { uniqueKeys: true })).toEqual({
      bluebanquise_supervision_checks: { fn_gpu: group, fn_compute: group },
    });
  });
});

describe('groupPiece', () => {
  it('writes the group of some hosts in its own file, all of it to copy', () => {
    const hosts = ['io07', 'io08', 'io10'];
    expect(groupPiece('probes_scratch_servers', hosts)).toEqual({
      file: 'cluster/groups/probes_scratch_servers',
      code: '[probes_scratch_servers]\nio[07:08]\nio10',
      marked: null,
      copy: '[probes_scratch_servers]\nio[07:08]\nio10\n',
      note: null,
    });
  });
});

describe('ansibleRanges', () => {
  it.each<[string[], string[]]>([
    // [7:8] on a line of its own would be the header of a section.
    [
      ['7', '8'],
      ['7', '8'],
    ],
    [
      ['io07', 'io08', 'io10', 'login1'],
      ['io[07:08]', 'io10', 'login1'],
    ],
    [['n9', 'n10'], ['n[9:10]']],
    [['n09', 'n10'], ['n[09:10]']],
    [
      ['n1', 'n01'],
      ['n1', 'n01'],
    ],
    [
      ['n08', 'n9'],
      ['n08', 'n9'],
    ],
    [
      ['r1n1', 'r1n2', 'r2n1'],
      ['r1n[1:2]', 'r2n1'],
    ],
    [['c001.cluster', 'c002.cluster'], ['c[001:002].cluster']],
    [
      ['a1', 'b2'],
      ['a1', 'b2'],
    ],
    [['c1', 'c2', 'c2', 'c3'], ['c[1:3]']],
    [
      ['mgmt', 'login'],
      ['mgmt', 'login'],
    ],
    [
      ['n9007199254740992', 'n9007199254740993'],
      ['n9007199254740992', 'n9007199254740993'],
    ],
  ])('writes %j as %j', (hosts, ranges) => {
    expect(ansibleRanges(hosts)).toEqual(ranges);
  });
});

describe('hostArgsError', () => {
  it.each(['', '/scratch 10.20.5.1@o2ib:/scratch', 'err+', 'sshd,cron', '/ 90', 'a_b=1-2%'])(
    'takes %j',
    (args) => {
      expect(hostArgsError(args)).toBeNull();
    }
  );

  it.each(['é', 'a\nb'])('refuses %j', (args) => {
    expect(hostArgsError(args)).toBe('Only letters, digits and / . , : @ + - _ = %.');
  });
});

describe('templateError', () => {
  it.each(['{{ x }}', '{% if %}', '{# x #}'])('refuses %s', (text) => {
    expect(templateError(text)).toBe('Ansible would read this as a template.');
  });

  it('takes the braces of a query', () => {
    expect(templateError('{host="c001"}')).toBeNull();
  });
});

describe('takeBackText', () => {
  const KEPT =
    ' The hosts it stopped keep their error and their drain, until you acknowledge and resume them.';
  const a = { group: 'fn_a', args: '/ 90' };
  const b = { group: 'fn_b', args: '/ 95' };
  const c = { group: 'fn_c', args: '' };

  it.each<[Parameters<typeof takeBackText>[0], string]>([
    [
      { replaced: [], added: true, newGroup: false },
      'To take it back: remove these lines and apply the role again.',
    ],
    [
      { replaced: [a], added: false, newGroup: false },
      'To take it back: put / 90 back and apply the role again.',
    ],
    [
      { replaced: [c], added: false, newGroup: false },
      'To take it back: take the arguments out again and apply the role again.',
    ],
    [
      { replaced: [a, b], added: false, newGroup: false },
      'To take it back: put / 90 back in fn_a and / 95 in fn_b, and apply the role again.',
    ],
    [
      { replaced: [a, b], added: true, newGroup: false },
      'To take it back: put / 90 back in fn_a and / 95 in fn_b, remove the other lines, and apply the role again.',
    ],
    [
      { replaced: [a], added: true, newGroup: false },
      'To take it back: put / 90 back in fn_a, remove the other lines, and apply the role again.',
    ],
    [
      { replaced: [a, b, c], added: false, newGroup: false },
      'To take it back: put / 90 back in fn_a, / 95 in fn_b and no arguments in fn_c, and apply the role again.',
    ],
  ])('says how to undo %j', (change, text) => {
    expect(takeBackText(change)).toBe(text + KEPT);
  });

  it('leaves both ways open when BBUI cannot see what the groups set', () => {
    expect(takeBackText({ replaced: [], added: null, newGroup: false })).toBe(
      `To take it back: remove these lines, or put back the line you replaced, and apply the role again.${KEPT}`
    );
  });

  it('adds the group to remove when it was made for this', () => {
    expect(takeBackText({ replaced: [], added: true, newGroup: true })).toBe(
      `To take it back: remove these lines and apply the role again.${KEPT} Remove the group from cluster/groups too.`
    );
  });
});

describe('queryOfArgs', () => {
  it.each([
    ['max by (host) (x{a="b"})', 'above', 95],
    ["x{a='b'} or 'c'", 'below', -0.5],
  ] as const)('reads back what the panel writes: %s', (query, side, threshold) => {
    expect(queryOfArgs(`${quoteArg(query)} ${side} ${threshold}`)).toEqual({
      query,
      side,
      threshold,
    });
  });

  it.each(['', 'x above 1', "'x' over 1", "'x' above", "'x' above 1 2", "'x' above high"])(
    'gives nothing for %j',
    (args) => expect(queryOfArgs(args)).toBeNull()
  );
});
