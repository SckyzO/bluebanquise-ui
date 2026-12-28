import { describe, expect, it } from 'vitest';
import type {
  BbuiBoard,
  BbuiHostRecord,
  BbuiJournalPage,
  BbuiLogbookEntry,
  BbuiNote,
  BbuiThread,
} from '../../src/data/wire';
import { call, control, HTTP, PASSWORDS, resetWorld } from './lab';

// BBUI's store behind Apache: what it keeps, who may write, and what the scenarios leave in it.

const API = `${HTTP}/webui/bbui/api/v1/`;
const akim = { user: 'akim', password: PASSWORDS.akim };
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };
const alice = { user: 'alice', password: PASSWORDS.alice };

const today = () => `${new Date().toISOString().slice(0, 10)}T00:00:00Z`;
const board = (headers: Record<string, string> = {}) =>
  call(`${API}board?today=${today()}`, { ...akim, headers });
const post = (path: string, json: unknown, who = jdoe) =>
  call(`${API}${path}`, { ...who, method: 'POST', json });

async function hostRecord(host: string): Promise<BbuiHostRecord> {
  const res = await call(`${API}hosts/${host}`, jdoe);
  expect(res.status).toBe(200);
  return (await res.json()) as BbuiHostRecord;
}

describe("BBUI's store behind Apache", () => {
  it('gives a viewer the board, and takes no note from them', async () => {
    const res = await board();
    expect(res.status).toBe(200);
    expect(((await res.json()) as BbuiBoard).me.user).toBe('akim');
    expect((await post('notes', { hosts: 'c017', text: 'Fan noisy' }, akim)).status).toBe(403);
  });

  it("keeps a note, on the host's record and in the journal", async () => {
    const text = 'Fan 3 noisy, to watch';
    const res = await post('notes', { hosts: 'c[017-018]', text });
    expect(res.status).toBe(201);
    const note = (await res.json()) as BbuiNote;
    expect(note).toMatchObject({ hosts: 'c[017-018]', text, author: 'jdoe' });
    expect((await hostRecord('c018')).notes).toContainEqual(note);

    const found = await call(`${API}journal?hosts=c017&chip=notes`, jdoe);
    const { entries } = (await found.json()) as BbuiJournalPage;
    expect(entries.find(({ id }) => id === note.id)).toMatchObject({ kind: 'note', text });
  });

  it('takes the text out of a note for an admin, and for nobody else', async () => {
    const text = 'its password is Winter26!';
    const { id } = (await (await post('notes', { hosts: 'c020', text })).json()) as BbuiNote;
    const reason = 'it held a password';
    const refused = await post(`entries/${id}/redact`, { reason });
    expect(refused.status).toBe(403);
    expect((await hostRecord('c020')).notes[0]).toMatchObject({ id, text, redacted: null });

    const res = await post(`entries/${id}/redact`, { reason }, alice);
    expect(res.status).toBe(200);
    const left = { id, text: null, author: 'jdoe', redacted: { by: 'alice', reason } };
    expect(await res.json()).toMatchObject(left);
    expect((await hostRecord('c020')).notes[0]).toMatchObject(left);
    const found = await call(`${API}journal?hosts=c020`, jdoe);
    const page = await found.text();
    expect(page).not.toContain(text);
    expect((JSON.parse(page) as BbuiJournalPage).entries[0]).toMatchObject({
      kind: 'removal',
      action: 'Removed the text of a note by jdoe',
      text: reason,
      author: 'alice',
    });

    const again = await post(`entries/${id}/redact`, { reason }, alice);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: 'Already removed by alice' });
  });

  // Apache refuses a request line over 8190 characters: a search has its nodes in the body.
  it('finds a note again among more nodes than an address holds', async () => {
    const res = await post('notes', { hosts: 'c019', text: 'Fan 1 replaced' });
    expect(res.status).toBe(201);
    const { id, created_at: since } = (await res.json()) as BbuiNote;
    const scattered = Array.from({ length: 2000 }, (_, index) => `x${1000 + 2 * index}`);
    const hosts = [...scattered, 'c019'].join(',');
    expect(hosts.length).toBeGreaterThan(8190);

    const found = await post('journal/search', { hosts, since });
    expect(found.status).toBe(200);
    const { entries } = (await found.json()) as BbuiJournalPage;
    expect(entries.map((entry) => entry.id)).toContain(id);

    const thread = await post('thread/search', { hosts, since });
    expect(thread.status).toBe(200);
    expect(((await thread.json()) as BbuiThread).entries.map((entry) => entry.id)).toContain(id);
  });

  it('refuses a host that the federator does not list', async () => {
    const res = await post('notes', { hosts: 'c999', text: 'Fan noisy' });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'c999 is not in the inventory' });
  });

  it('lets the client read the refusal of a body over 1 MiB', async () => {
    // With its two quotes, 1 MiB and one byte.
    const res = await post('notes', 'x'.repeat(1_048_575));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'The body is over 1048576 bytes.' });
  });

  // `mod_deflate` adds -gzip to the tag of what it compresses. This Apache leaves the API as it is,
  // but another site's may not.
  it.each([
    ['as it gave it', (tag: string) => tag],
    ['as an Apache that compresses it does', (tag: string) => tag.replace(/"$/, '-gzip"')],
  ])('answers 304 to its own tag, %s', async (_, sent) => {
    // The tag holds the minute, which may turn between the two requests.
    await expect
      .poll(async () => {
        const tag = (await board({ 'Accept-Encoding': 'gzip' })).headers.get('etag');
        expect(tag).toMatch(/^".+"$/);
        const again = await board({ 'If-None-Match': sent(tag!) });
        return [again.status, await again.text()];
      })
      .toEqual([304, '']);
  });
});

describe('the gpu scenario', () => {
  const next = async () => {
    const res = await control('scenario/next', {});
    expect(await res.json()).toMatchObject({ error: null });
  };

  it("leaves jdoe's claim on g042, then the swap in its logbook", async () => {
    await resetWorld();
    try {
      expect((await hostRecord('g042')).claim).toBeNull();
      expect((await control('scenario', { id: 'gpu' })).status).toBe(200);
      // The fifth step is "Operator acknowledges and starts maintenance".
      for (let step = 1; step <= 5; step++) await next();
      await expect.poll(async () => (await hostRecord('g042')).claim?.user).toBe('jdoe');

      await next();
      const swap: Partial<BbuiLogbookEntry> = {
        text: 'GPU 2 swapped',
        serial: '1652GPU0042',
        ticket: 'RMA #4471',
        author: 'jdoe',
      };
      await expect
        .poll(async () => (await hostRecord('g042')).logbook)
        .toEqual([expect.objectContaining(swap)]);
    } finally {
      await post('claims/release', { hosts: 'g042' });
      await resetWorld();
    }
  });
});
