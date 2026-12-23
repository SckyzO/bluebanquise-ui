import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hashPassword, UNKNOWN_USER_HASH, verifyPassword } from './hash';

type Fixture = { password: string; method: string; hash: string };

// Hashes made by Werkzeug 3.1.9 itself, see `made_with` in the file.
const { hashes } = JSON.parse(
  readFileSync(new URL('./fixtures/werkzeug.json', import.meta.url), 'utf8')
) as { hashes: Fixture[] };

const INVALID = 'WebUI user has an invalid password_hash, see bluebanquise_webui_users';

// Runs the check and returns the answer with the lines it logged.
async function check(hash: string, password: string) {
  const lines: string[] = [];
  const ok = await verifyPassword(hash, password, (line) => lines.push(line));
  return { ok, lines };
}

describe('verifyPassword', () => {
  it.each(hashes.map((f) => [`${f.method} for "${f.password}"`, f] as const))(
    'checks a Werkzeug hash: %s',
    async (_n, f) => {
      expect(await check(f.hash, f.password)).toEqual({ ok: true, lines: [] });
      expect((await check(f.hash, 'wrong')).ok).toBe(false);
    }
  );

  it('applies the defaults of a bare scrypt method', async () => {
    const f = hashes[0]!;
    const bare = f.hash.replace(/^scrypt:32768:8:1/, 'scrypt');
    expect(bare.startsWith('scrypt$')).toBe(true);
    expect((await check(bare, f.password)).ok).toBe(true);
  });

  it('knows the hash of an unknown user', async () => {
    expect((await check(UNKNOWN_USER_HASH, 'unknown user')).ok).toBe(true);
  });

  it('says false, without a log line, to what is no hash or another length', async () => {
    expect(await check('nohash', 'x')).toEqual({ ok: false, lines: [] });
    expect(await check('a$b', 'x')).toEqual({ ok: false, lines: [] });
    const f = hashes[2]!;
    expect(await check(`${f.hash}00`, f.password)).toEqual({ ok: false, lines: [] });
    expect(await check(f.hash.slice(0, -2), f.password)).toEqual({ ok: false, lines: [] });
  });

  it.each(['md5$s$v', 'scrypt:1:2$s$v', 'scrypt:3:8:1$s$v', 'pbkdf2:nodigest:1000$s$v'])(
    'logs the one line for the invalid hash %s',
    async (hash) => {
      expect(await check(hash, 'x')).toEqual({ ok: false, lines: [INVALID] });
    }
  );

  // Review Focus 2: the derivation runs on the thread pool, so a timer fires before it ends.
  it('does not block the event loop', async () => {
    const order: string[] = [];
    const done = verifyPassword(hashes[0]!.hash, hashes[0]!.password, () => {}).then(() =>
      order.push('check')
    );
    setTimeout(() => order.push('timer'), 0);
    await done;
    expect(order).toEqual(['timer', 'check']);
  });
});

describe('hashPassword', () => {
  it("writes Werkzeug's scrypt form, with a salt of 16 characters and a key of 64 bytes", async () => {
    expect(await hashPassword('a')).toMatch(/^scrypt:32768:8:1\$[A-Za-z0-9]{16}\$[0-9a-f]{128}$/);
  });

  it('salts two hashes of one password apart', async () => {
    expect(await hashPassword('a')).not.toBe(await hashPassword('a'));
  });

  it('makes a hash that verifyPassword checks', async () => {
    const hash = await hashPassword('pässword:$1');
    expect(await check(hash, 'pässword:$1')).toEqual({ ok: true, lines: [] });
    expect((await check(hash, 'password:$1')).ok).toBe(false);
  });
});
