import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type LogsConfig } from '../config';
import { linesOfHost, type LogFilter } from './logQuery';
import {
  auditQuery,
  hostsOfIn,
  logQueries,
  PARTS_MAX,
  selectorText,
  URL_MAX,
  type HostsOf,
} from './logql';

const LOGS = DEFAULT_CONFIG.logs;
const NO_HOST: HostsOf = { group: () => [], rack: () => [] };
const ALL: LogFilter = { host: '', group: '', rack: '', unit: '', levels: [], contains: '' };
const ask = (q: Partial<LogFilter>, logs: LogsConfig = LOGS, hostsOf = NO_HOST) =>
  logQueries({ ...ALL, ...q }, logs, hostsOf);
/** The only query of the filters, which is also the one shown. */
const one = (...args: Parameters<typeof ask>) => {
  const { run, shown, error } = ask(...args);
  expect(run).toEqual([shown]);
  expect(error).toBeNull();
  return run[0]!;
};
const names = (n: number, digits = 4) =>
  Array.from({ length: n }, (_, i) => `c${String(i + 1).padStart(digits, '0')}`);
/** The names that the host matcher of a query lists. */
const hostsIn = (query: string) => /host=~"([^"]*)"/.exec(query)![1]!.split('|');
const urlOf = (query: string) => new URLSearchParams({ query }).toString().length + 300;

describe('logQueries', () => {
  it('asks for every line of the site when nothing is filtered', () => {
    expect(one({})).toBe('{job="syslog"}');
  });

  it('puts every filter in the query, each value in its quotes', () => {
    expect(one({ host: 'c[001-002]', unit: 'sshd', contains: 'a"b\\c', levels: ['error'] })).toBe(
      '{job="syslog", host=~"c001|c002", app="sshd"} |~ "(?i)a\\"b\\\\\\\\c" | level=~"(?i)emergency|emerg|panic|fatal|alert|critical|crit|error|err"'
    );
  });

  it('reads every name of each level picked', () => {
    expect(one({ levels: ['warning', 'info'] })).toBe(
      '{job="syslog"} | level=~"(?i)warning|warn|notice|informational|info|debug|trace"'
    );
  });

  it('names one host exactly', () => {
    expect(one(linesOfHost('c01'))).toBe('{job="syslog", host="c01"}');
  });

  it('matches names typed as prefixes', () => {
    expect(one({ host: 'g04, io' })).toBe('{job="syslog", host=~"g04.*|io.*"}');
    expect(one({ host: 'c.1' })).toBe('{job="syslog", host=~"c\\\\.1.*"}');
  });

  it('leaves out a prefix that another one covers, and one typed twice', () => {
    expect(one({ host: 'io, c01, c0, c01, c012, io' })).toBe('{job="syslog", host=~"io.*|c0.*"}');
  });

  it('runs a list of prefixes whole, and shows four of them', () => {
    const { run, shown, error } = ask({ host: names(10, 2).join(',') });
    expect(run).toEqual([`{job="syslog", host=~"${names(10, 2).join('.*|')}.*"}`]);
    expect(shown).toBe('{job="syslog", host=~"c01.*|c02.*|c03.*|c04.*|…"}');
    expect(error).toBeNull();
  });

  it('cuts a long list of prefixes into queries that fit an address, with no host in two', () => {
    // `c0100` and the 99 after it are covered.
    const { run, shown, error } = ask({ host: [...names(1000), 'c01'].join(', ') });
    expect(run).toHaveLength(2);
    for (const query of run) expect(urlOf(query)).toBeLessThanOrEqual(URL_MAX);
    const asked = run.map((query) => new RegExp(`^(?:${hostsIn(query).join('|')})$`));
    for (const name of names(1000)) {
      expect(asked.filter((pattern) => pattern.test(name))).toHaveLength(1);
    }
    expect(run.flatMap(hostsIn)).toHaveLength(901);
    expect(shown).toBe('{job="syslog", host=~"c0001.*|c0002.*|c0003.*|c0004.*|…"}');
    expect(error).toBeNull();
  });

  it('asks nothing for more prefixes than it can, and says what to do', () => {
    const { run, error } = ask({ host: names(5000).join(',') });
    expect(run).toEqual([]);
    expect(error).toEqual({
      title: 'Too many prefixes',
      text: 'This filter has 5000 prefixes, more than BBUI asks Loki for at once. Use fewer, or shorter ones, such as c0.',
    });
  });

  it('runs a node set whole, and shows four of its names', () => {
    const { run, shown, error } = ask({ host: 'c[01-10]' });
    expect(run).toEqual([`{job="syslog", host=~"${names(10, 2).join('|')}"}`]);
    expect(shown).toBe('{job="syslog", host=~"c01|c02|c03|c04|…"}');
    expect(error).toBeNull();
  });

  it('asks nothing for a node set that does not parse, and shows it', () => {
    expect(ask({ host: 'c[001-' })).toEqual({
      run: [],
      shown: '{job="syslog", host=~"c[001-"}',
      error: null,
    });
  });

  it('cuts a long node set into queries that fit an address, with every name once', () => {
    const { run, shown, error } = ask({ host: 'c[0001-1000]' });
    expect(run).toHaveLength(2);
    for (const query of run) expect(urlOf(query)).toBeLessThanOrEqual(URL_MAX);
    expect(run.flatMap(hostsIn)).toEqual(names(1000));
    expect(shown).toBe('{job="syslog", host=~"c0001|c0002|c0003|c0004|…"}');
    expect(error).toBeNull();
  });

  it('leaves room for the other filters in each query', () => {
    const { run } = ask({ host: 'c[0001-1000]', contains: '"'.repeat(300), unit: 'sshd' });
    for (const query of run) expect(urlOf(query)).toBeLessThanOrEqual(URL_MAX);
    expect(run.flatMap(hostsIn)).toEqual(names(1000));
  });

  it('asks nothing for more hosts than it can, and says what to do', () => {
    expect(ask({ host: 'c[0001-2800]' }).run).toHaveLength(PARTS_MAX);
    const { run, error } = ask({ host: 'c[0001-5000]' });
    expect(run).toEqual([]);
    expect(error).toEqual({
      title: 'Too many hosts',
      text: 'This filter names 5000 hosts, more than BBUI asks Loki for at once. Use a prefix, such as c0.',
    });
  });

  describe('of a rack', () => {
    const labelled: LogsConfig = { ...LOGS, labels: { ...LOGS.labels, group: 'fn' } };
    const rackOf = (rack: string | null, group: string, hosts: string[]) =>
      hosts.map((name) => ({ name, group, rack }));
    const r05 = Array.from({ length: 32 }, (_, i) => `c${129 + i}`);
    const hostsOf = hostsOfIn([
      ...rackOf('r05', 'fn_compute', r05),
      ...rackOf('g01', 'fn_gpu', ['g001', 'g002']),
      // Two groups in one rack.
      ...rackOf('m01', 'fn_storage', ['io1']),
      ...rackOf('m01', 'fn_login', ['login1']),
      ...rackOf(null, 'fn_storage', ['io9']),
    ]);
    const nothing = { run: [], shown: null, error: null };

    it.each([
      ['no label for the group', LOGS],
      ['a label for the group', labelled],
    ])('names its hosts on a site with %s', (_, logs) => {
      expect(ask({ rack: 'r05' }, logs, hostsOf).run).toEqual([
        `{job="syslog", host=~"${r05.join('|')}"}`,
      ]);
    });

    it('uses the label of the site for the host', () => {
      const node = { ...LOGS, labels: { ...LOGS.labels, host: 'node' } };
      expect(one({ rack: 'g01' }, node, hostsOf)).toBe('{job="syslog", node=~"g001|g002"}');
    });

    it('goes with the label of the group, and names the whole rack', () => {
      expect(one({ rack: 'm01', group: 'fn_login' }, labelled, hostsOf)).toBe(
        '{job="syslog", fn="fn_login", host=~"io1|login1"}'
      );
    });

    it('names its hosts of the group where no label says it', () => {
      expect(one({ rack: 'm01', group: 'fn_login' }, LOGS, hostsOf)).toBe(
        '{job="syslog", host=~"login1"}'
      );
    });

    it('names those of the host filter alone', () => {
      expect(ask({ rack: 'r05', host: 'c13' }, LOGS, hostsOf).run).toEqual([
        `{job="syslog", host=~"${r05.filter((name) => name.startsWith('c13')).join('|')}"}`,
      ]);
      expect(one({ rack: 'r05', host: 'c[128-130]' }, LOGS, hostsOf)).toBe(
        '{job="syslog", host=~"c129|c130"}'
      );
    });

    // `host=~""` would give the lines with no host.
    it.each([
      ['a rack that nobody has', { rack: 'r99' }],
      ['a rack and a group that share no host', { rack: 'r05', group: 'fn_gpu' }],
      ['a rack with none of the hosts of the filter', { rack: 'r05', host: 'g0' }],
    ])('asks nothing for %s', (_, q) => {
      expect(ask(q, LOGS, hostsOf)).toEqual(nothing);
      expect(ask(q, labelled, hostsOf)).toEqual(nothing);
    });

    it('takes a name of a rack and of a host with signs as they are', () => {
      const odd = hostsOfIn(rackOf('r"0\\.*|5', 'fn_compute', ['c.1', 'c+2']));
      expect(one({ rack: 'r"0\\.*|5' }, LOGS, odd)).toBe('{job="syslog", host=~"c\\\\.1|c\\\\+2"}');
      expect(ask({ rack: 'r"0' }, LOGS, odd)).toEqual(nothing);
    });

    it('cuts a long one as it does a group, and says what to do past that', () => {
      const long = (n: number) => hostsOfIn(rackOf('r1', 'fn_compute', names(n)));
      const { run } = ask({ rack: 'r1' }, LOGS, long(1000));
      expect(run).toHaveLength(2);
      for (const query of run) expect(urlOf(query)).toBeLessThanOrEqual(URL_MAX);
      expect(run.flatMap(hostsIn)).toEqual(names(1000));
      // The label of the group would not make the list of a rack shorter.
      expect(ask({ rack: 'r1' }, LOGS, long(5000)).error?.text).toMatch(
        /Use a prefix, such as c0\.$/
      );
    });
  });

  describe('of a group', () => {
    const hostsOf: HostsOf = {
      ...NO_HOST,
      group: (name) => (name === 'fn_gpu' ? ['g001', 'g002', 'g041'] : []),
    };
    const labelled: LogsConfig = { ...LOGS, labels: { ...LOGS.labels, group: 'fn' } };

    it('uses the label of the site', () => {
      expect(one({ group: 'fn_gpu' }, labelled, hostsOf)).toBe('{job="syslog", fn="fn_gpu"}');
      expect(one({ group: 'fn_gpu', host: 'g04' }, labelled, hostsOf)).toBe(
        '{job="syslog", fn="fn_gpu", host=~"g04.*"}'
      );
    });

    it('names its hosts on a site with no such label, those of the host filter alone', () => {
      expect(one({ group: 'fn_gpu' }, LOGS, hostsOf)).toBe(
        '{job="syslog", host=~"g001|g002|g041"}'
      );
      expect(one({ group: 'fn_gpu', host: 'g04' }, LOGS, hostsOf)).toBe(
        '{job="syslog", host=~"g041"}'
      );
      expect(one({ group: 'fn_gpu', host: 'g[001-002]' }, LOGS, hostsOf)).toBe(
        '{job="syslog", host=~"g001|g002"}'
      );
    });

    // `host=~""` would give the lines with no host.
    it('asks nothing and has no query when it has none of the hosts of the filter', () => {
      const nothing = { run: [], shown: null, error: null };
      expect(ask({ group: 'fn_gpu', host: 'c0' }, LOGS, hostsOf)).toEqual(nothing);
      expect(ask({ group: 'fn_none' }, LOGS, hostsOf)).toEqual(nothing);
    });

    it('says which setting is missing when it has too many hosts', () => {
      const { run, error } = ask({ group: 'fn_compute' }, LOGS, {
        ...NO_HOST,
        group: () => names(5000),
      });
      expect(run).toEqual([]);
      expect(error).toEqual({
        title: 'Too many hosts',
        text: 'This filter names 5000 hosts, more than BBUI asks Loki for at once. Set logs.labels.group, or filter on a prefix.',
      });
    });
  });

  it("takes the site's selector and labels", () => {
    const logs: LogsConfig = {
      selector: [
        { name: 'cluster', op: '=', value: 'a"b' },
        { name: 'job', op: '=~', value: 'journal|syslog' },
      ],
      labels: { host: 'nodename', unit: 'service_name', level: 'detected_level', group: null },
      datasource: null,
    };
    expect(one({ host: 'c0', unit: 'sshd', levels: ['warning'] }, logs)).toBe(
      '{cluster="a\\"b", job=~"journal|syslog", nodename=~"c0.*", service_name="sshd"} | detected_level=~"(?i)warning|warn"'
    );
    expect(selectorText(logs)).toBe('{cluster="a\\"b", job=~"journal|syslog"}');
    expect(auditQuery(logs)).toBe(
      '{cluster="a\\"b", job=~"journal|syslog", service_name=~"bluebanquise-.*-api"} |= "AUDIT"'
    );
  });

  it('keeps a quote, a backslash and a line feed inside the quotes', () => {
    expect(one({ unit: 'a"b\\c\nd' })).toBe('{job="syslog", app="a\\"b\\\\c\\nd"}');
    expect(one({ contains: 'c[001].log (x)' })).toBe(
      '{job="syslog"} |~ "(?i)c\\\\[001\\\\]\\\\.log \\\\(x\\\\)"'
    );
  });

  it('gives a regex that finds the text it comes from, in any case', () => {
    for (const text of ['c[001].log', 'a+b?', '$HOME ^x', 'say "hi" \\o/', 'x{2}|y']) {
      const literal = /\|~ ("(?:[^"\\]|\\.)*")$/.exec(one({ contains: text }))![1]!;
      const pattern = (JSON.parse(literal) as string).replace(/^\(\?i\)/, '');
      expect(new RegExp(pattern, 'i').test(`>> ${text.toUpperCase()} <<`)).toBe(true);
      expect(new RegExp(pattern, 'i').test(text.slice(1))).toBe(false);
    }
  });
});

describe('auditQuery', () => {
  it("asks for what the packs' API services wrote", () => {
    expect(auditQuery(LOGS)).toBe('{job="syslog", app=~"bluebanquise-.*-api"} |= "AUDIT"');
  });
});
