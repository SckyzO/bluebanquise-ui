import { describe, expect, it } from 'vitest';
import { compare, parseSeries } from './compare.ts';
import type { Seen } from './seen.ts';

const seen = (body: unknown, more: Partial<Seen> = {}): Seen => ({
  case: 'healthy/host',
  part: 'answer',
  host: 'c001',
  status: 200,
  headers: {},
  body,
  ...more,
});
/** `path real | lab` of each difference. */
const diff = (real: Partial<Seen>, lab: Partial<Seen>) =>
  compare(seen(undefined, real), seen(undefined, lab)).map((d) => `${d.path} ${d.real} | ${d.lab}`);

describe('compare', () => {
  it('finds nothing between two hosts in the same situation', () => {
    expect(
      diff(
        {
          host: 'c001',
          body: { summary: { host: 'c001', state: 'ok', last_probe: '2026-12-23T04:14:49+00:00' } },
        },
        {
          host: 'c017',
          body: { summary: { host: 'c017', state: 'ok', last_probe: '2026-12-23T04:20:01+00:00' } },
        }
      )
    ).toEqual([]);
  });
  it('compares by value what the inventory gives a host', () => {
    const entry = (group: string, groups: string[]) => ({
      body: { hosts: [{ host: 'c001', group, groups }], sorted: true },
    });
    expect(diff(entry('fn_compute', ['fn_compute']), entry('none', ['fn_compute']))).toEqual([
      'body.hosts.<host>.group "fn_compute" | "none"',
    ]);
    expect(
      diff(
        entry('fn_compute', ['fn_compute', 'rack_r01']),
        entry('fn_compute', ['fn_compute', 'rack_r02'])
      )
    ).toEqual(['body.hosts.<host>.groups.1 "rack_r01" | "rack_r02"']);
    expect(
      diff(entry('fn_compute', ['fn_compute', 'rack_r01']), entry('fn_compute', ['fn_compute']))
    ).toEqual(['body.hosts.<host>.groups.1 "rack_r01" | missing']);
    const port = (ip4: string, network: string, sorted: boolean) => ({
      body: { network_interfaces: [{ interface: 'eno1', ip4, network }], sorted },
    });
    expect(diff(port('10.0.0.1', 'net-ib', true), port('10.0.0.2', 'net-admin', false))).toEqual([
      'body.network_interfaces.0.ip4 "10.0.0.1" | "10.0.0.2"',
      'body.network_interfaces.0.network "net-ib" | "net-admin"',
      'body.sorted true | false',
    ]);
  });
  it('tells null, missing and empty apart', () => {
    expect(diff({ body: { args: null } }, { body: { args: '' } })).toEqual([
      'body.args null | empty string',
    ]);
    expect(diff({ body: {} }, { body: { args: null } })).toEqual(['body.args missing | null']);
  });
  it('tells a number from the same number as text', () => {
    expect(diff({ body: { args: 85 } }, { body: { args: '85' } })).toEqual([
      'body.args number | string',
    ]);
  });
  it('compares the format of a time, not the time', () => {
    expect(
      diff(
        { body: { finished: '2026-12-23T04:14:49+00:00' } },
        { body: { finished: '2026-12-23T04:14:48.380Z' } }
      )
    ).toEqual(['body.finished ISO time with an offset | ISO time with Z']);
  });
  it('compares what the case controls by value', () => {
    expect(
      diff({ body: { latched: true, exit_code: 2 } }, { body: { latched: false, exit_code: 1 } })
    ).toEqual(['body.exit_code 2 | 1', 'body.latched true | false']);
  });
  it('gives an object missing on one side as one difference', () => {
    expect(
      diff(
        { body: { probes: { probes: {} } } },
        { body: { probes: { probes: { ssh: { error: false, stdout: '' } } } } }
      )
    ).toEqual(['body.probes.probes.ssh missing | object']);
  });
  it('reads a message without its host, job and time, and keeps its other numbers', () => {
    const error = (host: string, time: string, max: number) => ({
      host,
      body: { error: `${host} is already in maintenance (since ${time}, by jdoe), at most ${max}` },
    });
    expect(
      diff(
        error('c001', '2026-12-23T04:14:55+00:00', 1000),
        error('c017', '2026-12-23T04:20:50+00:00', 1000)
      )
    ).toEqual([]);
    expect(
      diff(
        error('c001', '2026-12-23T04:14:55+00:00', 1000),
        error('c001', '2026-12-23T04:14:55+00:00', 500)
      )
    ).toHaveLength(1);
  });
  it('looks only at the host of the case in a list and in a map of hosts', () => {
    const list = (host: string, others: string[]) => ({
      host,
      body: {
        counts: { ok: others.length },
        hosts: [host, ...others].map((h) => ({ host: h, latched: h !== host })),
      },
    });
    expect(diff(list('c001', ['c002']), list('c017', ['c001', 'c002', 'c003']))).toEqual([]);
    const map = (host: string, state: string) => ({
      host,
      body: { hosts: { [host]: { state }, io07: { state: 'error' } } },
    });
    expect(diff(map('c001', 'ok'), map('c017', 'error'))).toEqual([
      'body.hosts.<host>.state "ok" | "error"',
    ]);
  });
  it('tells a list of hosts from a map of them', () => {
    const list = { body: { hosts: [{ host: 'c001', state: 'ok' }] } };
    const map = { body: { hosts: { c001: { host: 'c001', state: 'ok' } } } };
    expect(diff(map, list)).toEqual(['body.hosts object | list']);
    expect(diff(list, map)).toEqual(['body.hosts list | object']);
  });
  it('compares the result of the host of the case, and no other', () => {
    const job = (host: string, detail: string, ok = false) => ({
      host,
      part: 'job' as const,
      body: { hosts: host, results: { [host]: { ok, detail }, g001: { ok: true, detail: host } } },
    });
    const mute = 'could not discover Redfish system';
    expect(diff(job('c002', mute), job('c330', mute))).toEqual([]);
    expect(diff(job('c002', mute), job('c330', 'no answer', true))).toEqual([
      `body.results.<host>.detail "${mute}" | "no answer"`,
      'body.results.<host>.ok false | true',
    ]);
    expect(diff(job('c002', mute), { ...job('c330', mute), body: { hosts: 'c330' } })).toEqual([
      'body.results object | missing',
    ]);
  });
  it('compares what a power job is asked, a power state and the reset of a console by value', () => {
    expect(
      diff(
        { body: { parameter: 'on', power: 'on' } },
        { body: { parameter: 'reset', power: 'off' } }
      )
    ).toEqual(['body.parameter "on" | "reset"', 'body.power "on" | "off"']);
    const console = (reset: boolean) => ({ body: { inode: 1, offset: 20, reset, text: 'a' } });
    expect(diff(console(true), console(false))).toEqual(['body.reset true | false']);
  });
  it("compares a node's Slurm state, and whether it is drained, by value", () => {
    expect(
      diff(
        { body: { hosts: { c001: { slurm_state: 'draining', drained: false } } } },
        { body: { hosts: { c001: { slurm_state: 'drained', drained: true } } } }
      )
    ).toEqual([
      'body.hosts.<host>.drained false | true',
      'body.hosts.<host>.slurm_state "draining" | "drained"',
    ]);
  });
  it('compares Allow as a set, Location by its path, and not the text of a page', () => {
    expect(
      diff({ headers: { allow: 'POST, OPTIONS' } }, { headers: { allow: 'OPTIONS, POST' } })
    ).toEqual([]);
    expect(
      diff(
        { headers: { location: 'http://packs/webui/supervision/' } },
        { headers: { location: 'http://apache/webui/supervision/' } }
      )
    ).toEqual([]);
    const page = (text: string) => ({
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: text,
    });
    expect(diff(page('<p>a</p>'), page('<p>b</p>'))).toEqual([]);
  });
  it('compares the status, the other headers and the series by value', () => {
    expect(diff({ status: 200 }, { status: 405 })).toEqual(['status 200 | 405']);
    expect(
      diff(
        { headers: { 'content-type': 'text/html' } },
        { headers: { 'content-type': 'application/json' } }
      )
    ).toEqual(['headers.content-type "text/html" | "application/json"']);
    const series = (value: string) => ({
      part: 'series' as const,
      body: { 'x_latched{host="<host>"}': value },
    });
    expect(diff(series('1'), series('0'))).toEqual(['body.x_latched{host="<host>"} "1" | "0"']);
  });
  it('walks maintenance when it is an object', () => {
    const m = (since: string) => ({
      body: { maintenance: { active: true, since, by: 'jdoe', reason: 'why' } },
    });
    expect(diff(m('2026-12-23T04:14:55+00:00'), m('2026-12-23T05:00:00+00:00'))).toEqual([]);
  });
  it('gives an event more on one side', () => {
    const events = (...kinds: string[]) => ({
      part: 'events' as const,
      status: undefined,
      body: kinds.map((kind) => ({ kind })),
    });
    expect(diff(events('Error'), events('Error', 'Action'))).toEqual([
      'body.1 missing | Action event',
    ]);
  });
});

it('reads the series of one host', () => {
  const text = [
    '# HELP x_probe_ok h',
    'x_probe_ok{host="c001",probe="ssh"} 1',
    'x_probe_ok{host="c0010",probe="ssh"} 0',
    'x_last_probe{host="c001"} 1797999289',
  ].join('\n');
  expect(parseSeries(text, 'c001')).toEqual({
    'x_probe_ok{host="<host>",probe="ssh"}': '1',
    'x_last_probe{host="<host>"}': 'number',
  });
});
