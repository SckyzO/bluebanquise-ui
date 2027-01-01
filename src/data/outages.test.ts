import { describe, expect, it } from 'vitest';
import { readsAt } from './fixtures/snapshot';
import type {
  FailureKind,
  ReadFailure,
  ReadId,
  ReadState,
  Snapshot,
  SourceId,
  SourceTile,
} from './model';
import { LOST, lostOf, outagesOf, type OutageId } from './outages';

const NOW = Date.UTC(2026, 11, 23, 10);
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const failure = (over: Partial<ReadFailure> = {}): ReadFailure => ({
  kind: 'down',
  message: 'It does not answer.',
  since: NOW - 40 * SECOND,
  count: 2,
  refusedLogin: false,
  ...over,
});
const failed = (over?: Partial<ReadFailure>, asOf: number | null = NOW): ReadState => ({
  asOf,
  failure: failure(over),
});
const NEVER: ReadState = { asOf: null, failure: null };

/** A site whose reads all answered, but for those given. */
function site(
  reads: Partial<Record<ReadId, ReadState>> = {},
  tiles: Partial<Record<SourceId, Partial<SourceTile>>> = {}
): Pick<Snapshot, 'sources' | 'reads'> {
  const tile = (id: SourceId): SourceTile => ({
    text: '',
    asOf: NOW,
    refresh: 10,
    failure: null,
    ...tiles[id],
  });
  return {
    sources: {
      supervision: tile('supervision'),
      operation: tile('operation'),
      slurm: tile('slurm'),
      alertmanager: tile('alertmanager'),
      prometheus: tile('prometheus'),
      loki: tile('loki'),
    },
    reads: { ...readsAt(NOW), ...reads },
  };
}
const namesOf = (s: ReturnType<typeof site>) => outagesOf(s).map(({ name }) => name);

const ALL: [OutageId, string, ReadId][] = [
  ['inventory', "The cluster's host list", 'inventory'],
  ['supervision', 'Supervision', 'supervisionSummary'],
  ['operation', 'Operation', 'operationSummary'],
  ['slurm', 'Slurm', 'slurmSummary'],
  ['alertmanager', 'Alertmanager', 'alerts'],
  ['prometheus', 'Prometheus', 'pending'],
  ['loki', 'Loki', 'audit'],
  ['jobs', 'slurmrestd', 'jobs'],
  ['board', "BBUI's store", 'board'],
];
const SERVICES = ALL.slice(1, 7);
const OTHERS = [ALL[0]!, ...ALL.slice(7)];

describe('outagesOf', () => {
  it('is empty while everything answers, and before anything has', () => {
    expect(outagesOf(site())).toEqual([]);
    expect(outagesOf({ ...site(), reads: readsAt(null) })).toEqual([]);
  });

  it.each(ALL)('names %s from its second failure', (id, name, read) => {
    expect(outagesOf(site({ [read]: failed({ count: 1 }) }))).toEqual([]);
    expect(outagesOf(site({ [read]: failed({}, NOW - MINUTE) }))).toEqual([
      {
        id,
        name,
        since: NOW - 40 * SECOND,
        lastAnswer: NOW - MINUTE,
        answered: true,
        why: 'It does not answer.',
        answers: false,
        unreadable: false,
      },
    ]);
  });

  it('names them all in one order', () => {
    const all = Object.fromEntries(ALL.map(([, , read]) => [read, failed()]));
    expect(namesOf(site(all))).toEqual(ALL.map(([, name]) => name));
  });

  it('says when one answers something that BBUI cannot read', () => {
    const garbled = site({ pending: failed({ kind: 'unreadable' }) });
    expect(outagesOf(garbled)).toMatchObject([{ unreadable: true, answers: false }]);
    // One such answer may be an accident.
    const once = site({ pending: failed({ kind: 'unreadable', count: 1 }) });
    expect(outagesOf(once)).toEqual([]);
  });

  it.each(SERVICES)('names %s at once when it refuses, in its own words', (_, name, read) => {
    const of = (kind: FailureKind) =>
      outagesOf(site({ [read]: failed({ kind, count: 1, message: 'Bad query' }) }));
    const why = `Your account cannot read ${name}.`;
    expect(of('refused')).toMatchObject([{ name, why, answers: true }]);
    expect(of('rejected')).toMatchObject([{ name, why: 'Bad query', answers: true }]);
    expect(of('absent')).toMatchObject([{ name, why: 'Bad query', answers: true }]);
  });

  it.each(OTHERS)('leaves a refusal of %s to the pages', (_, _name, read) => {
    for (const kind of ['refused', 'rejected', 'absent'] as const) {
      expect(outagesOf(site({ [read]: failed({ kind }) }))).toEqual([]);
    }
  });

  it('gives the sentence of one that refuses a good login, by the field of the failure', () => {
    const refusing = { message: 'Log in again.', refusedLogin: true };
    expect(outagesOf(site({ inventory: failed(refusing, NOW - HOUR) }))).toMatchObject([
      { why: 'Log in again.', answers: true, lastAnswer: NOW - HOUR },
    ]);
    const likeOne = { message: 'It refused a login that BBUI accepts.' };
    expect(outagesOf(site({ inventory: failed(likeOne) }))).toMatchObject([{ answers: false }]);
  });

  it('says when its main read never answered', () => {
    expect(outagesOf(site({ pending: failed({}, null) }))).toMatchObject([
      { answered: false, lastAnswer: null },
    ]);
    // Its alerts came, and are on the page.
    expect(outagesOf(site({ silences: failed({}, null) }))).toMatchObject([
      { name: 'Alertmanager', answered: true, lastAnswer: null },
    ]);
  });

  it('dates one by the first of its reads that failed', () => {
    const both = { alerts: failed(), silences: failed({ since: NOW - MINUTE }) };
    expect(outagesOf(site(both))).toMatchObject([{ name: 'Alertmanager', since: NOW - MINUTE }]);
  });

  it.each([
    ['refused', 'alerts', 'silences'],
    ['refused', 'silences', 'alerts'],
    ['rejected', 'alerts', 'silences'],
    ['refused', 'slurmHosts', 'slurmSummary'],
    ['refused', 'slurmSummary', 'slurmHosts'],
    ['refused', 'slurmHosts', 'slurmJobs'],
  ] as const)('tells the silence that an older %s of %s hides, that of %s', (kind, one, other) => {
    const reads = { [one]: failed({ kind, since: NOW - HOUR }), [other]: failed() };
    expect(outagesOf(site(reads))).toMatchObject([
      { since: NOW - 40 * SECOND, answers: false, why: 'It does not answer.' },
    ]);
  });

  describe('of a pack', () => {
    it.each([
      ['Supervision', 'supervisionHosts'],
      ['Operation', 'operationJobs'],
      ['Slurm', 'slurmHosts'],
      ['Slurm', 'slurmJobs'],
    ] as const)('names %s when its %s fails twice, and its summary answers', (name, read) => {
      expect(outagesOf(site({ [read]: failed({ count: 1 }) }))).toEqual([]);
      expect(outagesOf(site({ [read]: failed() }))).toMatchObject([{ name, answered: true }]);
      // Its summary came: the page has its data.
      expect(outagesOf(site({ [read]: failed({}, null) }))).toMatchObject([{ answered: true }]);
    });

    it('counts nothing of the lists for a viewer, who never asks for them', () => {
      const lists = {
        supervisionHosts: NEVER,
        slurmHosts: NEVER,
        operationJobs: NEVER,
        slurmJobs: NEVER,
      };
      expect(outagesOf(site(lists))).toEqual([]);
      expect(outagesOf(site({ ...lists, slurmSummary: failed() }))).toMatchObject([
        { name: 'Slurm', answered: true },
      ]);
    });

    it('is none for one that is not installed', () => {
      const absent = failure({ kind: 'absent' });
      const reads = {
        slurmSummary: { asOf: null, failure: absent },
        slurmHosts: NEVER,
        slurmJobs: NEVER,
      };
      expect(outagesOf(site(reads, { slurm: { asOf: 0, failure: absent } }))).toEqual([]);
    });

    it('names a Slurm pack that cannot read Slurm, with its reason and the age of its data', () => {
      const text = 'Slurm not read: sinfo: error: Unable to contact slurm controller';
      const outage = { id: 'slurm', why: text, answers: true };
      expect(outagesOf(site({}, { slurm: { text, asOf: NOW - HOUR } }))).toMatchObject([
        { ...outage, since: NOW - HOUR, lastAnswer: NOW - HOUR, answered: true },
      ]);
      // It never read it: its summary has no host, and the time of the question.
      expect(outagesOf(site({ slurmSummary: NEVER }, { slurm: { text } }))).toMatchObject([
        { ...outage, since: null, lastAnswer: null, answered: false },
      ]);
      // The pack goes silent after it: its text is of before.
      const silent = site({ slurmSummary: failed() }, { slurm: { text } });
      expect(outagesOf(silent)).toMatchObject([{ why: 'It does not answer.', answers: false }]);
    });
  });
});

describe('a failure that BBUI itself has part in', () => {
  it('dates a service by its own silence, once it is known', () => {
    const own = failed({ since: NOW - HOUR, count: 9, toolSince: NOW - MINUTE });
    expect(outagesOf(site({ pending: own }))).toMatchObject([{ since: NOW - MINUTE }]);
  });

  it('says nothing of a service that is not asked yet since BBUI is back', () => {
    const unsure = failed({ toolSince: null, unsure: true });
    const all = Object.fromEntries(ALL.map(([, , read]) => [read, unsure]));
    expect(outagesOf(site(all))).toEqual([]);
    // Another read of it has its own failure.
    const both = site({ alerts: unsure, silences: failed() });
    expect(namesOf(both)).toEqual(['Alertmanager']);
    // What the pack said of Slurm before.
    const text = 'Slurm could not be read: slurmctld is not answering';
    expect(outagesOf(site({ slurmSummary: unsure }, { slurm: { text } }))).toEqual([]);
  });

  it('gives the error of a BBUI that fails for one read alone', () => {
    const message = 'BBUI had an internal error';
    const fault = failed({ kind: 'unreadable', message, toolSince: null, bbuiError: true });
    for (const [id, , read] of ALL) {
      expect(outagesOf(site({ [read]: fault }))).toMatchObject([
        { id, since: NOW - 40 * SECOND, why: message, answers: true },
      ]);
    }
    // The silence of the service itself counts more.
    expect(outagesOf(site({ alerts: fault, silences: failed() }))).toMatchObject([
      { answers: false, why: 'It does not answer.' },
    ]);
  });

  it('keeps the line of a store that BBUI does not answer for', () => {
    const lost = failed({ toolSince: null });
    expect(outagesOf(site({ board: lost }))).toMatchObject([{ id: 'board', answers: false }]);
  });
});

describe('lostOf', () => {
  it.each(ALL)('says what is missed without %s, and never that no data has changed', (id) => {
    expect(lostOf(id, true)).toBe(LOST[id]);
    const never = id === 'prometheus' || id === 'loki' ? LOST[id] : 'No data from it yet.';
    expect(lostOf(id, false)).toBe(never);
    expect(lostOf(id, false)).not.toContain('since');
  });
});
