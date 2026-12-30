import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { planContract, storeContract } from '../../src/store/contract';
import { openDatabase } from '../db/database';
import { startStore } from '../testing/store';

const started: Awaited<ReturnType<typeof startStore>>[] = [];
afterEach(async () => {
  for (const store of started.splice(0)) await store.close();
});

const DEPS = { appVersion: '0.0.0', now: () => 0, log: () => {} };

/** The store over HTTP on a new SQLite file, its clock moving `step` ms at each read. */
async function start(step?: number) {
  const store = await startStore(
    (dir) => openDatabase({ engine: 'sqlite', path: join(dir, 'bbui.db') }, DEPS),
    step
  );
  started.push(store);
  return store.harness;
}

storeContract('the store over HTTP on SQLite', () => start());
planContract('the plans over HTTP on SQLite', () => start());

// The contract's clock moves at each read, which hides the order of a tie.
it('of two entries of the same millisecond, the higher id comes first', async () => {
  const h = await start(0);
  const op = h.as({ user: 'jdoe', role: 'operator' });
  const since = h.now();
  const ids: string[] = [];
  // Past 9, where an order of the text would differ.
  for (let note = 1; note <= 11; note += 1) ids.push(await op.addNote([h.free[0]!], `${note}`));
  const { entries } = await op.journal({
    text: '',
    chip: null,
    hosts: [],
    by: null,
    plan: null,
    since,
    offset: 0,
    limit: 50,
  });
  expect(new Set(entries.map((e) => e.created_at)).size).toBe(1);
  expect(entries.map((e) => e.id)).toEqual(ids.reverse());
});

// One key over the server's limits loses the whole report: the client leaves it out.
it('takes a first-seen report at the limits, without the keys over them', async () => {
  const h = await start();
  const op = h.as({ user: 'jdoe', role: 'operator' });
  // 1001 characters, and 2001 bytes in UTF-8.
  const over = ['x'.repeat(1001), '€'.repeat(667)];
  // 1000 characters, and 2000 bytes too for the second.
  const atLimit = ['x'.repeat(1000), 'é'.repeat(1000)];
  const short = Array.from({ length: 4998 }, (_, index) => `c001|reason ${index}`);
  const seen = async () => {
    const now = h.now();
    return Object.keys((await op.board(now - (now % 86_400_000))).first_seen).sort();
  };
  await op.reportFirstSeen(h.now(), [...over, ...atLimit, ...short, 'one more']);
  const all = [...atLimit, ...short, 'one more'];
  expect(await seen()).toEqual([...all].sort());
  // More than one body holds: they go in several, each within the limit.
  const long = short.map((key) => key.padEnd(900, 'x'));
  await op.reportFirstSeen(h.now(), long);
  expect(await seen()).toEqual([...all, ...long].sort());
});
