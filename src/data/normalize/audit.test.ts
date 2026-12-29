import { describe, expect, it } from 'vitest';
import type { LokiQueryResponse } from '../wire';
import { fromAudit as read } from './audit';

const SITE = new Set(['c001', 'c002']);
const fromAudit = (r: LokiQueryResponse) => read(r, SITE);

describe('fromAudit', () => {
  // The line format of lib/webui_auth.py audit(): every value quoted as JSON.
  const line = (
    user: string,
    pack: string,
    action: string,
    hosts: string,
    result: string,
    message: string
  ) =>
    `AUDIT user="${user}" pack="${pack}" action="${action}" hosts="${hosts}" result="${result}" job="" message=${JSON.stringify(message)}`;
  const audit = (lines: [string, string][]): LokiQueryResponse => ({
    status: 'success',
    data: {
      resultType: 'streams',
      result: [{ stream: { app: 'bluebanquise-supervision-api' }, values: lines }],
    },
  });

  it('parses the README example into an AUDIT event', () => {
    const ns = '1794746697000000000';
    const [event] = fromAudit(
      audit([
        [
          ns,
          line(
            'jdoe',
            'supervision',
            'maintenance.start',
            'c001',
            'ok',
            'c001 is now in maintenance (DIMM swap)'
          ),
        ],
      ])
    );
    expect(event).toMatchObject({
      ts: 1_794_746_697_000,
      host: 'c001',
      src: 'supervision',
      kind: 'AUDIT',
      user: 'jdoe',
      text: 'maintenance.start: c001 is now in maintenance (DIMM swap)',
      audit: { action: 'maintenance.start', accepted: true, hosts: ['c001'] },
    });
  });

  it('has no host for a node set, and says a failed result', () => {
    const [event] = fromAudit(
      audit([['1', line('jdoe', 'operation', 'power.off', 'c[001-002]', 'failed', 'no BMC')]])
    );
    expect(event).toMatchObject({
      host: null,
      src: 'operation',
      text: 'power.off failed: no BMC',
      audit: { action: 'power.off', accepted: false, hosts: ['c001', 'c002'] },
    });
  });

  it('reads the JSON escapes of Python (quotes, non-ASCII) in the message', () => {
    const raw = String.raw`AUDIT user="jdoe" pack="supervision" action="acknowledge" hosts="c001" result="ok" job="" message="say \"hi\" caf\u00e9"`;
    const [event] = fromAudit(audit([['1', raw]]));
    expect(event.text).toBe('acknowledge: say "hi" café');
  });

  it('reads a line that ends with a line feed, as Alloy sends it', () => {
    const text = line('jdoe', 'supervision', 'maintenance.start', 'c001', 'ok', 'DIMM swap');
    const [event] = fromAudit(audit([['1794746697000000000', `${text}\n`]]));
    expect(event).toMatchObject({
      host: 'c001',
      user: 'jdoe',
      text: 'maintenance.start: DIMM swap',
    });
  });

  it('skips a malformed line without throwing, and keeps the others', () => {
    const good = line('jdoe', 'supervision', 'acknowledge', 'c001', 'ok', 'fine');
    const events = fromAudit(
      audit([
        ['1', 'not an audit line'],
        ['2', good.slice(0, 40) + '... (cut)'],
        // \q is not a JSON escape.
        [
          '3',
          String.raw`AUDIT user="jdoe" pack="supervision" action="x\q" hosts="c001" result="ok" job="" message="m"`,
        ],
        ['4', line('jdoe', 'unknown-pack', 'acknowledge', 'c001', 'ok', 'm')],
        ['5', good],
      ])
    );
    expect(events.map((e) => e.text)).toEqual(['acknowledge: fine']);
  });

  it('gives every line a unique id, and newest first', () => {
    const a = line('jdoe', 'supervision', 'acknowledge', 'c001', 'ok', 'same');
    const events = fromAudit(
      audit([
        ['1000000', a],
        ['2000000', a],
      ])
    );
    expect(events.map((e) => e.ts)).toEqual([2, 1]);
    expect(new Set(events.map((e) => e.id)).size).toBe(2);
  });

  // Lines of the real packs, as `make lab-packs` records them.
  it.each([
    ['slurm', 'drain', 'Job d405bbf2-6230-45c3-a4ec-4645d2376199, reason: why', true],
    ['operation', 'power.off', 'Job d405bbf2-6230-45c3-a4ec-4645d2376199', true],
    ['supervision', 'probe', 'Probe requested, job d405bbf2-6230-45c3-a4ec-4645d2376199', true],
    // The id is in what someone typed.
    [
      'supervision',
      'acknowledge',
      'c001 acknowledged (see job d405bbf2-6230-45c3-a4ec-4645d2376199)',
      false,
    ],
    ['slurm', 'drain', 'Job d405bbf2-6230-45c3-a4ec-4645d2376199a', false],
  ])('reads the job of a line of %s, %s', (pack, action, message, has) => {
    const [event] = fromAudit(audit([['1', line('jdoe', pack, action, 'c001', 'ok', message)]]));
    expect(event!.audit).toMatchObject({
      message,
      jobId: has ? 'd405bbf2-6230-45c3-a4ec-4645d2376199' : null,
    });
  });

  // The line comes from outside BBUI: its node set is bounded and checked.
  describe('on a node set that no pack would write', () => {
    const on = (hosts: string) =>
      fromAudit(audit([['1', line('jdoe', 'slurm', 'drain', hosts, 'ok', 'fan')]]))[0]!;

    it.each([
      ['too large', 'c[1-999999]'],
      ['too long', `c[${'001,'.repeat(600)}001]`],
      ['no node set', 'c[001'],
    ])('names no host when it is %s, and stays an event', (_, hosts) => {
      expect(on(hosts)).toMatchObject({ host: null, text: 'drain: fan', audit: { hosts: [] } });
    });

    it('names the hosts the site has, once each', () => {
      expect(on('c[001-900],c001').audit!.hosts).toEqual(['c001', 'c002']);
    });
  });

  it('reads a line that is kept once, until the hosts of the site change', () => {
    const answer = audit([['1', line('jdoe', 'slurm', 'drain', 'c[001-003]', 'ok', 'fan')]]);
    const [first] = fromAudit(answer);
    // The names of the site are a new set at each snapshot.
    expect(read(answer, new Set(SITE))[0]).toBe(first);
    const [later] = read(answer, new Set([...SITE, 'c003']));
    expect(later!.audit!.hosts).toEqual(['c001', 'c002', 'c003']);
  });
});
