import { describe, expect, it } from 'vitest';
import { readsAt } from './fixtures/snapshot';
import type { FailureKind, ReadFailure, ReadState, Snapshot, SourceId, SourceTile } from './model';
import { outagesOf, outageText } from './outages';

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

/** A site whose sources all answered, but for the tiles and the reads given. */
function site(
  tiles: Partial<Record<SourceId, Partial<SourceTile>>> = {},
  reads: Partial<Record<keyof Snapshot['reads'], ReadState>> = {}
): Pick<Snapshot, 'sources' | 'reads'> {
  const tile = (id: SourceId): SourceTile => ({
    state: 'ok',
    text: '',
    version: null,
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

describe('outagesOf', () => {
  it('is null while every source answers', () => {
    expect(outagesOf(site())).toBeNull();
  });

  it.each<[FailureKind, boolean]>([
    ['down', false],
    ['unreadable', true],
  ])('names a source that is %s', (kind, unreadable) => {
    expect(outagesOf(site({ prometheus: { failure: failure({ kind }) } }))).toEqual({
      names: ['Prometheus'],
      since: NOW - 40 * SECOND,
      lastAnswer: NOW,
      allAnswered: true,
      unreadable,
      refusal: null,
    });
  });

  it.each<FailureKind>(['rejected', 'refused', 'absent'])('is null for one that is %s', (kind) => {
    const failed = failure({ kind });
    expect(
      outagesOf(
        site({ prometheus: { failure: failed } }, { inventory: { asOf: NOW, failure: failed } })
      )
    ).toBeNull();
  });

  it('names the host list, which has no tile, from its second failure', () => {
    const at = (count: number) =>
      outagesOf(site({}, { inventory: { asOf: NOW, failure: failure({ count }) } }));
    expect(at(1)).toBeNull();
    expect(at(2)).toMatchObject({ names: ["The cluster's host list"] });
  });

  it('does not count one failure of a tile', () => {
    expect(outagesOf(site({ loki: { failure: failure({ count: 1 }) } }))).toBeNull();
  });

  it('names them all in one order, since the first of them failed', () => {
    const down = (since: number) => ({ failure: failure({ since }) });
    const all = site(
      {
        loki: down(NOW - 3),
        prometheus: down(NOW - 9),
      },
      {
        slurmSummary: { asOf: NOW, ...down(NOW - 5) },
        operationSummary: { asOf: NOW, ...down(NOW - 6) },
        supervisionSummary: { asOf: NOW, ...down(NOW - 7) },
        inventory: { asOf: NOW, ...down(NOW - 8) },
        alerts: { asOf: NOW, ...down(NOW - 4) },
        jobs: { asOf: NOW, ...down(NOW - 1) },
        board: { asOf: NOW, ...down(NOW - 2) },
      }
    );
    expect(outagesOf(all)).toMatchObject({
      names: [
        "The cluster's host list",
        'Supervision',
        'Operation',
        'Slurm',
        'Alertmanager',
        'Prometheus',
        'Loki',
        'slurmrestd',
        "BBUI's store",
      ],
      since: NOW - 9,
    });
  });

  it('names the store from its second failure, with the time of its last answer', () => {
    const at = (count: number) =>
      outagesOf(site({}, { board: { asOf: NOW - MINUTE, failure: failure({ count }) } }));
    expect(at(1)).toBeNull();
    expect(at(2)).toEqual({
      names: ["BBUI's store"],
      since: NOW - 40 * SECOND,
      lastAnswer: NOW - MINUTE,
      allAnswered: true,
      unreadable: false,
      refusal: null,
    });
  });

  it('names slurmrestd, which has no tile, from its second failure', () => {
    const at = (count: number) =>
      outagesOf(site({}, { jobs: { asOf: NOW - MINUTE, failure: failure({ count }) } }));
    expect(at(1)).toBeNull();
    expect(at(2)).toMatchObject({ names: ['slurmrestd'], lastAnswer: NOW - MINUTE });
    const jobs: ReadState = { asOf: null, failure: null };
    expect(outagesOf(site({}, { jobs }))).toBeNull();
  });

  it('says nothing of a store that was never asked, as on a site that has none', () => {
    const board: ReadState = { asOf: null, failure: null };
    expect(outagesOf(site({}, { board }))).toBeNull();
    expect(outagesOf(site({ loki: { failure: failure() } }, { board }))).toMatchObject({
      names: ['Loki'],
      allAnswered: true,
    });
  });

  it('says when one of them never answered', () => {
    const failed = { failure: failure() };
    const never: ReadState = { asOf: null, ...failed };
    expect(outagesOf(site({ prometheus: { ...failed, asOf: 0 } }))?.allAnswered).toBe(false);
    expect(outagesOf(site({}, { inventory: never }))?.allAnswered).toBe(false);
    expect(outagesOf(site({ prometheus: { ...failed, asOf: 0 }, loki: failed }))?.allAnswered).toBe(
      false
    );
    // One that works says nothing of the others.
    const slurmSummary: ReadState = { asOf: null, failure: null };
    expect(outagesOf(site({ loki: failed }, { slurmSummary }))?.allAnswered).toBe(true);
  });

  it.each(['alerts', 'silences'] as const)(
    'says that Alertmanager has not answered whole when its %s never came',
    (read) => {
      // Its tile has the time of the read that answered.
      const half = site(
        { alertmanager: { failure: failure() } },
        { [read]: { asOf: null, failure: failure() } }
      );
      expect(outagesOf(half)).toMatchObject({ names: ['Alertmanager'], allAnswered: false });
    }
  );

  it.each([
    ['refused', 'alerts', 'silences'],
    ['refused', 'silences', 'alerts'],
    ['rejected', 'alerts', 'silences'],
    ['rejected', 'silences', 'alerts'],
  ] as const)(
    'names Alertmanager when an older %s of its %s hides that its %s do not answer',
    (kind, first, second) => {
      // Its tile holds one failure, the oldest.
      const older = failure({ kind, since: NOW - HOUR });
      const both = site(
        { alertmanager: { failure: older } },
        { [first]: { asOf: NOW, failure: older }, [second]: { asOf: NOW, failure: failure() } }
      );
      expect(outagesOf(both)).toEqual({
        names: ['Alertmanager'],
        since: NOW - 40 * SECOND,
        lastAnswer: NOW,
        allAnswered: true,
        unreadable: false,
        refusal: null,
      });
    }
  );

  it('says when one of them answers something that BBUI cannot read', () => {
    const garbled = { failure: failure({ kind: 'unreadable' }) };
    const both = site({ prometheus: garbled, loki: { failure: failure() } });
    expect(outagesOf(both)).toMatchObject({ names: ['Prometheus', 'Loki'], unreadable: true });
    // One such answer may be an accident.
    const once = { failure: failure({ kind: 'unreadable', count: 1 }) };
    expect(outagesOf(site({ prometheus: once, loki: { failure: failure() } }))).toMatchObject({
      names: ['Loki'],
      unreadable: false,
    });
  });

  it('gives the sentence of one that refuses a good login, when it is alone', () => {
    // By the field of the failure, whatever its sentence.
    const message = 'Log in again.';
    const refusing = {
      inventory: { asOf: NOW - HOUR, failure: failure({ message, refusedLogin: true }) },
    };
    expect(outagesOf(site({}, refusing))).toMatchObject({
      refusal: message,
      lastAnswer: NOW - HOUR,
    });
    const likeOne = failure({ message: 'It refused a login that BBUI accepts.' });
    expect(outagesOf(site({}, { inventory: { asOf: NOW, failure: likeOne } }))).toMatchObject({
      refusal: null,
      unreadable: false,
    });
    // Beside a silent one, what is true of both.
    expect(outagesOf(site({ loki: { failure: failure() } }, refusing))).toMatchObject({
      names: ["The cluster's host list", 'Loki'],
      refusal: null,
      unreadable: true,
    });
  });

  describe('of a pack', () => {
    const NEVER: ReadState = { asOf: null, failure: null };

    it.each([
      ['Supervision', 'supervisionSummary'],
      ['Supervision', 'supervisionHosts'],
      ['Operation', 'operationSummary'],
      ['Operation', 'operationJobs'],
      ['Slurm', 'slurmSummary'],
      ['Slurm', 'slurmHosts'],
      ['Slurm', 'slurmJobs'],
    ] as const)('names %s when its %s fails twice, and its other reads answer', (name, read) => {
      const at = (count: number) =>
        outagesOf(site({}, { [read]: { asOf: NOW - MINUTE, failure: failure({ count }) } }));
      expect(at(1)).toBeNull();
      expect(at(2)).toMatchObject({ names: [name], allAnswered: true });
    });

    it('is none for a viewer, whose lists were never asked', () => {
      const lists = {
        supervisionHosts: NEVER,
        slurmHosts: NEVER,
        operationJobs: NEVER,
        slurmJobs: NEVER,
      };
      expect(outagesOf(site({}, lists))).toBeNull();
      // They do not say that the pack never answered either.
      const slurmSummary = { asOf: NOW, failure: failure() };
      expect(outagesOf(site({}, { ...lists, slurmSummary }))).toMatchObject({
        names: ['Slurm'],
        allAnswered: true,
      });
    });

    it('promises no last data when the list that fails never came', () => {
      const failed = { asOf: null, failure: failure() };
      expect(outagesOf(site({}, { slurmHosts: failed }))?.allAnswered).toBe(false);
    });

    it.each([
      ['slurmHosts', 'slurmSummary'],
      ['slurmSummary', 'slurmHosts'],
      ['slurmHosts', 'slurmJobs'],
    ] as const)(
      'is not hidden by an older refusal of its %s when its %s is quiet',
      (first, second) => {
        // Its tile holds one failure, the oldest.
        const older = failure({ kind: 'refused', since: NOW - HOUR });
        const quiet = failure({ kind: 'unreadable' });
        const both = site(
          { slurm: { state: 'unknown', failure: older } },
          { [first]: { asOf: NOW, failure: older }, [second]: { asOf: NOW, failure: quiet } }
        );
        expect(outagesOf(both)).toMatchObject({
          names: ['Slurm'],
          since: NOW - 40 * SECOND,
          unreadable: true,
        });
      }
    );

    it('takes the time of its last answer, not the age of its data', () => {
      const refusing = failure({ refusedLogin: true });
      const reads = {
        slurmSummary: { asOf: NOW - MINUTE, failure: refusing },
        slurmHosts: NEVER,
        slurmJobs: NEVER,
      };
      const old = site({ slurm: { asOf: NOW - HOUR, failure: refusing } }, reads);
      expect(outagesOf(old)?.lastAnswer).toBe(NOW - MINUTE);
    });

    it('is none for one that is not installed', () => {
      const absent = { state: 'unknown', asOf: 0, failure: failure({ kind: 'absent' }) } as const;
      const slurmSummary = { asOf: null, failure: absent.failure };
      const reads = { slurmSummary, slurmHosts: NEVER, slurmJobs: NEVER };
      expect(outagesOf(site({ slurm: absent }, reads))).toBeNull();
    });
  });

  it('dates an outage of Alertmanager by the first of its two reads that failed', () => {
    const both = site(
      {},
      {
        alerts: { asOf: NOW, failure: failure() },
        silences: { asOf: NOW, failure: failure({ since: NOW - MINUTE }) },
      }
    );
    expect(outagesOf(both)).toMatchObject({ names: ['Alertmanager'], since: NOW - MINUTE });
  });
});

describe('outageText', () => {
  const text = (names: string[], ms: number, allAnswered = true, unreadable = false) => {
    const since = NOW - ms;
    const outage = { names, since, lastAnswer: since, allAnswered, unreadable, refusal: null };
    const { what, detail } = outageText(outage, NOW);
    return `${what} ${detail}`;
  };

  it.each([
    [0, '1 second'],
    [SECOND, '1 second'],
    [40 * SECOND, '40 seconds'],
    [MINUTE - 1, '59 seconds'],
    [MINUTE, '1 minute'],
    [2 * MINUTE + 59 * SECOND, '2 minutes'],
    [HOUR, '1 hour'],
    [47 * HOUR, '47 hours'],
    [48 * HOUR, '2 days'],
  ])('after %i ms says %s', (ms, words) => {
    expect(text(['Prometheus'], ms)).toBe(
      `Prometheus has not answered for ${words}. Showing its last data.`
    );
  });

  it('names one, two and three sources', () => {
    expect(text(['Prometheus'], 40 * SECOND)).toBe(
      'Prometheus has not answered for 40 seconds. Showing its last data.'
    );
    expect(text(['Supervision', 'Loki'], 2 * MINUTE)).toBe(
      'Supervision and Loki have not answered for 2 minutes. Showing their last data.'
    );
    expect(text(["The cluster's host list", 'Slurm', 'Loki'], HOUR)).toBe(
      "The cluster's host list, Slurm and Loki have not answered for 1 hour. Showing their last data."
    );
  });

  it('promises no last data when one of them never answered', () => {
    expect(text(['Prometheus'], 40 * SECOND, false)).toBe(
      'Prometheus has not answered for 40 seconds.'
    );
    expect(text(['Supervision', 'Loki'], MINUTE, false)).toBe(
      'Supervision and Loki have not answered for 1 minute.'
    );
  });

  it('does not say that a source is silent when it answers something BBUI cannot read', () => {
    expect(text(['Alertmanager'], 40 * SECOND, true, true)).toBe(
      'Alertmanager has given no answer BBUI can read for 40 seconds. Showing its last data.'
    );
    // True of the one that is down too.
    expect(text(['Alertmanager', 'Prometheus'], MINUTE, false, true)).toBe(
      'Alertmanager and Prometheus have given no answer BBUI can read for 1 minute.'
    );
  });

  it('gives the refusal of a good login in its own words, then the age of the data', () => {
    const refusal = "The cluster's host list refused a login that BBUI accepts.";
    const outage = {
      names: ["The cluster's host list"],
      since: NOW - MINUTE,
      unreadable: false,
      refusal,
    };
    // It is read every ten minutes: its data is older than the question it refused.
    const answered = { ...outage, lastAnswer: NOW - 11 * MINUTE, allAnswered: true };
    expect(outageText(answered, NOW)).toEqual({
      what: refusal,
      detail: 'No new data for 11 minutes. Showing its last data.',
    });
    expect(outageText({ ...outage, lastAnswer: null, allAnswered: false }, NOW)).toEqual({
      what: refusal,
      detail: 'No data for 1 minute.',
    });
  });
});
