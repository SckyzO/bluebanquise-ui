import { describe, expect, it } from 'vitest';
import { makeSnapshot, NOW } from '../pages/operations/fixtures/ops';
import type { ReadFailure, ReadId, ReadState, Snapshot, SourceId } from './model';
import type { Reader } from './services';
import { troublesOf } from './troubles';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const OPERATOR: Reader = { canRead: true, hasLoki: true };

const failed = (ms: number, over: Partial<ReadFailure> = {}, asOf: number | null = NOW - ms) => ({
  asOf,
  failure: {
    kind: 'down' as const,
    message: 'It does not answer.',
    since: NOW - ms,
    count: 2,
    refusedLogin: false,
    ...over,
  },
});

/** A site where these reads fail, and these packs give data as old as said, in ms. */
function site(
  reads: Partial<Record<ReadId, ReadState>>,
  old: Partial<Record<SourceId, number>> = {}
): Snapshot {
  const base = makeSnapshot();
  const sources = { ...base.sources };
  for (const [id, ms] of Object.entries(old) as [SourceId, number][]) {
    sources[id] = { ...sources[id], refresh: 30, asOf: NOW - ms };
  }
  return { ...base, sources, reads: { ...base.reads, ...reads } };
}
const troubles = (...given: Parameters<typeof site>) => troublesOf(site(...given), OPERATOR);
/** What each line says, whole. */
const said = (...given: Parameters<typeof site>) =>
  troubles(...given)!.lines.map(({ what, age, rest }) => `${what}${age} ${rest}`.trim());

const PROMETHEUS_LOST = 'No charts, no CPU and GPU numbers, and no new alert can fire.';

describe('troublesOf', () => {
  it('is null while all is well, and before anything has answered', () => {
    expect(troubles({})).toBeNull();
    expect(troubles({ pending: { asOf: null, failure: null } })).toBeNull();
  });

  it('says which one is down, since when and what it costs, in red', () => {
    expect(troubles({ pending: failed(12 * MINUTE) })).toEqual({
      intent: 'danger',
      lines: [
        {
          key: 'prometheus down',
          what: 'Prometheus has not answered',
          age: ' for 12 minutes.',
          rest: PROMETHEUS_LOST,
        },
      ],
      others: 'The 5 others answer',
    });
  });

  it('says that one gives old data, in amber', () => {
    expect(troubles({}, { operation: 9 * MINUTE })).toEqual({
      intent: 'warning',
      lines: [
        {
          key: 'operation old',
          what: 'Operation gives old data',
          age: ', 9 minutes old.',
          rest: 'The power states and the BMCs may have changed since.',
        },
      ],
      others: 'The 5 others answer',
    });
  });

  it('does not call silent one whose answers cannot be read', () => {
    expect(said({ alerts: failed(MINUTE, { kind: 'unreadable' }) })).toEqual([
      'Alertmanager has given no answer BBUI can read for 1 minute. The alerts and the silences may have changed since.',
    ]);
  });

  it('gives a refusal in its own words, with the age of the data', () => {
    expect(said({ audit: failed(MINUTE, { kind: 'refused' }) })).toEqual([
      'Your account cannot read Loki. No new data for 1 minute. No logs, and What happened misses the events of the packs.',
    ]);
    // The host list is read every ten minutes: its data is older than the question it refused.
    const message = "The cluster's host list refused a login that BBUI accepts.";
    const refusing = failed(MINUTE, { message, refusedLogin: true }, NOW - 11 * MINUTE);
    expect(said({ inventory: refusing })).toEqual([
      `${message} No new data for 11 minutes. New hosts do not show.`,
    ]);
  });

  it('promises nothing of the data of one that never answered', () => {
    expect(said({ slurmSummary: failed(MINUTE, {}, null) })).toEqual([
      'Slurm has not answered for 1 minute. No data from it yet.',
    ]);
    expect(said({ alerts: failed(MINUTE, { kind: 'refused' }, null) })).toEqual([
      'Your account cannot read Alertmanager. No data from it yet.',
    ]);
    expect(said({ pending: failed(MINUTE, {}, null) })).toEqual([
      `Prometheus has not answered for 1 minute. ${PROMETHEUS_LOST}`,
    ]);
  });

  it('gives no age to a Slurm that its pack never read', () => {
    const text = 'Slurm not read: timeout';
    const base = site({ slurmSummary: { asOf: null, failure: null } });
    const slurm = { ...base.sources.slurm, text };
    const s = { ...base, sources: { ...base.sources, slurm } };
    const [line] = troublesOf(s, OPERATOR)!.lines;
    expect(line).toMatchObject({ what: `${text}.`, age: '', rest: 'No data from it yet.' });
  });

  it('puts those that are down first, and is red with one of them', () => {
    const both = troubles({ audit: failed(HOUR) }, { supervision: 2 * HOUR });
    expect(both).toMatchObject({ intent: 'danger', others: 'The 4 others answer' });
    expect(both!.lines.map(({ what }) => what)).toEqual([
      'Loki has not answered',
      'Supervision gives old data',
    ]);
  });

  describe('of BBUI itself', () => {
    const lost = failed(5 * MINUTE, { toolSince: null });
    const s = (onlyErrors: boolean) => ({
      ...site({ pending: lost, alerts: lost, board: lost }, { operation: HOUR }),
      bbui: { since: NOW - 5 * MINUTE, failedAt: NOW, onlyErrors },
    });

    it('are one line alone, with no service named', () => {
      expect(troublesOf(s(false), OPERATOR)).toEqual({
        intent: 'danger',
        lines: [
          {
            key: 'bbui',
            what: 'BBUI has not answered',
            age: ' for 5 minutes.',
            rest: 'The page shows what it read before, and nothing can be saved.',
          },
        ],
        others: null,
      });
    });

    it('say when it answers with errors alone', () => {
      expect(troublesOf(s(true), OPERATOR)!.lines).toMatchObject([
        {
          what: 'BBUI has given only errors',
          age: ' for 5 minutes.',
          rest: 'The page shows what it read before, and nothing can be saved.',
        },
      ]);
    });

    it('are its error and what it costs, when one read alone gets it', () => {
      const fault = {
        kind: 'unreadable' as const,
        message: 'BBUI had an internal error',
        toolSince: null,
        bbuiError: true as const,
      };
      expect(said({ alerts: failed(2 * MINUTE, fault) })).toEqual([
        'BBUI had an internal error. No new data for 2 minutes. The alerts and the silences may have changed since.',
      ]);
    });
  });

  it('has three lines, and one line for four', () => {
    const three = { pending: failed(MINUTE), audit: failed(HOUR), alerts: failed(SECOND) };
    expect(said(three)).toHaveLength(3);
    const four = { ...three, board: failed(2 * MINUTE) };
    expect(said(four)).toEqual([
      "Alertmanager, Prometheus, Loki and BBUI's store have not answered for 1 hour.",
    ]);
    expect(troubles(four)!.others).toBe('The 3 others answer');
    // True of the silent ones too.
    expect(said({ ...four, board: failed(2 * MINUTE, { kind: 'unreadable' }) })).toEqual([
      "Alertmanager, Prometheus, Loki and BBUI's store have given no answer BBUI can read for 1 hour.",
    ]);
    expect(
      said({ ...three, alerts: failed(SECOND, { kind: 'refused' }), board: failed(1) })
    ).toEqual([
      "Alertmanager, Prometheus, Loki and BBUI's store have given no answer BBUI can read for 1 hour.",
    ]);
  });

  it('names in that line those with old data too', () => {
    const packs = { supervision: 2 * HOUR, operation: 9 * MINUTE, slurm: HOUR };
    expect(said({ audit: failed(MINUTE) }, packs)).toEqual([
      'Loki has not answered for 1 minute. Supervision, Operation and Slurm give old data.',
    ]);
    // A screen reader hears these too.
    expect(troubles({ audit: failed(MINUTE) }, packs)!.lines[0]!.isRestSaid).toBe(true);
    expect(
      said({ audit: failed(MINUTE), pending: failed(HOUR), jobs: failed(1) }, { slurm: HOUR })
    ).toEqual([
      'Prometheus, Loki and slurmrestd have not answered for 1 hour. Slurm gives old data.',
    ]);
  });

  describe('the others', () => {
    it.each<[string, Partial<Record<ReadId, ReadState>>]>([
      ['the host list', { inventory: failed(MINUTE) }],
      ['slurmrestd', { jobs: failed(MINUTE) }],
      ['the store', { board: failed(MINUTE) }],
    ])('are not told of beside %s alone, which is not counted', (_, reads) => {
      expect(troubles(reads)).toMatchObject({ intent: 'danger', others: null });
    });

    it('are not told of while one has not answered yet, nor when none is left', () => {
      const waiting = { asOf: null, failure: null };
      expect(troubles({ pending: failed(MINUTE), audit: waiting })!.others).toBeNull();
      const five = {
        supervisionSummary: failed(MINUTE),
        operationSummary: failed(MINUTE),
        slurmSummary: failed(MINUTE),
        alerts: failed(MINUTE),
        pending: failed(MINUTE),
      };
      expect(troubles(five)!.others).toBe('The other one answers');
      expect(troubles({ ...five, audit: failed(MINUTE) })!.others).toBeNull();
    });

    it('do not count Loki for a viewer', () => {
      const s = site({ pending: failed(MINUTE) });
      expect(troublesOf(s, { canRead: false, hasLoki: true })!.others).toBe('The 4 others answer');
    });
  });
});
