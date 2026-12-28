import { describe, expect, it } from 'vitest';
import type { ActionJob } from '../model';
import type { SlurmHosts, SlurmNodeAnswer } from '../wire';
import { drainsOf, fromSlurmHosts, ownReason, reasonTime, slurmNodeOf } from './slurmNodes';

const node = (host: string, reason: string, reason_time: string): SlurmNodeAnswer => ({
  host,
  group: 'fn_compute',
  slurm_state: reason === '' ? 'idle' : 'drained',
  reason,
  reason_time,
  partitions: ['cpu'],
  state: reason === '' ? 'ok' : 'maintenance',
  text: 'x',
  drained: reason !== '',
  as_of: 1_794_746_700,
});
const answer = (hosts: SlurmNodeAnswer[]): SlurmHosts => ({
  hosts,
  counts: { ok: 0, error: 0, maintenance: 0, unknown: 0 },
  cpus: { allocated: 0, idle: 0, other: 0, total: 0 },
  jobs: { running: 0, pending: 0 },
  as_of: 1_794_746_700,
  error: null,
  refresh: 30,
});

describe('reasonTime', () => {
  it("reads the sinfo time in the browser's zone when no zone is set", () => {
    const local = new Date(2026, 11, 11, 14, 5, 33).getTime();
    expect(reasonTime('2026-12-11T14:05:33', null)).toBe(local);
  });

  it.each([
    ['2026-07-01T12:00:00', 'Europe/Paris', '2026-07-01T10:00:00Z'],
    ['2026-12-24T12:00:00', 'Europe/Paris', '2026-12-24T11:00:00Z'],
    ['2026-12-24T12:00:00', 'America/New_York', '2026-12-24T17:00:00Z'],
    ['2026-12-24T12:00:00', 'Etc/UTC', '2026-12-24T12:00:00Z'],
    // One hour after the clocks change: the offset of the time read as UTC is not the one of then.
    ['2026-03-29T03:00:00', 'Europe/Paris', '2026-03-29T01:00:00Z'],
    ['2026-03-08T03:00:00', 'America/New_York', '2026-03-08T07:00:00Z'],
  ])('%s in %s', (text, zone, iso) => {
    expect(reasonTime(text, zone)).toBe(Date.parse(iso));
  });

  it('gives a time for an hour that the clocks skip', () => {
    expect(reasonTime('2026-03-29T02:30:00', 'Europe/Paris')).not.toBeNull();
  });

  it.each(['', 'Unknown', '2026-12-11', '2026-12-11 14:05:33', '2026-13-45T99:00:00x'])(
    'gives null for %j',
    (text) => {
      expect(reasonTime(text, null)).toBeNull();
    }
  );
});

describe('fromSlurmHosts', () => {
  it('gives the reason of each node as Slurm stores it, even when it holds ": "', () => {
    const nodes = fromSlurmHosts(
      answer([
        node('c001', '', ''),
        node('c017', '[supervision] ssh_check_dmesg_errors', '2026-12-11T10:00:00'),
        node('c145', 'Not responding', ''),
      ]),
      'Asia/Tokyo'
    );
    expect(nodes.get('c017')).toMatchObject({
      reason: '[supervision] ssh_check_dmesg_errors',
      reasonAt: Date.parse('2026-12-11T01:00:00Z'),
    });
    expect(nodes.get('c001')).toMatchObject({ reason: '', reasonAt: null });
    expect(nodes.get('c145')).toMatchObject({ reason: 'Not responding', reasonAt: null });
  });

  it('keeps the partitions of each node', () => {
    const nodes = fromSlurmHosts(
      answer([{ ...node('c001', '', ''), partitions: ['cpu', 'debug'] }, node('c002', '', '')]),
      null
    );
    expect(nodes.get('c001')?.partitions).toEqual(['cpu', 'debug']);
    expect(nodes.get('c002')?.partitions).toEqual(['cpu']);
  });
});

// Newest first, as the packs' jobs are.
const job = (over: Partial<ActionJob>): ActionJob => ({
  id: 'j',
  pack: 'slurm',
  action: 'drain',
  hosts: ['c211'],
  by: 'jdoe',
  reason: 'DIMM swap',
  state: 'success',
  started: 1000,
  ended: 2000,
  done: 1,
  results: { c211: { ok: true, detail: 'drained' } },
  ...over,
});

describe('slurmNodeOf', () => {
  const LOST_AT = 90_000;
  const REASON = '[jdoe] DIMM swap';
  const LOST = `${REASON} : Not responding`;
  const read = (text: string, reason: string, actions: ActionJob[] = [job({})]) =>
    slurmNodeOf('c211', text, { reason, reasonAt: LOST_AT }, drainsOf(actions));

  it('keeps a drained node that stops answering drained, with its reason and the time of its drain', () => {
    expect(read(`drained* (not responding): ${LOST}`, LOST)).toEqual({
      slurm: 'drain',
      draining: false,
      notResponding: true,
      slurmReason: REASON,
      slurmReasonAt: 2000,
    });
  });

  it('gives them once the node answers again too: Slurm keeps what it added', () => {
    expect(read(`drained: ${LOST}`, LOST)).toMatchObject({
      slurm: 'drain',
      notResponding: false,
      slurmReason: REASON,
      slurmReasonAt: 2000,
    });
  });

  it("keeps Slurm's own time when it added nothing to the reason, as before 23.11", () => {
    expect(read(`drained* (not responding): ${REASON}`, REASON)).toMatchObject({
      notResponding: true,
      slurmReason: REASON,
      slurmReasonAt: LOST_AT,
    });
  });

  it.each<[string, ActionJob[]]>([
    ['no job', []],
    ['another reason', [job({ reason: 'PSU' })]],
    ['another person', [job({ by: 'alice' })]],
    ['another node', [job({ hosts: ['c212'], results: { c212: { ok: true, detail: '' } } })]],
    ['a drain that failed', [job({ results: { c211: { ok: false, detail: 'no' } } })]],
    ['a drain that runs', [job({ state: 'running', ended: null, results: {} })]],
    ['a resume', [job({ action: 'resume' })]],
    ['another pack', [job({ pack: 'operation' })]],
  ])('gives no time rather than the one of the loss, with %s', (_, actions) => {
    expect(read(`drained* (not responding): ${LOST}`, LOST, actions)).toMatchObject({
      slurmReason: REASON,
      slurmReasonAt: null,
    });
  });

  it('takes the newest of two drains with the same reason', () => {
    const newer = job({ started: 5000, ended: 6000 });
    expect(read(`drained* (not responding): ${LOST}`, LOST, [newer, job({})])).toMatchObject({
      slurmReasonAt: 6000,
    });
  });

  it('gives a node that is down the loss as its reason, not the drain that is over', () => {
    expect(read(`down* (not responding): ${LOST}`, LOST)).toMatchObject({
      slurm: 'down',
      notResponding: false,
      slurmReason: 'Not responding',
      slurmReasonAt: LOST_AT,
    });
  });

  it('gives a host that the summary does not list no state', () => {
    expect(slurmNodeOf('mg1', undefined, undefined, drainsOf([]))).toEqual({
      slurm: null,
      draining: false,
      notResponding: false,
      slurmReason: '',
      slurmReasonAt: null,
    });
  });
});

describe('ownReason', () => {
  it.each([
    ['[jdoe] DIMM swap : Not responding', '[jdoe] DIMM swap'],
    ['[jdoe] DIMM swap', '[jdoe] DIMM swap'],
    ['[jdoe] BMC : Not responding to ping', '[jdoe] BMC : Not responding to ping'],
    ['Not responding', 'Not responding'],
  ])('%s', (reason, own) => {
    expect(ownReason(reason)).toBe(own);
  });
});
