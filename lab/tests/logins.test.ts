import { describe, expect, it } from 'vitest';
import { call, HTTP, PASSWORDS } from './lab';

// Test 5 of the lab: the packs' logins, through Apache. The `refused` audit lines of the two
// refused writes are asserted by the pack handler's unit tests (lab/site/http/supervision.test.ts),
// on the same handler and world: the runner cannot read the site's stdout. From L3 they reach
// Loki, and the lab asserts them there.

const SUPERVISION = `${HTTP}/webui/supervision`;
const akim = { user: 'akim', password: PASSWORDS.akim };
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

const FORM_MESSAGE =
  'POST, PUT, PATCH and DELETE requests must be sent as JSON (Content-Type: application/json)';

describe('the packs behind Apache', () => {
  it('answer no credentials with 401 and the realm', async () => {
    const res = await call(`${SUPERVISION}/api/summary`);
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toBe('Basic realm="BlueBanquise"');
  });

  it('answer a wrong password with 401', async () => {
    const res = await call(`${SUPERVISION}/api/summary`, { user: 'jdoe', password: 'nope' });
    expect(res.status).toBe(401);
  });

  it('give a viewer the summary, and refuse it the hosts and a write with 403', async () => {
    expect((await call(`${SUPERVISION}/api/summary`, akim)).status).toBe(200);
    expect((await call(`${SUPERVISION}/api/hosts`, akim)).status).toBe(403);
    const write = await call(`${SUPERVISION}/api/hosts/c001/probe`, {
      ...akim,
      method: 'POST',
      json: {},
    });
    expect(write.status).toBe(403);
  });

  it('refuse a write sent as a form with 415 and the pack message', async () => {
    const res = await call(`${SUPERVISION}/api/hosts/c001/probe`, {
      ...jdoe,
      method: 'POST',
      form: 'reason=x',
    });
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({ error: FORM_MESSAGE });
  });

  it('probe a host for an operator: 202, then the job succeeds and the host shows the probe', async () => {
    const lastProbe = async (): Promise<string | null> => {
      const res = await call(`${SUPERVISION}/api/hosts/c001`, jdoe);
      expect(res.status).toBe(200);
      const host = (await res.json()) as { summary: { last_probe: string | null } };
      return host.summary.last_probe;
    };
    const before = await lastProbe();

    const res = await call(`${SUPERVISION}/api/hosts/c001/probe`, {
      ...jdoe,
      method: 'POST',
      json: {},
    });
    expect(res.status).toBe(202);
    const { job, url } = (await res.json()) as { job: string; url: string };
    expect(url).toBe(`api/jobs/${job}`);

    await expect
      .poll(
        async () => {
          const state = await call(`${SUPERVISION}/${url}`, jdoe);
          return ((await state.json()) as { state: string }).state;
        },
        { timeout: 15_000, interval: 250 }
      )
      .toBe('success');
    const after = await lastProbe();
    expect(after).not.toBeNull();
    expect(Date.parse(after ?? '')).toBeGreaterThan(before === null ? 0 : Date.parse(before));
  });
});
