import { describe, expect, it } from 'vitest';
import { call, HTTP, PASSWORDS } from './lab';

// BBUI's limit of failed logins. The lab's users.yml sets none, so it is the packs' own, 10 in 300 s:
// the client refused here is an address of this test alone, which it gives BBUI as Apache would.
// Through Apache, the client would be the runner, and every test after this one refused with it.

const PATH = '/webui/bbui/api/v1/me';
/** BBUI's own port, as Apache reaches it. */
const DIRECT = `http://bbui:8099${PATH}`;
const CLIENT = '192.0.2.10';
const headers = { 'X-Forwarded-For': CLIENT };
const akim = { user: 'akim', password: PASSWORDS.akim };

describe('ten failed logins of one client', () => {
  it('have it refused with a 429, and nobody else', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await call(DIRECT, { user: 'akim', password: `wrong ${i}`, headers });
      expect(res.status).toBe(401);
    }
    const refused = await call(DIRECT, { ...akim, headers });
    expect(refused.status).toBe(429);
    const seconds = refused.headers.get('retry-after');
    expect(Number(seconds)).toBeGreaterThan(0);
    expect(Number(seconds)).toBeLessThanOrEqual(300);
    expect(await refused.json()).toEqual({
      error: `Too many failed logins from ${CLIENT}, try again in ${seconds} seconds`,
    });

    expect(
      (await call(DIRECT, { ...akim, headers: { 'X-Forwarded-For': '192.0.2.20' } })).status
    ).toBe(200);
    // Apache adds the runner's address behind what the runner wrote: that one counts.
    expect((await call(`${HTTP}${PATH}`, { ...akim, headers })).status).toBe(200);
  });

  it('do not count for the user logout', async () => {
    const logout = { user: 'logout', password: 'logout' };
    const kept = await call(`${HTTP}${PATH}`, logout);
    expect(kept.status).toBe(401);
    expect(kept.headers.get('www-authenticate')).toBe('Basic realm="BlueBanquise"');
    // The Log out button, whose header Apache passes on.
    const button = { ...logout, headers: { 'X-BlueBanquise-Logout': '1' } };
    const res = await call(`${HTTP}${PATH}`, button);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ message: 'Logged out' });
  });
});
