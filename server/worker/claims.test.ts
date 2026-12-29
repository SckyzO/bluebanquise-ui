import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Host, Snapshot } from '../../src/data/model';
import { openDatabase, type Database } from '../db/database';
import { createRepository, type Repository } from '../db/repository';
import { createClaimStep } from './claims';
import { createLease, LeaseLost, type Lease } from './lease';
import type { Seen } from './reads';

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
  function seenNow(hosts: Said, more: Partial<Seen> & { alerting?: string[] } = {}): Seen {
    const { alerting = [], ...rest } = more;
    const snapshot = {
      hosts: Object.entries(hosts).map(([name, host]) => ({ name, ...host })),
      alerts: alerting.map((host) => ({ host, state: 'firing' })),
      sources: { supervision: { asOf: at }, slurm: { asOf: at } },
      reads: { slurmSummary: { asOf: at, failure: null } },
    } as unknown as Snapshot;
    const startedAt = at;
    return { snapshot, startedAt, alerts: true, dataAt: () => startedAt, ...rest };
  }

  /** Rounds every 30 s, from now, for as long. The time is then the one of the next round. */
  async function rounds(ms: number, seen: () => Seen): Promise<void> {
    for (const end = at + ms; at < end; at += MINUTE / 2) await step(seen());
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

  it.each<[string, (seen: () => Seen) => Seen | null]>([
    ['one node of two is not clear', () => seenNow({ c017: OK, c018: FAILED })],
    ['a node is unknown', () => seenNow({ c017: OK, c018: { ...OK, packs: {} } })],
    ['a node has left the inventory', () => seenNow({ c017: OK })],
    ['an alert is on a node', () => seenNow({ c017: OK, c018: OK }, { alerting: ['c018'] })],
    ['Alertmanager does not answer', (seen) => ({ ...seen(), alerts: false })],
  ])('starts the 2 minutes again when %s', async (_, broken) => {
    await take(['c017', 'c018']);
    const seen = () => seenNow({ c017: OK, c018: OK });
    await rounds(1.5 * MINUTE, seen);
    await step(broken(seen));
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
    let dataAt: number | null = null;
    const seen = () => seenNow({ c017: NODE }, { dataAt: () => dataAt });
    await rounds(3 * MINUTE, seen);
    dataAt = T0 + 2 * MINUTE - 1;
    await rounds(MINUTE / 2, seen);
    expect(await held()).toEqual(['c-1']);
    dataAt += 1;
    await rounds(MINUTE / 2, seen);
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

  it('writes nothing without the lease', async () => {
    await take(['c017']);
    const seen = () => seenNow({ c017: OK });
    await rounds(2 * MINUTE, seen);
    await lease.release();
    await expect(step(seen())).rejects.toBeInstanceOf(LeaseLost);
    expect(await held()).toEqual(['c-1']);
    expect(audits).toEqual([]);
  });
});
