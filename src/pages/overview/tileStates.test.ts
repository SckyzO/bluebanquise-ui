import { describe, expect, it } from 'vitest';
import type { Alert, ReadFailure, Snapshot } from '../../data/model';
import { HOUR } from '../../data/validate';
import { makeAlert, makeHost, makeSnapshot, NOW } from '../operations/fixtures/ops';
import {
  alertsState,
  areAlertsSure,
  areIssuesSure,
  computeState,
  hasEveryAlert,
  infrastructureState,
  isComputeSure,
  isInfrastructureSure,
  issuesState,
} from './tileStates';

const fires = (...severities: Alert['severity'][]) =>
  severities.map((severity) => makeAlert({ name: 'A', host: 'c001', severity }));

describe('the state of a tile', () => {
  it.each([
    [0, 'success'],
    [1, 'warning'],
    [40, 'warning'],
  ])('of the issues, with %i that nobody is on: %s, never red', (count, state) => {
    expect(issuesState(count, true)).toBe(state);
  });

  it('of the issues stays orange when a source is missing, and is never green then', () => {
    expect(issuesState(3, false)).toBe('warning');
    expect(issuesState(0, false)).toBeNull();
    expect(issuesState(null, true)).toBeNull();
  });

  it.each([
    ['a critical one, whatever the others', fires('info', 'warning', 'critical'), 'danger'],
    ['a warning and no critical', fires('info', 'warning'), 'warning'],
    ['info alone', fires('info', 'info'), 'success'],
    ['none', [], 'success'],
  ])('of the alerts, with %s', (_, firing, state) => {
    expect(alertsState(firing, true, true)).toBe(state);
    expect(alertsState(firing, false, true)).toBeNull();
    // Those that are there keep their color when others may be missing: only green needs them all.
    expect(alertsState(firing, true, false)).toBe(state === 'success' ? null : state);
  });

  it.each([
    ['red by the rule of the site', { red: true, error: 1, unknown: 0 }, 'danger'],
    ['an error that is not enough for it', { red: false, error: 1, unknown: 0 }, 'warning'],
    ['a host in an unknown state', { red: false, error: 0, unknown: 1 }, 'warning'],
    ['none of these, maintenances included', { red: false, error: 0, unknown: 0 }, 'success'],
  ])('of the infrastructure, with %s', (_, counts, state) => {
    expect(infrastructureState({ total: 40, ...counts }, true)).toBe(state);
    expect(infrastructureState({ total: 40, ...counts }, false)).toBeNull();
  });

  it.each([
    ['red by the rule of the site', { red: true, down: 32 }, 'danger'],
    ['a node down', { red: false, down: 1 }, 'warning'],
    ['none down, drained nodes included', { red: false, down: 0 }, 'success'],
  ])('of the compute nodes, with %s', (_, counts, state) => {
    expect(computeState({ total: 448, ...counts }, true)).toBe(state);
    expect(computeState({ total: 448, ...counts }, false)).toBeNull();
  });

  it('is none where there is nothing to count', () => {
    expect(infrastructureState({ total: 0, red: false, error: 0, unknown: 0 }, true)).toBeNull();
    expect(computeState({ total: 0, red: false, down: 0 }, true)).toBeNull();
  });
});

describe('a number is sure', () => {
  const failure = (over: Partial<ReadFailure> = {}): ReadFailure => ({
    kind: 'down',
    message: '',
    since: NOW,
    count: 2,
    refusedLogin: false,
    ...over,
  });
  const base = makeSnapshot();
  /** A snapshot where each of these reads failed after an answer. */
  const failing = (
    ids: (keyof Snapshot['reads'])[],
    over: Partial<ReadFailure> = {}
  ): Snapshot => ({
    ...base,
    reads: {
      ...base.reads,
      ...Object.fromEntries(ids.map((id) => [id, { asOf: NOW, failure: failure(over) }])),
    },
  });
  const CHECKS = {
    issues: areIssuesSure,
    alerts: areAlertsSure,
    'every alert': hasEveryAlert,
    infrastructure: isInfrastructureSure,
    compute: isComputeSure,
  };
  const unsure = (s: Snapshot) =>
    Object.entries(CHECKS).flatMap(([tile, isSure]) => (isSure(s) ? [] : [tile]));

  it('while its reads answer', () => {
    expect(unsure(base)).toEqual([]);
  });

  it.each([
    ['alerts', ['issues', 'alerts']],
    ['silences', []],
    ['pending', ['issues', 'every alert']],
    ['inventory', ['issues', 'infrastructure', 'compute']],
    ['supervisionSummary', ['issues', 'infrastructure']],
    ['supervisionHosts', ['issues']],
    ['operationSummary', ['infrastructure']],
    ['slurmSummary', ['issues', 'infrastructure', 'compute']],
    ['slurmHosts', ['issues']],
    ['board', ['issues']],
  ] as const)('but not once %s fails, for %j', (id, tiles) => {
    expect(unsure(failing([id]))).toEqual(tiles);
    // One answer missed is an accident.
    expect(unsure(failing([id], { count: 1 }))).toEqual([]);
    expect(unsure(failing([id], { count: 1, kind: 'refused' }))).toEqual(tiles);
  });

  it('without Supervision for the compute nodes, unless Slurm no longer hears one', () => {
    const silent = failing(['supervisionSummary']);
    expect(isComputeSure(silent)).toBe(true);
    const hosts = [makeHost('c001', { slurm: 'drain', notResponding: true })];
    expect(isComputeSure({ ...silent, hosts })).toBe(false);
  });

  it('but not for the compute nodes with old data of Supervision, when Slurm no longer hears one', () => {
    const supervision = { ...base.sources.supervision, asOf: NOW - HOUR, judgedAt: NOW };
    const old = { ...base, sources: { ...base.sources, supervision } };
    expect(isComputeSure(old)).toBe(true);
    const hosts = [makeHost('c001', { slurm: 'drain', notResponding: true })];
    expect(isComputeSure({ ...old, hosts })).toBe(false);
  });

  it('but not of every alert while one that fires never reached Alertmanager', () => {
    const unreached = [{ name: 'NodeDown', host: 'c001' }];
    expect(unsure({ ...base, unreached })).toEqual(['issues', 'every alert']);
  });

  it('before Prometheus is asked, which is no failure', () => {
    const pending = { asOf: null, failure: null };
    expect(unsure({ ...base, reads: { ...base.reads, pending } })).toEqual([]);
  });

  it('but not for the infrastructure before Operation has answered', () => {
    const waiting = (failure: ReadFailure | null): Snapshot => ({
      ...base,
      reads: { ...base.reads, operationSummary: { asOf: null, failure } },
    });
    expect(unsure(waiting(null))).toEqual(['infrastructure']);
    expect(unsure(waiting(failure({ count: 1 })))).toEqual(['infrastructure']);
  });

  it('on a site that does not have the pack', () => {
    const absent = failure({ kind: 'absent' });
    const s = failing(['operationSummary', 'slurmSummary', 'slurmHosts'], { kind: 'absent' });
    const none = { ...base.sources.slurm, asOf: 0, refresh: null, failure: absent };
    const sources = { ...base.sources, operation: none, slurm: none };
    expect(unsure({ ...s, sources })).toEqual([]);
  });

  it('but not while the pack of Slurm cannot read Slurm', () => {
    const slurm = { ...base.sources.slurm, text: 'Slurm not read: timeout' };
    expect(unsure({ ...base, sources: { ...base.sources, slurm } })).toEqual(['issues', 'compute']);
  });
});
