import { describe, expect, it } from 'vitest';
import type { ClusterEvent, Host, LogbookEntry, PackId, ReadFailure, Removed } from './model';
import { hostFixture, storeUnread, type FixtureName, type WholeInput } from './fixtures/hosts';
import {
  dataAt,
  holdsClaim,
  isStale,
  latchedAt,
  leftProductionAt,
  noFreshData,
  noHostDataText,
  productionOf,
  productionRecord,
  productionSteps,
  RECORD_WINDOW_MS,
  slurmReasonParts,
  staleText,
  type HostInput,
  type StepId,
} from './production';

const of = (name: Parameters<typeof hostFixture>[0], on?: string) =>
  productionOf(hostFixture(name, on));

/** A fixture whose host says what `host` changes, with the fixture's own read times. */
const withHost = (name: Parameters<typeof hostFixture>[0], host: Partial<Host>) => {
  const input = hostFixture(name);
  return { ...input, detail: { ...input.detail, host: { ...input.detail.host, ...host } } };
};

const ABSENT: ReadFailure = {
  kind: 'absent',
  message: 'Supervision is not here.',
  since: 1,
  count: 2,
  refusedLogin: false,
};

/** The same host on a site that does not have these packs. */
const without = (input: WholeInput, ...packs: PackId[]): WholeInput => {
  const sources = { ...input.sources };
  const said = { ...input.detail.host.packs };
  for (const pack of packs) {
    sources[pack] = { ...sources[pack], asOf: 0, failure: ABSENT };
    delete said[pack];
  }
  const host = { ...input.detail.host, packs: said };
  if (packs.includes('slurm')) host.slurm = null;
  return { ...input, sources, detail: { ...input.detail, host } };
};

describe('productionOf', () => {
  it('counts what the Actions menu has an item for', () => {
    expect(of('c017')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('c017-mockup')).toEqual({ state: 'out', toHandle: 3 });
    expect(of('c098')).toEqual({ state: 'out', toHandle: 1 });
    expect(of('g013')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('c211')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('c212')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('io01')).toEqual({ state: 'out', toHandle: 1 });
  });

  it('puts a healthy host in production', () => {
    expect(of('c001')).toEqual({ state: 'in' });
  });

  it('says unknown, and which pack, when a needed pack is stale or never answered', () => {
    expect(of('stale-slurm')).toEqual({ state: 'unknown', pack: 'slurm' });
    expect(of('never-probed')).toEqual({ state: 'unknown', pack: 'supervision' });
  });

  it('says unknown for Slurm when Slurm never answered, never In production', () => {
    expect(of('never-slurm')).toEqual({ state: 'unknown', pack: 'slurm' });
  });

  it('counts nothing for a Supervision that never answered: c017 is out with its drain only', () => {
    expect(of('never-supervision', 'c017')).toEqual({ state: 'out', toHandle: 1 });
  });

  it('keeps an acknowledged host that still fails out of production, with nothing to handle', () => {
    const input = withHost('c001', {
      packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
      latched: false,
    });
    expect(productionOf(input)).toEqual({ state: 'out', toHandle: 0 });
  });

  it('does not count a drain it cannot trust: c017 with stale Slurm is out with 1', () => {
    const input = withHost('c017', {
      packs: { supervision: 'error', operation: 'ok', slurm: 'unknown' },
    });
    expect(productionOf(input)).toEqual({ state: 'out', toHandle: 1 });
  });

  it('ignores Operation and a host that is not a Slurm node', () => {
    const input = withHost('io01', { packs: { supervision: 'ok', operation: 'unknown' } });
    expect(productionOf(input)).toEqual({ state: 'in' });
  });

  it('does not touch a host that is not a Slurm node when Slurm goes silent', () => {
    // Its last summary stays, and turns the nodes it lists unknown.
    expect(of('stale-slurm', 'c001')).toEqual({ state: 'unknown', pack: 'slurm' });
    expect(of('stale-slurm', 'mg1')).toEqual({ state: 'in' });
  });

  it('says unknown, on data that is not old, for a host with no probe checked', () => {
    const input = withHost('c001', {
      packs: { supervision: 'unknown', operation: 'ok', slurm: 'ok' },
      notChecked: ['check_prometheus@node_temperature'],
      noneChecked: true,
    });
    expect(productionOf(input)).toEqual({ state: 'unknown', pack: 'supervision' });
    expect(isStale(input, 'supervision')).toBe(false);
    const since = dataAt(input, 'supervision');
    const text = () => staleText(input.detail, { pack: 'supervision', since }, () => 'x');
    expect(text()).toBe('Node temperature was not checked');
    // Nothing read of the host yet: that is what its page waits for.
    const unread = { ...input.detail, supervision: null };
    expect(staleText(unread, { pack: 'supervision', since: null }, () => 'x')).toBe(
      'No data yet from Supervision'
    );
  });

  it('waits for a Slurm whose summary names no host: nothing tells its nodes apart', () => {
    const input = withHost('mg1', {});
    const { reads } = input;
    const started = { ...reads, slurmSummary: { asOf: null, failure: null } };
    expect(productionOf(input)).toEqual({ state: 'in' });
    expect(productionOf({ ...input, reads: started })).toEqual({ state: 'unknown', pack: 'slurm' });
    expect(dataAt({ ...input, reads: started }, 'slurm')).toBeNull();
  });

  describe('on a site without a pack', () => {
    it('is never stale for want of it', () => {
      for (const pack of ['supervision', 'operation', 'slurm'] as const) {
        expect(isStale(without(hostFixture('c001'), pack), pack)).toBe(false);
      }
    });

    it('asks Supervision alone where there is no Slurm', () => {
      expect(productionOf(without(hostFixture('c001'), 'slurm'))).toEqual({ state: 'in' });
      expect(productionOf(without(hostFixture('never-probed'), 'slurm'))).toEqual({
        state: 'unknown',
        pack: 'supervision',
      });
      expect(productionSteps(without(hostFixture('c017'), 'slurm')).map((s) => s.id)).toEqual([
        'record',
        'probe',
        'ack',
        'endMaint',
      ]);
    });

    it('asks Slurm alone where there is no Supervision', () => {
      expect(productionOf(without(hostFixture('c001'), 'supervision'))).toEqual({ state: 'in' });
      expect(productionOf(without(hostFixture('c098'), 'supervision'))).toEqual({
        state: 'out',
        toHandle: 1,
      });
      expect(productionOf(without(hostFixture('stale-slurm'), 'supervision'))).toEqual({
        state: 'unknown',
        pack: 'slurm',
      });
    });

    it('knows nothing of a host that no pack speaks of', () => {
      const none = { state: 'unknown', pack: null };
      expect(productionOf(without(hostFixture('mg1'), 'supervision'))).toEqual(none);
      expect(productionOf(without(hostFixture('c001'), 'supervision', 'slurm'))).toEqual(none);
    });
  });
});

describe('dataAt', () => {
  const asks = (failure: ReadFailure | null, listed = false) => {
    const input = hostFixture('c001');
    const reads = { ...input.detail.reads, supervision: { asOf: null, failure } };
    const host = listed ? input.detail.host : { ...input.detail.host, packs: {} };
    return dataAt(
      { ...input, detail: { ...input.detail, host, supervision: null, reads } },
      'supervision'
    );
  };

  it('is the last pass, or that there was none, once Supervision has given the host', () => {
    const input = hostFixture('c001');
    expect(dataAt(input, 'supervision')).toBe(input.detail.supervision.lastProbe);
    expect(dataAt(hostFixture('never-probed'), 'supervision')).toBe('neverProbed');
  });

  it('is null until then, and says when the pack does not watch the host', () => {
    expect(asks(null)).toBeNull();
    expect(asks({ ...ABSENT, kind: 'down' })).toBeNull();
    expect(asks(ABSENT)).toBe('notWatched');
    expect(asks(ABSENT, true)).toBeNull();
  });
});

describe('noHostDataText', () => {
  const says = (failure: ReadFailure | null, packs: Host['packs'] = {}) =>
    noHostDataText({ packs }, { asOf: null, failure });

  it('says that nothing came, then why once the failure counts', () => {
    const down: ReadFailure = { ...ABSENT, kind: 'down', message: 'Supervision does not answer.' };
    expect(says(null)).toBe('No data yet from Supervision');
    expect(says({ ...down, count: 1 })).toBe('No data yet from Supervision');
    expect(says(down)).toBe('Supervision does not answer.');
    expect(says({ ...down, unsure: true })).toBe('No data yet from Supervision');
    expect(says({ ...down, kind: 'refused' })).toBe('Your account cannot read Supervision.');
  });

  it('says that the pack does not have the host', () => {
    expect(says(ABSENT)).toBe('Supervision does not watch this host');
  });

  it('takes the word of a summary that lists the host over a 404', () => {
    // Its message would say that the host is not one of its own.
    const message = 'c018 is not a supervised host';
    expect(says({ ...ABSENT, message }, { supervision: 'ok' })).toBe(
      'No data yet from Supervision'
    );
  });
});

describe('latchedAt', () => {
  it('latchedAt is the newest Supervision error, null with none', () => {
    const input = hostFixture('c017');
    const errors = input.events.filter((e) => e.kind === 'Error' && e.src === 'supervision');
    expect(errors.length).toBeGreaterThan(0);
    expect(latchedAt(input.events)).toBe(Math.max(...errors.map((e) => e.ts)));
    expect(latchedAt([])).toBeNull();
  });
});

describe('slurmReasonParts', () => {
  it('reads who wrote a Slurm reason', () => {
    expect(slurmReasonParts('[mlefevre] disk swap')).toEqual({
      by: 'mlefevre',
      reason: 'disk swap',
    });
    expect(slurmReasonParts('Not responding')).toEqual({ by: null, reason: 'Not responding' });
  });

  it.each(['supervision: ssh,check_bmc', '[supervision] ssh,check_bmc'])(
    'reads Supervision as the author of %j',
    (reason) => {
      expect(slurmReasonParts(reason)).toEqual({ by: 'supervision', reason: 'ssh,check_bmc' });
    }
  );
});

describe('noFreshData', () => {
  const when = () => '10:02 UTC';

  it('says it as a sentence, for the pill and the tiles', () => {
    expect(noFreshData('supervision', 'neverProbed', when)).toBe('Never probed');
    expect(noFreshData('supervision', 'notWatched', when)).toBe(
      'Supervision does not watch this host'
    );
    expect(noFreshData('supervision', null, when)).toBe('No data yet from Supervision');
    expect(noFreshData('supervision', 1, when)).toBe(
      'No fresh data from Supervision, last pass at 10:02 UTC'
    );
    expect(noFreshData('slurm', null, when)).toBe('No data yet from Slurm');
    expect(noFreshData('operation', 1, when)).toBe('No fresh data from Operation since 10:02 UTC');
  });

  it("says it pack first, for the reason's prefill", () => {
    expect(noFreshData('supervision', 'neverProbed', when, 'title')).toBe(
      'Supervision: never probed'
    );
    expect(noFreshData('supervision', 'notWatched', when, 'title')).toBe(
      'Supervision: does not watch this host'
    );
    expect(noFreshData('supervision', null, when, 'title')).toBe('Supervision: no data yet');
    expect(noFreshData('supervision', 1, when, 'title')).toBe(
      'Supervision: no fresh data, last pass at 10:02 UTC'
    );
    expect(noFreshData('operation', null, when, 'title')).toBe('Operation: no data yet');
    expect(noFreshData('slurm', 1, when, 'title')).toBe('Slurm: no fresh data since 10:02 UTC');
  });
});

type BentEntry = Omit<LogbookEntry, 'id' | 'removed'> & Partial<Pick<LogbookEntry, 'removed'>>;

/** A fixture bent where a case needs it: its notes and logbook, its last pass, its probes, its host. */
const bend = (
  input: WholeInput,
  change: {
    notes?: { text: string; by: string; at: number; removed?: Removed }[];
    logbook?: BentEntry[];
    lastProbe?: number | null;
    ok?: boolean;
    host?: Partial<Host>;
    events?: HostInput['events'];
  }
): WholeInput => {
  const { detail } = input;
  const supervision = { ...detail.supervision };
  if (change.lastProbe !== undefined) supervision.lastProbe = change.lastProbe;
  if (change.ok !== undefined) {
    supervision.probes = supervision.probes.map((p) => ({
      ...p,
      ok: change.ok!,
      output: change.ok ? '' : p.output,
    }));
  }
  const store = {
    ...detail.store,
    notes: (change.notes ?? detail.store.notes).map((n, i) => ({
      id: `n${i}`,
      hosts: [detail.host.name],
      removed: null,
      ...n,
    })),
    logbook: (change.logbook ?? detail.store.logbook).map((e, i) => ({
      id: `l${i}`,
      removed: null,
      ...e,
    })),
  };
  if (change.host?.latched !== undefined) {
    // The answer on the host says it too.
    supervision.latched = change.host.latched;
  }
  return {
    ...input,
    events: change.events ?? input.events,
    detail: { ...detail, supervision, store, host: { ...detail.host, ...change.host } },
  };
};

const DAY = 24 * 3600 * 1000;
const HINT = 'No start time is known: a note or logbook entry from the last 7 days counts.';

const ids = (input: HostInput) => productionSteps(input).map((s) => `${s.id}:${s.state}`);
/** One step, found by its id. */
const stepOf = (input: HostInput, id: StepId) => productionSteps(input).find((s) => s.id === id);
const bySupervision = (s: { id: string }) => ['probe', 'ack', 'endMaint'].includes(s.id);
const doneCount = (input: HostInput) =>
  productionSteps(input).filter((s) => s.state === 'done').length;

describe('productionSteps', () => {
  const c017 = hostFixture('c017');

  it('counts from the earliest mark, or the newest Error event, and the start does not move', () => {
    const mockup = hostFixture('c017-mockup');
    const errorAt = mockup.events.find((e) => e.kind === 'Error')!.ts;
    const drainAt = mockup.detail.host.slurmReasonAt!;
    expect(errorAt).toBeLessThan(drainAt);
    expect(errorAt).toBeLessThan(mockup.detail.supervision.maintenance!.since!);
    expect(leftProductionAt(mockup)).toBe(errorAt);
    // A note between the error and the drain counts.
    const note = { text: 'x', by: 'a', at: errorAt + 1 };
    expect(productionRecord(bend(mockup, { notes: [note] }))).toMatchObject({ text: 'x' });
    expect(productionRecord(bend(mockup, { notes: [{ ...note, at: errorAt - 1 }] }))).toBeNull();
    // Acknowledge error: the start stays on the Error event, so step 1 stays ticked.
    const acked = bend(mockup, { notes: [note], host: { latched: false } });
    expect(leftProductionAt(acked)).toBe(errorAt);
    expect(stepOf(acked, 'record')).toMatchObject({ state: 'done' });
    // Back in production, then a new error: the start moves forward and the old note is not enough.
    const back = bend(mockup, {
      notes: [note],
      host: {
        slurm: 'idle',
        slurmReason: '',
        slurmReasonAt: null,
        packs: { ...mockup.detail.host.packs, supervision: 'error', slurm: 'ok' },
      },
    });
    const again = { ...mockup.events.find((e) => e.kind === 'Error')!, id: 'e2', ts: drainAt + 10 };
    const later = bend(back, { events: [...mockup.events, again] });
    expect(leftProductionAt(later)).toBe(drainAt + 10);
    expect(stepOf(later, 'record')).toMatchObject({ state: 'todo' });
  });

  it('ignores the marks of a stale pack', () => {
    const slurm = hostFixture('stale-slurm');
    expect(slurm.detail.host.slurm).toBe('drain');
    expect(leftProductionAt(slurm)).toBeNull();
    const supervision = hostFixture('never-supervision', 'c017');
    expect(leftProductionAt(supervision)).toBe(supervision.detail.host.slurmReasonAt);
  });

  it('goes by the other marks when Supervision does not say when the maintenance began', () => {
    const mockup = hostFixture('c017-mockup');
    const { supervision } = mockup.detail;
    const maintenance = { ...supervision.maintenance!, since: null };
    const input = {
      ...mockup,
      detail: { ...mockup.detail, supervision: { ...supervision, maintenance } },
    };
    expect(leftProductionAt({ ...input, events: [] })).toBe(mockup.detail.host.slurmReasonAt);
    const undrained = bend(input, { events: [], host: { slurmReasonAt: null } });
    expect(leftProductionAt(undrained)).toBeNull();
  });

  it('says no start time is known on a host that left with no mark', () => {
    const c145 = bend(hostFixture('c145'), {
      events: [],
      host: { latched: false, slurmReasonAt: null },
    });
    expect(leftProductionAt(c145)).toBeNull();
    // Its seeded NVMe swap is older than 7 days: with no start time, it does not tick step 1.
    expect(c145.detail.store.logbook.some((e) => c145.now - e.at > 7 * DAY)).toBe(true);
    expect(stepOf(c145, 'record')).toMatchObject({
      state: 'todo',
      hint: HINT,
    });
  });

  it('step 1 is done by a note at or after the time the host left production, not an older one', () => {
    const errorAt = c017.events.find((e) => e.kind === 'Error')!.ts;
    const old = bend(c017, { notes: [{ text: 'old', by: 'jdoe', at: errorAt - 1 }] });
    expect(stepOf(old, 'record')).toMatchObject({ id: 'record', state: 'todo' });
    const at = bend(c017, {
      notes: [
        { text: 'old', by: 'jdoe', at: errorAt - 1 },
        { text: 'DIMM B2 replaced', by: 'jdoe', at: errorAt },
      ],
    });
    expect(stepOf(at, 'record')).toMatchObject({
      id: 'record',
      state: 'done',
      record: { kind: 'note', text: 'DIMM B2 replaced', by: 'jdoe', at: errorAt },
    });
  });

  it('a logbook entry after the host left production ticks step 1, as "logbook entry"', () => {
    const errorAt = c017.events.find((e) => e.kind === 'Error')!.ts;
    const entry: BentEntry = {
      text: 'Fan 3 replaced',
      part: 'Fan module',
      serial: 'FN3C017',
      ticket: null,
      by: 'mlefevre',
      at: errorAt,
    };
    const old = bend(c017, { logbook: [{ ...entry, at: errorAt - 1 }] });
    expect(stepOf(old, 'record')).toMatchObject({ id: 'record', state: 'todo' });
    expect(stepOf(bend(c017, { logbook: [entry] }), 'record')).toEqual({
      id: 'record',
      state: 'done',
      record: {
        kind: 'logbook',
        text: 'Fan 3 replaced',
        by: 'mlefevre',
        at: errorAt,
        removed: null,
      },
    });
    // The newest of the notes and the entries is the record, whichever kind it is.
    const note = { text: 'watching it', by: 'jdoe', at: errorAt + 1 };
    expect(productionRecord(bend(c017, { notes: [note], logbook: [entry] }))).toMatchObject({
      kind: 'note',
      text: 'watching it',
    });
    const later = { ...entry, at: errorAt + 2 };
    expect(productionRecord(bend(c017, { notes: [note], logbook: [later] }))).toMatchObject({
      kind: 'logbook',
      text: 'Fan 3 replaced',
    });
  });

  it('c211 as seeded has step 1 done by its logbook entry', () => {
    const c211 = hostFixture('c211');
    expect(c211.detail.store.notes).toEqual([]);
    expect(stepOf(c211, 'record')).toMatchObject({
      id: 'record',
      state: 'done',
      record: { kind: 'logbook', text: 'DIMM B2 replaced', by: 'jdoe' },
    });
  });

  it('keeps the newest of several records', () => {
    const t = Date.now();
    const input = bend(c017, {
      notes: [
        { text: 'first', by: 'a', at: t - 5 },
        { text: 'second', by: 'b', at: t },
      ],
    });
    expect(productionRecord(input)).toEqual({
      kind: 'note',
      text: 'second',
      by: 'b',
      at: t,
      removed: null,
    });
  });

  it('a record whose text was removed still does the step, and says so', () => {
    const at = Date.now();
    const removed = { by: 'alice', at: at + 1, reason: 'It held a password' };
    const gone = { text: '', by: 'a', at, removed };
    const logged = { ...gone, part: null, serial: null, ticket: null };
    for (const input of [bend(c017, { notes: [gone] }), bend(c017, { logbook: [logged] })]) {
      expect(stepOf(input, 'record')).toMatchObject({ state: 'done', record: gone });
    }
  });

  it('c330 with its Error event out of the ring: the 33-day-old note no longer does step 1', () => {
    const c330 = bend(hostFixture('c330'), { events: [] });
    expect(leftProductionAt(c330)).toBeNull();
    // The seeded firmware note of c[321-352], 33 days old.
    expect(c330.detail.store.notes.some((n) => c330.now - n.at > 30 * DAY)).toBe(true);
    expect(productionRecord(c330)).toBeNull();
    expect(stepOf(c330, 'record')).toMatchObject({ id: 'record', state: 'todo', hint: HINT });
    expect(stepOf(c017, 'record')?.hint).toBeUndefined();
  });

  it('c330: a note written now does step 1', () => {
    const c330 = bend(hostFixture('c330'), { events: [] });
    const noted = bend(c330, { notes: [{ text: 'BMC reseated', by: 'jdoe', at: c330.now }] });
    expect(stepOf(noted, 'record')).toMatchObject({ id: 'record', state: 'done' });
  });

  it('with no start time, a record exactly 7 days old counts, 1 ms older does not', () => {
    const c330 = bend(hostFixture('c330'), { events: [] });
    expect(RECORD_WINDOW_MS).toBe(7 * DAY);
    const at = c330.now - 7 * DAY;
    expect(productionRecord(bend(c330, { notes: [{ text: 'x', by: 'a', at }] }))).toMatchObject({
      at,
    });
    expect(
      productionRecord(bend(c330, { notes: [{ text: 'x', by: 'a', at: at - 1 }] }))
    ).toBeNull();
  });

  it('with no start time, a logbook entry within 7 days counts like a note', () => {
    const c330 = bend(hostFixture('c330'), { events: [], notes: [] });
    const entry: BentEntry = {
      text: 'BMC replaced',
      part: 'BMC',
      serial: null,
      ticket: null,
      by: 'a',
      at: c330.now - 2 * DAY,
    };
    expect(productionRecord(bend(c330, { logbook: [entry] }))).toMatchObject({ kind: 'logbook' });
  });

  it('with a start time, a record after it counts even when older than 7 days', () => {
    const fixture = hostFixture('c017');
    const left = fixture.now - 10 * DAY;
    const c017old = bend(fixture, {
      events: [],
      host: { latched: false, slurmReasonAt: left },
      notes: [{ text: 'old but after the start', by: 'a', at: left + DAY }],
    });
    expect(leftProductionAt(c017old)).toBe(left);
    expect(productionRecord(c017old)).toMatchObject({ text: 'old but after the start' });
  });

  it('step 2 is done by a passing pass after the record; a newer note unticks it; the same ms does not count', () => {
    const t = Date.now();
    const base = { notes: [{ text: 'fixed', by: 'jdoe', at: t }], ok: true };
    expect(stepOf(bend(c017, { ...base, lastProbe: t + 1 }), 'probe')).toMatchObject({
      id: 'probe',
      state: 'done',
    });
    expect(stepOf(bend(c017, { ...base, lastProbe: t }), 'probe')?.state).toBe('todo');
    const newer = bend(c017, {
      ok: true,
      lastProbe: t + 1,
      notes: [
        { text: 'fixed', by: 'jdoe', at: t },
        { text: 'more', by: 'jdoe', at: t + 2 },
      ],
    });
    expect(stepOf(newer, 'probe')?.state).toBe('todo');
    // With no record yet, a passing pass is enough.
    expect(stepOf(bend(c017, { ok: true }), 'probe')?.state).toBe('done');
  });

  it('step 2 counts a pass after the record, even from before the maintenance', () => {
    const mockup = hostFixture('c017-mockup');
    const since = mockup.detail.supervision.maintenance!.since!;
    const noted = bend(mockup, {
      ok: true,
      lastProbe: since - 1000,
      notes: [{ text: 'x', by: 'a', at: since - 2000 }],
      events: [],
      host: { slurmReasonAt: since - 3600_000 },
    });
    expect(stepOf(noted, 'probe')?.state).toBe('done');
  });

  it('step 2 failed names its failing checks, once a pass after the record has run', () => {
    const t = Date.now();
    const failed = stepOf(
      bend(c017, { notes: [{ text: 'tried', by: 'jdoe', at: t }], lastProbe: t + 1 }),
      'probe'
    )!;
    expect(failed.state).toBe('failed');
    expect(failed.failing?.map((p) => p.id)).toEqual(['ssh_check_dmesg_errors']);
    // A pass from before the record proves nothing, whether it failed or not.
    const before = bend(c017, { notes: [{ text: 'tried', by: 'jdoe', at: t }], lastProbe: t - 1 });
    expect(stepOf(before, 'probe')).toMatchObject({ state: 'todo' });
    expect(stepOf(before, 'probe')?.failing).toBeUndefined();
  });

  it('ack, endMaint and Resume are blocked with their reasons until the steps before them are done', () => {
    const mockup = hostFixture('c017-mockup');
    expect(ids(mockup)).toEqual([
      'drain:done',
      'record:todo',
      'probe:failed',
      'ack:blocked',
      'endMaint:blocked',
      'resume:blocked',
    ]);
    expect(stepOf(mockup, 'ack')?.blockedBy).toBe('Probes still fail: acknowledge once they pass.');
    expect(stepOf(mockup, 'endMaint')?.blockedBy).toBe(
      'Once the probes pass and the error is acknowledged: the loop takes the host back at once.'
    );
    expect(stepOf(mockup, 'resume')?.blockedBy).toBe('Once Supervision is clear.');
    // Probes pass: only the acknowledge unblocks. The record to do does not gate it.
    expect(ids(bend(mockup, { ok: true }))).toEqual([
      'drain:done',
      'record:todo',
      'probe:done',
      'ack:todo',
      'endMaint:blocked',
      'resume:blocked',
    ]);
    // A step whose target holds is done, whatever the steps before it say: c211 without its
    // seeded logbook entry.
    expect(ids(bend(hostFixture('c211'), { logbook: [] }))).toEqual([
      'drain:done',
      'record:todo',
      'probe:done',
      'ack:done',
      'endMaint:todo',
      'resume:blocked',
    ]);
  });

  it('Drain is the first step on a Slurm node, read from Slurm and never blocked', () => {
    expect(ids(hostFixture('c017'))).toEqual([
      'drain:done',
      'record:todo',
      'probe:failed',
      'ack:blocked',
      'endMaint:done',
      'resume:blocked',
    ]);
    const c330 = bend(hostFixture('c330'), { events: [] });
    expect(ids(c330)[0]).toBe('drain:todo');
    expect(ids(c330).at(-1)).toBe('resume:blocked');
    expect(doneCount(c330)).toBe(1);
    const drained = withHost('c330', { slurm: 'drain' });
    expect(stepOf(drained, 'drain')?.state).toBe('done');
    expect(doneCount(bend(drained, { events: [] }))).toBe(2);
    expect(stepOf(drained, 'resume')).toMatchObject({
      state: 'blocked',
      blockedBy: 'Once Supervision is clear.',
    });
    expect(stepOf(withHost('c330', { slurm: 'down' }), 'drain')?.state).toBe('done');
    expect(stepOf(hostFixture('stale-slurm'), 'drain')?.state).toBe('unknown');
    expect(stepOf(hostFixture('stale-slurm'), 'drain')?.stale?.pack).toBe('slurm');
  });

  it('a node just resumed has its Drain done and waits at Resume, clear of Supervision or not', () => {
    const waits = {
      state: 'blocked',
      blockedBy: 'Waiting for its slurmd to answer.',
      waits: true,
    };
    const failing = withHost('c330', { slurm: 'resuming' });
    expect(stepOf(failing, 'drain')?.state).toBe('done');
    expect(stepOf(failing, 'resume')).toMatchObject(waits);
    const clear = bend(hostFixture('c017'), {
      ok: true,
      host: { slurm: 'resuming', latched: false },
    });
    expect(stepOf(clear, 'resume')).toMatchObject(waits);
  });

  describe('with a probe that was not checked', () => {
    const [DMESG, SERVICES] = ['ssh_check_dmesg_errors', 'ssh_check_services'];
    const HOUR = 3600 * 1000;
    const errorAt = latchedAt(c017.events)!;
    const event = (kind: ClusterEvent['kind'], ts: number, text = ''): ClusterEvent => ({
      ...c017.events.find((e) => e.kind === 'Error')!,
      id: `${kind}/${ts}`,
      kind,
      ts,
      text,
    });
    const failedAt = (...checks: string[]) =>
      event('Error', errorAt, `Failed: ${checks.join(', ')}`);

    /** c017, every probe passed but those, which could not check. `results` bends others. */
    const skipping = (
      ids: string[],
      change: Parameters<typeof bend>[1] = {},
      results: Record<string, boolean | null> = {}
    ) => {
      const input = bend(c017, { ok: true, notes: [], ...change });
      const probes = input.detail.supervision.probes.map((p) =>
        ids.includes(p.id)
          ? { ...p, ok: null, notChecked: true, output: 'No value' }
          : p.id in results
            ? { ...p, ok: results[p.id] }
            : p
      );
      const supervision = { ...input.detail.supervision, probes };
      return { ...input, detail: { ...input.detail, supervision } };
    };
    const probe = (input: HostInput) => {
      const { state, hint } = stepOf(input, 'probe')!;
      return hint === undefined ? state : [state, hint];
    };
    const HINT_DMESG = 'Kernel errors stopped this host, and the last pass did not check it.';
    const acknowledged = { latched: false };
    const BY_JDOE = '[jdoe] new disk';
    const UNCLEAR = { state: 'blocked', blockedBy: 'Once Supervision is clear.' };

    it('is done once the others passed, and keeps the probe for its line', () => {
      const input = skipping([SERVICES], { events: [failedAt(DMESG)] });
      const step = stepOf(input, 'probe')!;
      expect(step.state).toBe('done');
      expect(step.notChecked?.probes.map((p) => p.id)).toEqual([SERVICES]);
      expect(step.notChecked?.at).toBe(input.detail.supervision.lastProbe);
      expect(stepOf(input, 'ack')?.state).toBe('todo');
      expect(stepOf(bend(c017, { ok: true }), 'probe')).not.toHaveProperty('notChecked');
    });

    it('waits for the one that is in the last error, latched or not', () => {
      const events = [failedAt(DMESG)];
      expect(probe(skipping([DMESG], { events }))).toEqual(['todo', HINT_DMESG]);
      const acked = [event('Acknowledge', c017.detail.host.slurmReasonAt! + HOUR), ...events];
      expect(probe(skipping([DMESG], { events: acked, host: acknowledged }))).toEqual([
        'todo',
        HINT_DMESG,
      ]);
      expect(
        probe(skipping([DMESG, SERVICES], { events: [failedAt(SERVICES, DMESG, 'drift')] }))
      ).toEqual([
        'todo',
        'Kernel errors and Services running stopped this host, and the last pass did not check them.',
      ]);
    });

    describe('that failed when it was last checked', () => {
      const LAST =
        'Kernel errors failed when it was last checked, and the last pass did not check it.';
      /** The same input, `ids` last checked an hour before that pass, with that result. */
      const lastChecked = (input: WholeInput, ids: string[], ok: boolean): WholeInput => {
        const { supervision } = input.detail;
        const at = supervision.lastProbe! - HOUR;
        const probes = supervision.probes.map((p) =>
          ids.includes(p.id) ? { ...p, lastChecked: { ok, at } } : p
        );
        return { ...input, detail: { ...input.detail, supervision: { ...supervision, probes } } };
      };

      it('waits in a maintenance, whose passes write no event', () => {
        const { host, supervision } = c017.detail;
        const packs = { ...host.packs, supervision: 'maintenance' as const };
        const input = skipping([DMESG], {
          events: [],
          host: { ...acknowledged, packs, slurm: 'idle', slurmReason: '', slurmReasonAt: null },
        });
        const maintenance = { since: c017.now - DAY, by: 'jdoe', reason: 'planned' };
        const kept = {
          ...input,
          detail: { ...input.detail, supervision: { ...input.detail.supervision, maintenance } },
        };
        expect(supervision.maintenance).toBeNull();
        expect(probe(kept)).toBe('done');
        expect(probe(lastChecked(kept, [DMESG], true))).toBe('done');
        const failed = lastChecked(kept, [DMESG], false);
        expect(probe(failed)).toEqual(['todo', LAST]);
        expect(stepOf(failed, 'endMaint')?.state).toBe('blocked');
      });

      it('waits beside the error of another probe, latched or not', () => {
        const events = [failedAt(SERVICES)];
        const input = skipping([DMESG], { events, host: { slurmReason: BY_JDOE } });
        expect(probe(input)).toBe('done');
        expect(probe(lastChecked(input, [DMESG], false))).toEqual(['todo', LAST]);
        expect(stepOf(lastChecked(input, [DMESG], false), 'ack')).toEqual({
          id: 'ack',
          state: 'blocked',
          blockedBy: 'Once the probe is checked.',
        });
        const acked = skipping([DMESG], {
          events: [event('Acknowledge', errorAt + 1), ...events],
          host: { ...acknowledged, slurmReason: BY_JDOE },
        });
        expect(probe(acked)).toBe('done');
        expect(probe(lastChecked(acked, [DMESG], false))).toEqual(['todo', LAST]);
        expect(stepOf(lastChecked(acked, [DMESG], false), 'resume')?.state).toBe('blocked');
      });

      it('names the one that stopped the host first, and all that failed otherwise', () => {
        const stopped = skipping([DMESG, SERVICES], { events: [failedAt(DMESG)] });
        expect(probe(lastChecked(stopped, [SERVICES], false))).toEqual(['todo', HINT_DMESG]);
        const host = { ...acknowledged, slurmReason: BY_JDOE };
        const both = skipping([DMESG, SERVICES], { events: [], host });
        expect(probe(lastChecked(both, [DMESG, SERVICES], false))).toEqual([
          'todo',
          'Kernel errors and Services running failed when they were last checked, and the last pass did not check them.',
        ]);
      });

      it('waits for it with no event read, and not for the events', () => {
        const host = { ...acknowledged, slurmReason: BY_JDOE };
        const input = skipping([DMESG], { events: [], host });
        const reads = { ...input.detail.reads, events: { asOf: null, failure: null } };
        const unread = { ...input, detail: { ...input.detail, reads } };
        const step = stepOf(lastChecked(unread, [DMESG], false), 'probe');
        expect(step).toMatchObject({ state: 'todo', hint: LAST });
        expect(step?.notChecked).not.toHaveProperty('eventsUnread');
      });

      it('releases nothing that an error holds, when it passed since', () => {
        const input = skipping([DMESG], { events: [failedAt(DMESG)] });
        expect(probe(lastChecked(input, [DMESG], true))).toEqual(['todo', HINT_DMESG]);
      });

      it('holds no host that is in production', () => {
        const input = skipping([DMESG], {
          events: [],
          host: { ...acknowledged, slurm: 'idle', slurmReason: '', slurmReasonAt: null },
        });
        expect(probe(lastChecked(input, [DMESG], false))).toBe('done');
      });
    });

    it('names those of the error alone', () => {
      expect(probe(skipping([DMESG, SERVICES], { events: [failedAt(DMESG)] }))).toEqual([
        'todo',
        HINT_DMESG,
      ]);
    });

    it('does not say that they still fail, on the steps it blocks', () => {
      const input = skipping([DMESG], { events: [failedAt(DMESG)] });
      expect(stepOf(input, 'ack')).toEqual({
        id: 'ack',
        state: 'blocked',
        blockedBy: 'Once the probe is checked.',
      });
      // The error is still latched: Resume waits for more than the probe.
      expect(stepOf(input, 'resume')).toMatchObject(UNCLEAR);
    });

    it('says that a probe not checked is all that Resume waits for', () => {
      const events = [failedAt(DMESG)];
      const resume = (input: HostInput) => stepOf(input, 'resume');
      const CHECKED = { state: 'blocked', blockedBy: 'Once the probe is checked.' };
      const acked = skipping([DMESG], { events, host: acknowledged });
      expect(resume(acked)).toMatchObject(CHECKED);
      const two = skipping([DMESG, SERVICES], { events, host: acknowledged });
      expect(resume(two)).toMatchObject(CHECKED);
      // None could be checked: nothing failed, and the host is latched by none.
      const all = c017.detail.supervision.probes.map((p) => p.id);
      expect(resume(skipping(all, { events, host: acknowledged }))).toMatchObject(CHECKED);
    });

    it('waits for Supervision to be clear when more than that probe holds Resume', () => {
      const events = [failedAt(DMESG)];
      const resume = (input: HostInput) => stepOf(input, 'resume');
      const others = (results: Record<string, boolean | null>) =>
        skipping([DMESG], { events, host: acknowledged }, results);
      expect(resume(others({ check_bmc: false })), 'one failed').toMatchObject(UNCLEAR);
      expect(resume(others({ check_bmc: null })), 'one never ran').toMatchObject(UNCLEAR);

      const packs = { ...c017.detail.host.packs, supervision: 'maintenance' as const };
      const kept = skipping([DMESG], { events, host: { ...acknowledged, packs } });
      expect(resume(kept), 'a maintenance').toMatchObject(UNCLEAR);
      expect(stepOf(kept, 'endMaint')?.blockedBy).toMatch(/^Once the probes pass/);

      // The pass is older than the record, and the probe is in no error: any new pass does it.
      const notes = [{ text: 'fixed', by: 'jdoe', at: c017.now }];
      const old = skipping([SERVICES], { events, notes, host: acknowledged });
      expect(stepOf(old, 'probe')?.state).toBe('todo');
      expect(resume(old), 'an old pass').toMatchObject(UNCLEAR);
    });

    it('does not make the acknowledge wait for that probe when another pass is enough', () => {
      const events = [failedAt(DMESG)];
      const notes = [{ text: 'fixed', by: 'jdoe', at: c017.now }];
      const BLOCKED = { id: 'ack', state: 'blocked' };
      expect(stepOf(skipping([SERVICES], { events, notes }), 'ack'), 'an old pass').toEqual(
        BLOCKED
      );
      const neverRan = skipping([DMESG], { events }, { check_bmc: null });
      expect(stepOf(neverRan, 'ack'), 'one never ran').toEqual(BLOCKED);
      // An old pass that could not check the one in the error: a new one has to check it.
      expect(stepOf(skipping([DMESG], { events, notes }), 'ack')?.blockedBy).toBe(
        'Once the probe is checked.'
      );
    });

    it('says nothing of it on a step whose old pass has a probe that failed', () => {
      const events = [failedAt(DMESG)];
      const notes = [{ text: 'fixed', by: 'jdoe', at: c017.now }];
      const input = skipping([DMESG], { events, notes }, { check_bmc: false });
      expect(stepOf(input, 'probe')).toEqual({ id: 'probe', state: 'todo' });
      expect(stepOf(input, 'ack')?.blockedBy).toMatch(/^Probes still fail/);
    });

    describe('in an error that is not the newest, or not of this outage', () => {
      const outAt = c017.detail.host.slurmReasonAt!;
      const errorOf = (ts: number, ...checks: string[]) =>
        event('Error', ts, `Failed: ${checks.join(', ')}`);
      const ack = (ts: number) => event('Acknowledge', ts);
      /** Kernel errors not checked, on a host whose errors are acknowledged. */
      const acked = (events: ClusterEvent[], host: Partial<Host> = {}) =>
        skipping([DMESG], { events, host: { ...acknowledged, slurmReason: BY_JDOE, ...host } });
      const inMaintenanceSince = (since: number | null, input: WholeInput): WholeInput => {
        const { host, supervision } = input.detail;
        const packs = { ...host.packs, supervision: 'maintenance' as const };
        const maintenance = { since, by: 'jdoe', reason: 'planned' };
        return {
          ...input,
          detail: {
            ...input.detail,
            host: { ...host, packs },
            supervision: { ...supervision, maintenance },
          },
        };
      };

      it('waits for the first error of an outage that had two', () => {
        const [first, second] = [errorOf(outAt, DMESG), errorOf(outAt + 2 * HOUR, 'ssh')];
        expect(probe(skipping([DMESG], { events: [second, first] }))).toEqual(['todo', HINT_DMESG]);
        const events = [ack(outAt + 3 * HOUR), second, ack(outAt + HOUR), first];
        expect(probe(acked(events))).toEqual(['todo', HINT_DMESG]);
      });

      it('waits, and blames no probe, when it was acknowledged before the host was taken out', () => {
        // A long maintenance, when no pass runs, lies between the acknowledge and the drain.
        const events = [ack(outAt - 5 * DAY), errorOf(outAt - 6 * DAY, DMESG)];
        expect(probe(acked(events))).toBe('todo');
        // Prometheus, silent since the error, has said nothing of it either.
        expect(probe(acked([ack(outAt - HOUR), errorOf(outAt - 2 * HOUR, DMESG)]))).toBe('todo');
        // The newest error, latched, is another probe's: it does not make this one its cause.
        const latched = [errorOf(outAt, 'ssh'), ...events];
        const host = { slurmReason: BY_JDOE };
        expect(probe(skipping([DMESG], { events: latched, host }))).toBe('todo');
      });

      it('goes on after an error of eight days before a planned maintenance', () => {
        const since = c017.now - DAY;
        const planned = (at: number) =>
          inMaintenanceSince(since, acked([ack(at + HOUR), errorOf(at, DMESG)], { slurm: 'idle' }));
        expect(probe(planned(since - 8 * DAY))).toBe('done');
        expect(probe(planned(since - RECORD_WINDOW_MS - 1))).toBe('done');
        expect(probe(planned(since - RECORD_WINDOW_MS))).toBe('todo');
      });

      it('waits for a latched error, however old, with a drain or with nothing else', () => {
        const events = [errorOf(outAt - 30 * DAY, DMESG)];
        expect(probe(acked(events, { latched: true }))).toEqual(['todo', HINT_DMESG]);
        const alone = {
          latched: true,
          slurm: 'idle',
          slurmReason: '',
          slurmReasonAt: null,
        } as const;
        expect(probe(acked(events, alone))).toEqual(['todo', HINT_DMESG]);
      });

      it('counts from now when nobody knows since when the host is held', () => {
        const { now } = c017;
        const events = (at: number) => [ack(at + 1), errorOf(at, DMESG)];
        const drained = (at: number) => acked(events(at), { slurmReasonAt: null });
        expect(probe(drained(now - RECORD_WINDOW_MS))).toBe('todo');
        expect(probe(drained(now - RECORD_WINDOW_MS - 1))).toBe('done');
        const kept = (at: number) =>
          inMaintenanceSince(null, acked(events(at), { slurm: 'idle', slurmReasonAt: null }));
        expect(probe(kept(now - RECORD_WINDOW_MS))).toBe('todo');
      });

      it('waits for the probe that Supervision drained the node for, its time lost or not', () => {
        const at = c017.now - 30 * DAY;
        const events = [ack(at + 1), errorOf(at, DMESG)];
        const drainedFor = (slurmReason: string, host: Partial<Host> = {}) =>
          acked(events, { slurmReason, slurmReasonAt: null, ...host });
        expect(probe(drainedFor(`supervision: ${DMESG}`))).toEqual(['todo', HINT_DMESG]);
        expect(probe(drainedFor(`[supervision] ssh,${DMESG}`))).toEqual(['todo', HINT_DMESG]);
        expect(probe(drainedFor(`supervision: ${SERVICES}`))).toBe('done');
        // Slurm may keep the reason of a drain that is over.
        expect(probe(drainedFor(`supervision: ${DMESG}`, { slurm: 'idle' }))).toBe('done');
      });

      it('lets the run end once nothing holds the host', () => {
        const events = [ack(outAt + HOUR), errorOf(outAt, DMESG)];
        const slurm = (state: Host['slurm']) =>
          acked(events, { slurm: state, slurmReasonAt: null });
        expect(probe(slurm('drain'))).toBe('todo');
        expect(probe(slurm('resuming'))).toBe('done');
        expect(ids(slurm('idle')).slice(2)).toEqual([
          'probe:done',
          'ack:done',
          'endMaint:done',
          'resume:done',
        ]);
      });

      it('waits while Slurm does not say whether it holds the host', () => {
        const input = acked([ack(c017.now - HOUR), errorOf(c017.now - 2 * HOUR, DMESG)], {
          slurm: 'idle',
          packs: { ...c017.detail.host.packs, slurm: 'unknown' },
        });
        expect(probe(input)).toBe('todo');
      });
    });

    it('waits, and blames no probe, for an error that BBUI cannot read', () => {
      expect(probe(skipping([SERVICES], { events: [] }))).toBe('todo');
      const unknown = [event('Error', errorAt, 'the host is in error')];
      expect(probe(skipping([SERVICES], { events: unknown }))).toBe('todo');
      // One of them that can be read does not hide the other.
      const both = [failedAt(DMESG), event('Error', errorAt - 1, 'the host is in error')];
      expect(probe(skipping([SERVICES], { events: both }))).toBe('todo');
      const input = skipping([SERVICES], { events: [], host: acknowledged });
      expect(probe(input)).toBe('done');
      // Its events have not come: they may well have one.
      const reads = { ...input.detail.reads, events: { asOf: null, failure: null } };
      const unread = { ...input, detail: { ...input.detail, reads } };
      expect(probe(unread)).toBe('todo');
      // Nor does an error of another probe, all that the snapshot has, answer for them.
      expect(probe({ ...unread, events: [failedAt(DMESG)] })).toBe('todo');
    });

    it('waits while the read of its events fails, though an older one had come', () => {
      const input = skipping([SERVICES], { events: [failedAt(DMESG)] });
      expect(probe(input)).toBe('done');
      const failing = (failure: ReadFailure): HostInput => {
        const reads = { ...input.detail.reads, events: { asOf: c017.now, failure } };
        return { ...input, detail: { ...input.detail, reads } };
      };
      // One read with no answer may be an accident.
      expect(probe(failing({ ...ABSENT, kind: 'down', count: 1 }))).toBe('done');
      const step = stepOf(failing({ ...ABSENT, kind: 'down', count: 2 }), 'probe');
      expect(step?.state).toBe('todo');
      expect(step?.notChecked).not.toHaveProperty('eventsUnread');
    });

    it('says that unread events hold the step only when nothing else does, until their read fails', () => {
      const failure: ReadFailure = { ...ABSENT, kind: 'down' };
      const unread = (input: WholeInput, failed: ReadFailure | null = null) => {
        const reads = { ...input.detail.reads, events: { asOf: null, failure: failed } };
        return stepOf({ ...input, detail: { ...input.detail, reads } }, 'probe');
      };
      const flagged = { state: 'todo', notChecked: { eventsUnread: true } };
      const acked = skipping([SERVICES], { events: [], host: acknowledged });
      expect(unread(acked)).toMatchObject(flagged);
      expect(unread(skipping([SERVICES], { events: [] }))).toMatchObject(flagged);

      const heldByMore: [string, ReturnType<typeof unread>][] = [
        ['the read failed', unread(acked, failure)],
        ['an error names it', unread(skipping([DMESG], { events: [failedAt(DMESG)] }))],
        [
          'an error cannot be read',
          unread(skipping([SERVICES], { events: [event('Error', errorAt, 'in error')] })),
        ],
        [
          'another probe never ran',
          unread(skipping([SERVICES], { events: [], host: acknowledged }, { check_bmc: null })),
        ],
        [
          'the pass is older than the record',
          unread(bend(acked, { notes: [{ text: 'fixed', by: 'jdoe', at: c017.now }] })),
        ],
      ];
      for (const [why, step] of heldByMore) {
        expect(step?.state, why).toBe('todo');
        expect(step?.notChecked, why).toBeDefined();
        expect(step?.notChecked, why).not.toHaveProperty('eventsUnread');
      }
    });

    it('is not done with one that failed, none that passed, or one that never ran', () => {
      const events = [failedAt(DMESG)];
      const failed = skipping([SERVICES], { events }, { check_bmc: false });
      expect(stepOf(failed, 'probe')).toMatchObject({
        state: 'failed',
        failing: [{ id: 'check_bmc' }],
      });
      expect(stepOf(failed, 'ack')?.blockedBy).toMatch(/^Probes still fail/);
      const all = c017.detail.supervision.probes.map((p) => p.id);
      const host = { ...acknowledged, slurmReason: BY_JDOE };
      expect(probe(skipping(all, { events: [], host }))).toBe('todo');
      expect(probe(skipping([SERVICES], { events }, { check_bmc: null }))).toBe('todo');
    });

    it('still asks for a pass after the record', () => {
      const at = c017.detail.supervision.lastProbe! + 1;
      const notes = [{ text: 'fixed', by: 'jdoe', at }];
      expect(probe(skipping([SERVICES], { events: [failedAt(DMESG)], notes }))).toBe('todo');
    });

    it('can be probed again when the last pass could check none, though the host is unknown', () => {
      const all = c017.detail.supervision.probes.map((p) => p.id);
      const packs = { ...c017.detail.host.packs, supervision: 'unknown' as const };
      const host = { ...acknowledged, packs, notChecked: all, noneChecked: true };
      const input = skipping(all, { events: [], host });
      expect(ids(input)).toEqual([
        'drain:done',
        'record:todo',
        'probe:todo',
        'ack:done',
        'endMaint:done',
        'resume:blocked',
      ]);
    });
  });

  it('a node outside Slurm has four steps, with no Drain and no Resume', () => {
    expect(productionSteps(hostFixture('io01')).map((s) => s.id)).toEqual([
      'record',
      'probe',
      'ack',
      'endMaint',
    ]);
  });

  it('Resume is done only when Slurm takes jobs and the three steps before it are done', () => {
    const idle = bend(hostFixture('c017'), { host: { slurm: 'idle' } });
    expect(stepOf(idle, 'resume')?.state).not.toBe('done');
    const clear = bend(hostFixture('c017'), { ok: true, host: { slurm: 'idle', latched: false } });
    expect(stepOf(clear, 'resume')?.state).toBe('done');
  });

  it('neither Drain nor the record to do gates the steps after them', () => {
    const input = bend(hostFixture('c330'), { events: [], ok: true });
    expect(ids(input).slice(0, 3)).toEqual(['drain:todo', 'record:todo', 'probe:done']);
    expect(stepOf(bend(input, { host: { latched: true } }), 'ack')?.state).toBe('todo');
  });

  it('a stale pack makes its steps unknown, with since null when it never answered', () => {
    const slurm = productionSteps(hostFixture('stale-slurm'));
    const bySlurm = (s: { id: string }) => s.id === 'drain' || s.id === 'resume';
    expect(slurm.filter(bySlurm).map((s) => s.state)).toEqual(['unknown', 'unknown']);
    const resume = slurm.find((s) => s.id === 'resume');
    expect(resume?.stale?.pack).toBe('slurm');
    expect(resume?.stale?.since).toBeGreaterThan(0);
    expect(slurm.filter((s) => !bySlurm(s)).every((s) => s.state !== 'unknown')).toBe(true);
    const never = productionSteps(hostFixture('never-slurm'));
    expect(never.find((s) => s.id === 'resume')).toMatchObject({
      state: 'unknown',
      stale: { pack: 'slurm', since: null },
    });
    const probed = productionSteps(hostFixture('never-probed'));
    expect(probed.filter(bySupervision).map((s) => s.state)).toEqual([
      'unknown',
      'unknown',
      'unknown',
    ]);
    expect(stepOf(hostFixture('never-probed'), 'probe')?.stale).toEqual({
      pack: 'supervision',
      since: 'neverProbed',
    });
  });

  it('a Supervision that answered once is unknown from its last pass', () => {
    const input = hostFixture('c017');
    const stale = {
      ...input.detail.host,
      packs: { ...input.detail.host.packs, supervision: 'unknown' as const },
    };
    const steps = productionSteps({ ...input, detail: { ...input.detail, host: stale } });
    expect(steps.filter(bySupervision).map((s) => s.state)).toEqual([
      'unknown',
      'unknown',
      'unknown',
    ]);
    expect(steps.find((s) => s.id === 'probe')?.stale).toEqual({
      pack: 'supervision',
      since: input.detail.supervision.lastProbe,
    });
    expect(input.detail.supervision.lastProbe).not.toBeNull();
  });

  it('a stale Slurm gives a non-Slurm node its two Slurm steps, unknown and never answered', () => {
    const steps = productionSteps(hostFixture('never-slurm', 'io01'));
    expect(steps).toHaveLength(6);
    expect(steps.filter((s) => s.id === 'drain' || s.id === 'resume')).toEqual([
      { id: 'drain', state: 'unknown', stale: { pack: 'slurm', since: null } },
      { id: 'resume', state: 'unknown', stale: { pack: 'slurm', since: null } },
    ]);
  });
});

describe('a host whose parts are missing', () => {
  /** What the lists say of the host, with nothing of its own. */
  const bare = (name: FixtureName): HostInput => {
    const input = storeUnread(hostFixture(name));
    return { ...input, events: [], detail: { ...input.detail, supervision: null } };
  };

  it("says Supervision's three steps are unknown until it gives the host", () => {
    const steps = productionSteps(bare('c017-mockup'));
    const unread = { state: 'unknown', stale: { pack: 'supervision', since: null } };
    expect(steps.filter(bySupervision)).toEqual([
      { id: 'probe', ...unread },
      { id: 'ack', ...unread },
      { id: 'endMaint', ...unread },
    ]);
    // Slurm speaks for itself, and Resume waits for what nothing has said.
    expect(steps.find((s) => s.id === 'drain')?.state).toBe('done');
    expect(steps.find((s) => s.id === 'resume')).toMatchObject({
      state: 'blocked',
      blockedBy: 'Once Supervision is clear.',
    });
  });

  it('has no record, no time of a pass, and leaves production when Slurm says so', () => {
    const input = bare('c211');
    expect(productionRecord(input)).toBeNull();
    expect(dataAt(input, 'supervision')).toBeNull();
    expect(leftProductionAt(input)).toBe(input.detail.host.slurmReasonAt);
  });
});

describe('a store that has not said what it keeps of the host', () => {
  const recordOf = (input: HostInput) => productionSteps(input).find((s) => s.id === 'record');
  const when = String;

  it('leaves the record step unknown, for want of the store', () => {
    // c211 as seeded has its record.
    const input = hostFixture('c211');
    expect(recordOf(input)).toMatchObject({ state: 'done' });
    expect(recordOf(storeUnread(input))).toEqual({
      id: 'record',
      state: 'unknown',
      stale: { pack: 'store', since: null },
    });
    // The other steps are the packs' to say.
    const others = (i: HostInput) => productionSteps(i).filter((s) => s.id !== 'record');
    expect(others(storeUnread(input)).map((s) => s.id)).toEqual(others(input).map((s) => s.id));
  });

  it('says why: no answer yet, or its failure once it counts', () => {
    const textOf = (input: WholeInput) =>
      staleText(input.detail, { pack: 'store', since: null }, when);
    const input = hostFixture('c211');
    expect(textOf(storeUnread(input))).toBe("No answer yet from BBUI's store.");
    const failure: ReadFailure = {
      kind: 'down',
      message: 'BBUI does not answer.',
      since: 1,
      count: 1,
      refusedLogin: false,
    };
    expect(textOf(storeUnread(input, failure))).toBe("No answer yet from BBUI's store.");
    expect(textOf(storeUnread(input, { ...failure, count: 2 }))).toBe('BBUI does not answer.');
  });

  it('keeps the record it has read when its next reads fail', () => {
    const input = hostFixture('c211');
    const store = { asOf: 1, failure: { ...ABSENT, kind: 'down' as const } };
    const reads = { ...input.detail.reads, store };
    expect(recordOf({ ...input, detail: { ...input.detail, reads } })).toMatchObject({
      state: 'done',
    });
  });
});

describe('the acknowledge', () => {
  const c017 = hostFixture('c017');

  it.each([true, false])('goes by the host, as the verdict and the menu do: %s', (latched) => {
    const host = { ...c017.detail.host, latched };
    const supervision = { ...c017.detail.supervision, latched: !latched };
    const input = { ...c017, detail: { ...c017.detail, host, supervision } };
    expect(stepOf(input, 'ack')?.state === 'done').toBe(!latched);
  });
});

describe('a step that is not there', () => {
  /** A drained node with no `packs.supervision`, on a site that has Supervision or not. */
  const unwatched = (): HostInput => {
    const input = hostFixture('c098');
    const packs = { ...input.detail.host.packs };
    delete packs.supervision;
    const host = { ...input.detail.host, packs };
    return { ...input, detail: { ...input.detail, host, supervision: null } };
  };

  it.each([
    [
      'a site without Supervision',
      () => {
        const input = without(hostFixture('c098'), 'supervision');
        return { ...input, detail: { ...input.detail, supervision: null } };
      },
    ],
    ['a host that Supervision does not watch', unwatched],
  ])('blocks nothing on %s', (_, input) => {
    expect(ids(input())).toEqual(['drain:done', 'record:done', 'resume:todo']);
  });

  // Whatever the host still says of a pack, a site that does not have it has none of its steps.
  it.each([
    ['supervision', ['drain', 'record', 'resume']],
    ['slurm', ['record', 'probe', 'ack', 'endMaint']],
  ] as const)('lists no step of %s where it is not installed', (pack, left) => {
    const input = hostFixture('c017');
    const source = { ...input.sources[pack], asOf: 0, failure: ABSENT };
    const gone = { ...input, sources: { ...input.sources, [pack]: source } };
    expect(gone.detail.host.packs[pack]).toBeDefined();
    expect(gone.detail.host.slurm).not.toBeNull();
    expect(productionSteps(gone).map((s) => s.id)).toEqual(left);
  });

  it('is unknown, not absent, while Supervision has never answered', () => {
    const input = hostFixture('never-supervision', 'c098');
    expect(input.detail.host.packs.supervision).toBe('unknown');
    const silent = { ...input, detail: { ...input.detail, supervision: null } };
    expect(ids(silent).filter((s) => s.endsWith(':unknown'))).toEqual([
      'probe:unknown',
      'ack:unknown',
      'endMaint:unknown',
    ]);
  });
});

describe('holdsClaim', () => {
  it('holds for a firing alert, silenced or inhibited or neither, and not for a pending one', () => {
    expect(
      (['firing', 'silenced', 'inhibited', 'pending'] as const).map((state) =>
        holdsClaim({ state })
      )
    ).toEqual([true, true, true, false]);
  });
});
