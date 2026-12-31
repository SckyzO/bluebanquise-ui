import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Host, Snapshot } from '../../src/data/model';
import { CommitUnknown, openDatabase, Outage, type Database } from '../db/database';
import { createRepository, type Repository } from '../db/repository';
import { createClaimStep } from './claims';
import { createLease, LeaseLost, type Lease } from './lease';
import { DEFAULT_ALERTS, DEFAULT_HOST_RULES } from '../../src/data/alertRules';
import type { Answer, WorkerPack } from './packs';
import { createReads, type Seen } from './reads';

const T0 = 1_766_000_000_000;
const MINUTE = 60_000;

const OK = { packs: { supervision: 'ok' }, slurm: null } as const;
const FAILED = { packs: { supervision: 'error' }, slurm: null } as const;
const NODE = { packs: { supervision: 'ok', slurm: 'ok' }, slurm: 'idle' } as const;
type Said = Record<string, Pick<Host, 'packs' | 'slurm'>>;

describe('createClaimStep', () => {
  let dir: string;
  let db: Database;
  let repository: Repository;
  let lease: Lease;
  let step: ReturnType<typeof createClaimStep>;
  let audits: string[];
  let at: number;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'bbui-claims-'));
    at = T0;
    audits = [];
    const deps = { appVersion: '0.5.0', now: () => at, log: () => {} };
    db = await openDatabase({ engine: 'sqlite', path: join(dir, 'bbui.db') }, deps);
    repository = createRepository(db, () => {});
    lease = createLease({ repository, holder: 'a', now: () => at });
    await lease.hold();
    step = createClaimStep({
      lease,
      repository,
      now: () => at,
      audit: (line) => void audits.push(line),
    });
  });
  afterEach(async () => {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const take = (hosts: string[], by = 'jdoe') =>
    repository.write((rows) => rows.addClaim({ hosts, by, since: at }));

  /** What a round that begins now has seen. */
  function seenNow(hosts: Said, more: { dataAt?: Seen['dataAt']; alerting?: string[] } = {}): Seen {
    const { alerting = [], ...rest } = more;
    const snapshot = {
      hosts: Object.entries(hosts).map(([name, host]) => ({ name, ...host })),
      sources: { supervision: { asOf: at }, slurm: { asOf: at } },
      reads: { slurmSummary: { asOf: at, failure: null } },
    } as unknown as Snapshot;
    const startedAt = at;
    return {
      snapshot,
      startedAt,
      alerting: new Set(alerting),
      dataAt: () => startedAt,
      unwell: '',
      withLists: async () => null,
      ...rest,
    };
  }

  /**
   * Rounds every 30 s, from now, for as long, each after the lease is renewed. The time is then the
   * one of the next round.
   */
  async function rounds(ms: number, seen: () => Seen | null | Promise<Seen | null>): Promise<void> {
    for (const end = at + ms; at < end; at += MINUTE / 2) {
      expect(await lease.hold()).toBe(true);
      await step(await seen());
    }
  }
  const held = async () => (await repository.claims()).map(({ id }) => id);

  it('ends a claim once its nodes have been clear for 2 minutes', async () => {
    await take(['c017', 'c018']);
    const other = await take(['c019'], 'alice');
    const seen = () => seenNow({ c017: OK, c018: NODE, c019: FAILED });
    await rounds(2 * MINUTE, seen);
    expect(await held()).toEqual(['c-1', 'c-2']);
    expect(audits).toEqual([]);
    await step(seen());
    expect(await repository.claims()).toEqual([other]);
    expect(await repository.entriesSince(0)).toEqual([
      expect.objectContaining({
        kind: 'claim',
        hosts: ['c017', 'c018'],
        action: 'ended',
        text: 'Back in production',
        by: 'bbui',
        at: T0 + 2 * MINUTE,
      }),
    ]);
    expect(await repository.revision()).toBe(1);
    expect(audits).toEqual([
      'AUDIT user="bbui" pack="bbui" action="claim.end" hosts="c[017-018]" result="ok" job="" message="c-1"',
    ]);
  });

  it('ends two claims in one move of the revision', async () => {
    await take(['c017']);
    await take(['c018'], 'alice');
    await rounds(2.5 * MINUTE, () => seenNow({ c017: OK, c018: OK }));
    expect(await held()).toEqual([]);
    expect(await repository.entriesSince(0)).toHaveLength(2);
    expect(await repository.revision()).toBe(1);
    expect(audits).toHaveLength(2);
  });

  it('counts a round once, however many ticks see it', async () => {
    await take(['c017']);
    const seen = seenNow({ c017: OK });
    for (; at <= T0 + 5 * MINUTE; at += 10_000) await step(seen);
    expect(await held()).toEqual(['c-1']);
  });

  it.each<[string, () => Seen | null]>([
    ['one node of two is not clear', () => seenNow({ c017: OK, c018: FAILED })],
    ['a node is unknown', () => seenNow({ c017: OK, c018: { ...OK, packs: {} } })],
    ['a node has left the inventory', () => seenNow({ c017: OK })],
    ['an alert is on a node', () => seenNow({ c017: OK, c018: OK }, { alerting: ['c018'] })],
    ['a source does not answer', () => null],
  ])('starts the 2 minutes again when %s', async (_, broken) => {
    await take(['c017', 'c018']);
    const seen = () => seenNow({ c017: OK, c018: OK });
    await rounds(1.5 * MINUTE, seen);
    await step(broken());
    at += MINUTE / 2;
    await rounds(2 * MINUTE, seen);
    expect(await held()).toEqual(['c-1']);
    await step(seen());
    expect(await held()).toEqual([]);
  });

  it('starts them again after a time with no round', async () => {
    await take(['c017']);
    const seen = () => seenNow({ c017: OK });
    await rounds(1.5 * MINUTE, seen);
    // Another server had the lease, or the machine slept.
    at += 5 * MINUTE;
    await step(seen());
    await step(null);
    expect(await held()).toEqual(['c-1']);
    // A clock that was set back does not count for a long time either.
    at -= 60 * MINUTE;
    await step(seen());
    expect(await held()).toEqual(['c-1']);
  });

  it('a long drain: a claim does not end on data from before it shows', async () => {
    await take(['c017']);
    const readAt = T0 + MINUTE;
    // The pack does not read Slurm again while it drains the node: its data stays at 1 min.
    const during = () => seenNow({ c017: NODE }, { dataAt: () => Math.min(at, readAt) });
    await rounds(4 * MINUTE, during);
    expect(await held()).toEqual(['c-1']);
    await rounds(3 * MINUTE, () => seenNow({ c017: { ...NODE, slurm: 'drain' } }));
    expect(await held()).toEqual(['c-1']);
  });

  it('waits for data from 2 minutes after the claim', async () => {
    await take(['c017']);
    let dataAt = T0 + 2 * MINUTE - 1;
    const seen = () => seenNow({ c017: NODE }, { dataAt: () => dataAt });
    await rounds(3 * MINUTE, seen);
    await rounds(MINUTE / 2, seen);
    expect(await held()).toEqual(['c-1']);
    dataAt += 1;
    await step(seen());
    expect(await held()).toEqual([]);
  });

  it('Alertmanager restarts: an empty list for 90 s ends nothing', async () => {
    await take(['c017']);
    const alerting = () => seenNow({ c017: OK }, { alerting: ['c017'] });
    await rounds(5 * MINUTE, alerting);
    await rounds(1.5 * MINUTE, () => seenNow({ c017: OK }));
    await rounds(5 * MINUTE, alerting);
    expect(await held()).toEqual(['c-1']);
  });

  it('leaves alone a claim that somebody ended or took over meanwhile', async () => {
    const [claim] = [await take(['c017', 'c018'])];
    const seen = () => seenNow({ c017: OK, c018: OK });
    await rounds(2 * MINUTE, seen);
    // Between the read of the claims and the write.
    const { asLeader } = lease;
    lease.asLeader = async (work) => {
      await repository.write(async (rows) => {
        await rows.leaveClaims(claim.hosts, [claim]);
        await rows.addClaim({ hosts: claim.hosts, by: 'alice', since: at });
      });
      return asLeader(work);
    };
    await step(seen());
    expect(await held()).toEqual(['c-2']);
    expect(await repository.revision()).toBe(0);
    expect(await repository.entriesSince(0)).toEqual([]);
    expect(audits).toEqual([]);
  });

  it('starts them again when the claims could not be read', async () => {
    await take(['c017']);
    const seen = () => seenNow({ c017: OK });
    await rounds(1.5 * MINUTE, seen);
    // An alert that nobody looked at: it is over by the next round.
    const { claims } = repository;
    repository.claims = () => Promise.reject(new Outage('gone'));
    await expect(step(seenNow({ c017: OK }, { alerting: ['c017'] }))).rejects.toThrow('gone');
    repository.claims = claims;
    at += MINUTE / 2;
    await rounds(2 * MINUTE, seen);
    expect(await held()).toEqual(['c-1']);
    await step(seen());
    expect(await held()).toEqual([]);
  });

  it('starts them again after another server had the lease, however short', async () => {
    await take(['c017']);
    const seen = () => seenNow({ c017: OK });
    await rounds(1.5 * MINUTE, seen);
    const other = createLease({ repository, holder: 'b', now: () => at + MINUTE });
    expect(await other.hold()).toBe(true);
    await other.release();
    expect(await lease.hold()).toBe(true);
    await rounds(2 * MINUTE, seen);
    expect(await held()).toEqual(['c-1']);
    await step(seen());
    expect(await held()).toEqual([]);
  });

  it('ends nothing on a round that has grown old, as after a machine that slept', async () => {
    await take(['c017']);
    const seen = () => seenNow({ c017: OK });
    await rounds(2 * MINUTE, seen);
    const { claims } = repository;
    repository.claims = async () => {
      const found = await claims();
      at += 1.5 * MINUTE + 1;
      return found;
    };
    await step(seen());
    repository.claims = claims;
    expect(await held()).toEqual(['c-1']);
    expect(audits).toEqual([]);
  });

  it('writes nothing without the lease', async () => {
    await take(['c017']);
    const seen = () => seenNow({ c017: OK });
    await rounds(2 * MINUTE, seen);
    await lease.release();
    await expect(step(seen())).rejects.toBeInstanceOf(LeaseLost);
    expect(await held()).toEqual(['c-1']);
    expect(audits).toEqual([]);
  });

  it('has an audit line for an end that the database did not confirm', async () => {
    const error = new CommitUnknown('gone');
    await take(['c017', 'c018']);
    const seen = () => seenNow({ c017: OK, c018: OK });
    await rounds(2 * MINUTE, seen);
    lease.asLeader = () => Promise.reject(error);
    await expect(step(seen())).rejects.toBe(error);
    expect(audits).toEqual([
      'AUDIT user="bbui" pack="bbui" action="claim.end" hosts="c[017-018]" result="failed" job="" message="c-1, not confirmed, it may have been saved"',
    ]);
  });

  describe('on the real reads', () => {
    const NOT_FOUND: Answer<unknown> = { silent: 'the packs answered 404', notFound: true };
    const SILENT: Answer<unknown> = { silent: 'the packs do not answer: ECONNREFUSED' };
    const down = () => new Response('', { status: 503 });
    const FIRING = {
      labels: { alertname: 'NodeDown', host: 'c017' },
      annotations: {},
      state: 'firing',
      activeAt: '2025-12-17T00:00:00Z',
      value: '1',
    };

    /** What each source answers now. The packs' data is of now. */
    function site(isViewer = false) {
      const summary = (pack: string, text: string): Answer<unknown> => {
        const as_of = at / 1000;
        const host = { state: 'ok', text, url: 'hosts/c017', as_of };
        const cluster = { state: 'ok', text: '1 ok' };
        // Supervision answers every 30 minutes at most, as on a site.
        const refresh = pack === 'supervision' ? 1800 : 30;
        const body = {
          contract: 1,
          pack,
          version: '1',
          as_of,
          refresh,
          cluster,
          hosts: { c017: host },
        };
        return { status: 200, body };
      };
      const answers = {
        cluster: (): Answer<unknown> => ({
          status: 200,
          body: { hosts: [{ host: 'c017', group: 'compute' }] },
        }),
        supervision: () => summary('supervision', 'ok'),
        slurm: () => summary('slurm', 'idle'),
        alertmanager: () => Response.json([]),
        prometheus: () => Response.json({ status: 'success', data: { alerts: [] as unknown[] } }),
      };
      const reads = createReads({
        packs: {
          get: async (pack: WorkerPack, path: string) =>
            (isViewer && pack !== 'cluster' && path !== 'api/summary'
              ? { silent: 'bbui needs the operator level.' }
              : answers[pack]()) as Answer<never>,
          send: async () => ({ silent: 'no write here' }),
          fault: () => null,
        },
        alertmanager: 'http://am:9093',
        prometheus: 'http://prom:9090',
        fetch: async (url) =>
          String(url).startsWith('http://am') ? answers.alertmanager() : answers.prometheus(),
        rules: { ...DEFAULT_HOST_RULES, ...DEFAULT_ALERTS },
        now: () => at,
        log: () => {},
        stop: new AbortController().signal,
      });
      /** Rounds every 30 s, from now, for as long. */
      const run = (ms: number) => rounds(ms, () => reads.read());
      return { answers, run };
    }
    type Site = ReturnType<typeof site>;

    const silences: [string, (answers: Site['answers']) => void][] = [
      ['the federator', (answers) => (answers.cluster = () => SILENT)],
      ['Supervision', (answers) => (answers.supervision = () => SILENT)],
      ['Slurm', (answers) => (answers.slurm = () => SILENT)],
      ['Alertmanager', (answers) => (answers.alertmanager = down)],
      ['Prometheus', (answers) => (answers.prometheus = down as never)],
      ['Supervision with 404s', (answers) => (answers.supervision = () => NOT_FOUND)],
      ['Slurm with 404s', (answers) => (answers.slurm = () => NOT_FOUND)],
      [
        'a controller that the Slurm pack can read',
        (answers) => {
          const last = answers.slurm() as { status: number; body: object };
          const cluster = { state: 'error', text: 'Slurm not read: sinfo failed' };
          // The pack goes on with the states it read last.
          answers.slurm = () => ({ ...last, body: { ...last.body, cluster } });
        },
      ],
    ];

    it.each(silences)('no claim ends while %s is silent', async (_, silence) => {
      const { answers, run } = site();
      await take(['c017']);
      await run(MINUTE);
      silence(answers);
      await run(10 * MINUTE);
      expect(await held()).toEqual(['c-1']);
    });

    it.each(silences)('one round without %s starts the 2 minutes again', async (_, silence) => {
      const { answers, run } = site();
      const before = { ...answers };
      await take(['c017']);
      await run(1.5 * MINUTE);
      silence(answers);
      await run(MINUTE / 2);
      Object.assign(answers, before);
      await run(2 * MINUTE);
      expect(await held()).toEqual(['c-1']);
      await run(MINUTE / 2);
      expect(await held()).toEqual([]);
    });

    it('an account of level viewer still ends claims', async () => {
      const { run } = site(true);
      await take(['c017']);
      await run(2.5 * MINUTE);
      expect(await held()).toEqual([]);
    });

    it.each(['slurm', 'supervision'] as const)(
      'a site without %s ends its claims',
      async (pack) => {
        const { answers, run } = site();
        answers[pack] = () => NOT_FOUND;
        await take(['c017']);
        // The first 404 may be an accident: that round does not count.
        await run(2.5 * MINUTE);
        expect(await held()).toEqual(['c-1']);
        await run(MINUTE / 2);
        expect(await held()).toEqual([]);
      }
    );

    it('Prometheus stops: a claim that an alert alone holds does not end', async () => {
      const { answers, run } = site();
      const up = answers.prometheus;
      const labels = FIRING.labels;
      answers.prometheus = () =>
        Response.json({ status: 'success', data: { alerts: [FIRING] as unknown[] } });
      answers.alertmanager = () =>
        Response.json([
          {
            fingerprint: 'f1',
            labels,
            annotations: {},
            startsAt: FIRING.activeAt,
            status: { state: 'active', silencedBy: [], inhibitedBy: [] },
          },
        ] as never[]);
      await take(['c017']);
      await run(5 * MINUTE);
      answers.prometheus = down as never;
      await run(5 * MINUTE);
      // Nobody sends the alert any more: Alertmanager lets it go.
      answers.alertmanager = () => Response.json([]);
      await run(20 * MINUTE);
      expect(await held()).toEqual(['c-1']);
      // It starts again, and its rule waits for its `for` before the alert fires.
      answers.prometheus = () =>
        Response.json({
          status: 'success',
          data: { alerts: [{ ...FIRING, state: 'pending' }] as unknown[] },
        });
      await run(10 * MINUTE);
      expect(await held()).toEqual(['c-1']);
      answers.prometheus = up;
      await run(2.5 * MINUTE);
      expect(await held()).toEqual([]);
    });
  });
});
