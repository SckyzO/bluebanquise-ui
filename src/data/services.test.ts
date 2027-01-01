import { describe, expect, it } from 'vitest';
import { makeSnapshot, NOW } from '../pages/operations/fixtures/ops';
import { readsAt } from './fixtures/snapshot';
import type { ReadFailure, ReadId, ReadState, Snapshot, SourceId, SourceTile } from './model';
import { absenceOf, servicesOf, type Reader } from './services';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const OPERATOR: Reader = { canRead: true, hasLoki: true };
const VIEWER: Reader = { canRead: false, hasLoki: true };

const failure = (over: Partial<ReadFailure> = {}): ReadFailure => ({
  kind: 'down',
  message: 'It does not answer.',
  since: NOW - 40 * SECOND,
  count: 2,
  refusedLogin: false,
  ...over,
});

/** A site with the reads and the tiles given. */
function site(
  reads: Partial<Record<ReadId, ReadState>> = {},
  tiles: Partial<Record<SourceId, Partial<SourceTile>>> = {}
): Snapshot {
  const base = makeSnapshot();
  const sources = { ...base.sources };
  for (const [id, tile] of Object.entries(tiles) as [SourceId, Partial<SourceTile>][]) {
    sources[id] = { ...sources[id], refresh: 30, ...tile };
  }
  return { ...base, sources, reads: { ...base.reads, ...reads } };
}
const stateOf = (s: Snapshot, id: SourceId) =>
  servicesOf(s, OPERATOR).find((service) => service.id === id)!.state;
const idsOf = (s: Snapshot, reader: Reader) => servicesOf(s, reader).map(({ id }) => id);

const ALL: SourceId[] = ['supervision', 'operation', 'slurm', 'alertmanager', 'prometheus', 'loki'];

describe('the services counted', () => {
  it('are the six, all well while they answer', () => {
    const services = servicesOf(site(), OPERATOR);
    expect(services.map(({ id }) => id)).toEqual(ALL);
    for (const service of services) {
      expect(service).toMatchObject({ state: 'ok', since: NOW, why: null });
    }
  });

  it('are five for a viewer, and on a site without Loki', () => {
    const five = ALL.slice(0, 5);
    expect(idsOf(site(), VIEWER)).toEqual(five);
    expect(absenceOf('loki', site(), VIEWER)).toBe('For operators only');
    for (const canRead of [true, false]) {
      const reader = { canRead, hasLoki: false };
      expect(idsOf(site(), reader)).toEqual(five);
      expect(absenceOf('loki', site(), reader)).toBe('Not configured on this site');
    }
  });

  it('leave out a pack that is not installed', () => {
    const slurm = { asOf: 0, failure: failure({ kind: 'absent' }) };
    const without = site({}, { slurm });
    expect(idsOf(without, OPERATOR)).toEqual(ALL.filter((id) => id !== 'slurm'));
    expect(absenceOf('slurm', without, OPERATOR)).toBe('Not installed on this site');
    expect(absenceOf('operation', without, OPERATOR)).toBeNull();
  });
});

describe('the state of a service', () => {
  it('is waiting before its first answer, one failure included', () => {
    const none = { ...site(), reads: readsAt(null) };
    for (const id of ['alertmanager', 'prometheus', 'loki'] as const) {
      expect(stateOf(none, id)).toBe('waiting');
    }
    const never = { asOf: 0, refresh: null };
    const packs = { supervision: never, operation: never, slurm: never };
    const { reads } = none;
    for (const id of ALL) expect(stateOf(site(reads, packs), id)).toBe('waiting');
    const once: ReadState = { asOf: null, failure: failure({ count: 1 }) };
    expect(stateOf(site({ pending: once }), 'prometheus')).toBe('waiting');
    expect(stateOf(site({ pending: { asOf: null, failure: failure() } }), 'prometheus')).toBe(
      'down'
    );
  });

  it('is waiting for a Slurm pack that answers with no node yet', () => {
    expect(stateOf(site({ slurmSummary: { asOf: null, failure: null } }), 'slurm')).toBe('waiting');
  });

  it('is down with the reason, since the failure and with what it costs', () => {
    const s = site({ pending: { asOf: NOW - MINUTE, failure: failure() } });
    expect(servicesOf(s, OPERATOR)[4]).toEqual({
      id: 'prometheus',
      name: 'Prometheus',
      state: 'down',
      since: NOW - 40 * SECOND,
      lost: 'No charts, no CPU and GPU numbers, and no new alert can fire.',
      why: 'It does not answer.',
    });
  });

  it('is not changed by one missed read', () => {
    const missed = { asOf: NOW - 25 * SECOND, failure: failure({ count: 1, since: NOW - 25_000 }) };
    for (const read of ['pending', 'alerts', 'audit', 'operationSummary'] as const) {
      expect(servicesOf(site({ [read]: missed }), OPERATOR).map(({ state }) => state)).toEqual(
        ALL.map(() => 'ok')
      );
    }
  });

  it('is waiting while BBUI itself does not answer, with the time of its last answer', () => {
    const lost = failure({ toolSince: null });
    const bbui = { since: NOW - 5 * MINUTE, failedAt: NOW, onlyErrors: false };
    const reads = {
      pending: { asOf: NOW - 5 * MINUTE, failure: lost },
      // Down for long before.
      alerts: { asOf: NOW - 60 * MINUTE, failure: lost },
    };
    const services = servicesOf({ ...site(reads), bbui }, OPERATOR);
    expect(services.map(({ id }) => id)).toEqual(ALL);
    expect(services.every(({ state, why }) => state === 'waiting' && why === null)).toBe(true);
    expect(services[4]!.since).toBe(NOW - 5 * MINUTE);
    expect(services[3]!.since).toBe(NOW - 60 * MINUTE);
  });

  it('of a pack has the time of its last answer then, not that of its data, unless it was old', () => {
    const bbui = { since: NOW - 5 * MINUTE, failedAt: NOW, onlyErrors: false };
    const summary = { asOf: NOW - 5 * MINUTE, failure: failure({ toolSince: null }) };
    const sinceOf = (asOf: number) => {
      const s = site({ supervisionSummary: summary }, { supervision: { asOf, refresh: 1800 } });
      return servicesOf({ ...s, bbui }, OPERATOR)[0]!.since;
    };
    expect(sinceOf(NOW - 33 * MINUTE)).toBe(NOW - 5 * MINUTE);
    expect(sinceOf(NOW - 300 * MINUTE)).toBe(NOW - 300 * MINUTE);
  });

  it('is waiting once BBUI is back, until each of its reads is asked', () => {
    const unsure = failure({ toolSince: null, unsure: true });
    const at = (reads: Partial<Record<ReadId, ReadState>>) => stateOf(site(reads), 'alertmanager');
    expect(at({ alerts: { asOf: NOW - 5 * MINUTE, failure: unsure } })).toBe('waiting');
    expect(at({ silences: { asOf: NOW - 5 * MINUTE, failure: unsure } })).toBe('waiting');
    const down = { asOf: NOW - 5 * MINUTE, failure: failure({ toolSince: NOW - MINUTE }) };
    expect(at({ alerts: down, silences: { asOf: NOW, failure: unsure } })).toBe('down');
    // Not old either, though nobody asked for long.
    const long = { asOf: NOW - 60 * MINUTE, failure: unsure };
    const s = site({ pending: long }, { prometheus: { refresh: 15 } });
    expect(stateOf(s, 'prometheus')).toBe('waiting');
  });

  describe('of a pack', () => {
    /** Data `ms` old when the pack gave it, `ago` ms ago. */
    const given = (ms: number, ago = 0, failed: ReadFailure | null = null, refresh = 30) =>
      site(
        { operationSummary: { asOf: NOW - ago, failure: failed } },
        { operation: { asOf: NOW - ago - ms, refresh } }
      );

    it('is old when it gives data past three of its refresh periods', () => {
      expect(stateOf(given(90 * SECOND), 'operation')).toBe('ok');
      expect(stateOf(given(90 * SECOND + 1), 'operation')).toBe('old');
      expect(servicesOf(given(9 * MINUTE), OPERATOR)[1]).toMatchObject({ since: NOW - 9 * MINUTE });
    });

    it('is not old between two reads, by one missed read, or after a time when nobody asked', () => {
      // A pack that refreshes every 10 s, read every 30.
      expect(stateOf(given(9 * SECOND, 29 * SECOND, null, 10), 'operation')).toBe('ok');
      const once = failure({ count: 1, since: NOW - 30 * SECOND });
      expect(stateOf(given(29 * SECOND, 64 * SECOND, once), 'operation')).toBe('ok');
      expect(stateOf(given(20 * SECOND, 10 * MINUTE), 'operation')).toBe('ok');
    });
  });

  describe('of a tool, back after ten minutes', () => {
    const before = NOW - 10 * MINUTE;
    const refresh = { prometheus: { refresh: 15 } };
    const at = (failed: ReadFailure | null) =>
      stateOf(site({ pending: { asOf: before, failure: failed } }, refresh), 'prometheus');

    it('is well until a question asked since has ended', () => {
      expect(at(null)).toBe('ok');
      // Missed before the tab was hidden.
      expect(at(failure({ count: 1, since: before }))).toBe('ok');
    });

    it('is old once that question has failed, then down at the next', () => {
      expect(at(failure({ count: 1, since: NOW - SECOND }))).toBe('old');
      expect(at(failure({ count: 2, since: NOW - SECOND }))).toBe('down');
    });

    it('goes by each of its two reads', () => {
      const silences = { asOf: before, failure: failure({ count: 1, since: NOW - SECOND }) };
      // By the age of the one that is old: the alerts have just come.
      expect(servicesOf(site({ silences }), OPERATOR)[3]).toMatchObject({
        state: 'old',
        since: before,
      });
    });
  });
});
