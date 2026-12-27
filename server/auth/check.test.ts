import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRequest, type AuthDeps, type AuthRequest } from './check';
import { UNKNOWN_USER_HASH, verifyPassword } from './hash';
import { createLoginCache } from './login';
import { createUsersReader } from './users';

const users = createUsersReader(join(__dirname, 'fixtures', 'users'), () => {});
const passwords: Record<string, string> = { alice: 'alice-pw', jdoe: 'jdoe-pw', akim: 'akim-pw' };

const FORM_MESSAGE =
  'POST, PUT, PATCH and DELETE requests must be sent as JSON (Content-Type: application/json)';

function basic(user: string, password: string): string {
  return `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
}

let log: string[];
let verify: ReturnType<typeof vi.fn<AuthDeps['verify']>>;
let deps: AuthDeps;

beforeEach(() => {
  log = [];
  const hashes = new Map([...users()].map(([name, u]) => [u.passwordHash, name]));
  verify = vi.fn(async (hash: string, password: string) => {
    const name = hashes.get(hash);
    return name !== undefined && passwords[name] === password;
  });
  deps = { users, verify, log: (line) => log.push(line) };
});

function req(over: Partial<AuthRequest> = {}): AuthRequest {
  return {
    method: 'GET',
    path: '/api/hosts',
    authorization: basic('jdoe', 'jdoe-pw'),
    contentType: undefined,
    ...over,
  };
}

async function refusal(r: AuthRequest, level: Parameters<typeof checkRequest>[1]) {
  const out = await checkRequest(r, level, deps);
  if (!('refusal' in out)) throw new Error('expected a refusal');
  return out.refusal;
}

describe('401', () => {
  it('answers a missing header as the packs do, with no audit', async () => {
    const r = await refusal(req({ authorization: undefined }), 'viewer');
    expect(r).toEqual({
      status: 401,
      headers: {
        'WWW-Authenticate': 'Basic realm="BlueBanquise"',
        'Content-Type': 'text/html; charset=utf-8',
      },
      body: 'Authentication required\n',
      audit: null,
    });
  });

  it.each([
    'Bearer x',
    'Basic %%%',
    'Basic',
    `Basic ${Buffer.from([0xff, 0xfe]).toString('base64')}`,
    // a valid login with stray text: Buffer would skip it, the packs refuse it
    `${basic('jdoe', 'jdoe-pw')}%`,
    `${basic('jdoe', 'jdoe-pw').slice(0, 12)}%${basic('jdoe', 'jdoe-pw').slice(12)}`,
    // a BOM is part of the name for the packs: an unknown user
    `Basic ${Buffer.from([0xef, 0xbb, 0xbf, ...Buffer.from('jdoe:jdoe-pw')]).toString('base64')}`,
  ])('refuses %s', async (authorization) => {
    expect((await refusal(req({ authorization }), 'viewer')).status).toBe(401);
  });

  it('takes the scheme in any case and a value with no colon as an empty password', async () => {
    const lower = await checkRequest(
      req({ authorization: `basic ${Buffer.from('jdoe:jdoe-pw').toString('base64')}` }),
      'viewer',
      deps
    );
    expect(lower).toEqual({ user: { name: 'jdoe', role: 'operator' } });
    const bare = `Basic ${Buffer.from('jdoe').toString('base64')}`;
    expect((await refusal(req({ authorization: bare }), 'viewer')).status).toBe(401);
    expect(verify).toHaveBeenLastCalledWith(expect.any(String), '', 'jdoe');
  });

  it('splits at the first colon', async () => {
    const out = await checkRequest(
      req({ authorization: basic('jdoe', 'jdoe-pw:more') }),
      'viewer',
      deps
    );
    expect('refusal' in out).toBe(true);
    expect(verify).toHaveBeenLastCalledWith(expect.any(String), 'jdoe-pw:more', 'jdoe');
  });

  it('checks an unknown user against UNKNOWN_USER_HASH, once', async () => {
    const r = await refusal(req({ authorization: basic('mallory', 'x') }), 'viewer');
    expect(r.status).toBe(401);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledWith(UNKNOWN_USER_HASH, 'x', 'mallory');
  });

  it('refuses an unknown user with the password of UNKNOWN_USER_HASH, checked each time', async () => {
    const real = vi.fn((hash: string, password: string) =>
      verifyPassword(hash, password, () => {})
    );
    const cache = createLoginCache({
      verify: real,
      now: () => 0,
      version: () => 1,
      readable: () => true,
      failures: null,
    });
    deps.verify = (hash, password, user) => cache.verify(hash, password, user, null);
    const mallory = req({ authorization: basic('mallory', 'unknown user') });
    expect((await refusal(mallory, 'viewer')).status).toBe(401);
    expect((await refusal(mallory, 'viewer')).status).toBe(401);
    expect(real).toHaveBeenCalledTimes(2);
  });

  it.each(['', 'logout', 'unknown user'])(
    'answers the user logout at once, with no check, whatever its password: "%s"',
    async (password) => {
      const authorization = basic('logout', password);
      const { final, ...r } = await refusal(req({ method: 'POST', authorization }), 'viewer');
      const missing = await refusal(req({ authorization: undefined }), 'viewer');
      expect(r).toEqual(missing);
      expect(final).toBe(true);
      expect(verify).not.toHaveBeenCalled();
      expect(log).toEqual([]);
    }
  );

  it('logs a wrong password', async () => {
    const r = await refusal(req({ authorization: basic('jdoe', 'nope') }), 'viewer');
    expect(r.status).toBe(401);
    expect(r.audit).toBeNull();
    expect(log).toContain("Authentication failed for user 'jdoe'");
  });
});

describe('passing', () => {
  it('lets a user of the level or above through', async () => {
    expect(await checkRequest(req(), 'operator', deps)).toEqual({
      user: { name: 'jdoe', role: 'operator' },
    });
    expect(
      await checkRequest(req({ authorization: basic('alice', 'alice-pw') }), 'operator', deps)
    ).toEqual({
      user: { name: 'alice', role: 'admin' },
    });
  });

  it('lets a user through when no route matched', async () => {
    expect(await checkRequest(req({ path: '/nope' }), null, deps)).toEqual({
      user: { name: 'jdoe', role: 'operator' },
    });
  });
});

describe('415', () => {
  const form = 'application/x-www-form-urlencoded';

  it('refuses a form write and audits it', async () => {
    const r = await refusal(
      req({ method: 'POST', path: '/api/hosts/c001/probe', contentType: form }),
      'operator'
    );
    expect(r.status).toBe(415);
    expect(r.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(r.body).toBe(JSON.stringify({ error: FORM_MESSAGE }));
    expect(r.audit).toEqual({
      user: 'jdoe',
      action: 'POST /api/hosts/c001/probe',
      message: FORM_MESSAGE,
    });
  });

  it('refuses a DELETE with no Content-Type, and a form write to no route', async () => {
    const del = await refusal(req({ method: 'DELETE', path: '/api/x' }), 'operator');
    expect(del.status).toBe(415);
    expect(del.audit?.action).toBe('DELETE /api/x');
    const none = await refusal(req({ method: 'POST', path: '/nope', contentType: form }), null);
    expect(none.status).toBe(415);
    expect(none.audit?.action).toBe('POST /nope');
  });

  it('refuses a form that only reads, without an audit', async () => {
    const r = await refusal(req({ method: 'POST', contentType: form, reads: true }), 'operator');
    expect(r.status).toBe(415);
    expect(r.body).toBe(JSON.stringify({ error: FORM_MESSAGE }));
    expect(r.audit).toBeNull();
  });

  it.each([
    'application/json; charset=utf-8',
    'Application/Merge-Patch+JSON',
    ' application/json ',
  ])('accepts %s', async (contentType) => {
    const out = await checkRequest(req({ method: 'POST', contentType }), 'operator', deps);
    expect(out).toEqual({ user: { name: 'jdoe', role: 'operator' } });
  });

  it('does not ask a read for JSON', async () => {
    const out = await checkRequest(req({ contentType: form }), 'operator', deps);
    expect('user' in out).toBe(true);
  });
});

describe('403', () => {
  const error = 'operator level needed, akim is viewer';
  const akim = basic('akim', 'akim-pw');

  it('refuses a read without an audit', async () => {
    const r = await refusal(req({ authorization: akim }), 'operator');
    expect(r.status).toBe(403);
    expect(r.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(r.body).toBe(JSON.stringify({ error }));
    expect(r.audit).toBeNull();
    expect(log).toContain(`GET /api/hosts refused to akim: operator level needed, user is viewer`);
  });

  it('refuses a JSON write and audits it', async () => {
    const r = await refusal(
      req({
        method: 'POST',
        path: '/api/hosts/c001/probe',
        authorization: akim,
        contentType: 'application/json',
      }),
      'operator'
    );
    expect(r.status).toBe(403);
    expect(r.body).toBe(JSON.stringify({ error }));
    expect(r.audit).toEqual({ user: 'akim', action: 'POST /api/hosts/c001/probe', message: error });
  });

  it('refuses a POST that only reads as a write, without an audit', async () => {
    const r = await refusal(
      req({
        method: 'POST',
        path: '/api/search',
        authorization: akim,
        contentType: 'application/json',
        reads: true,
      }),
      'operator'
    );
    expect(r.status).toBe(403);
    expect(r.body).toBe(JSON.stringify({ error }));
    expect(r.audit).toBeNull();
    expect(log).toEqual([
      'POST /api/search refused to akim: operator level needed, user is viewer',
    ]);
  });

  it('answers 415 before 403', async () => {
    const r = await refusal(
      req({
        method: 'POST',
        authorization: akim,
        contentType: 'application/x-www-form-urlencoded',
      }),
      'operator'
    );
    expect(r.status).toBe(415);
  });
});
