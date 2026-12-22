import { beforeAll, describe, expect, it } from 'vitest';
import { call, HTTP, lokiLines, PASSWORDS } from './lab';

// Test 5 of the lab: the packs' logins, through Apache. The `refused` audit lines of the two
// refused writes are pinned by the pack handler's unit tests (lab/site/http/supervision.test.ts),
// and the lab asserts them in Loki, where the site sends them as syslog: the runner cannot read
// the site's stdout.

const SUPERVISION = `${HTTP}/webui/supervision`;
const akim = { user: 'akim', password: PASSWORDS.akim };
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

const FORM_MESSAGE =
  'POST, PUT, PATCH and DELETE requests must be sent as JSON (Content-Type: application/json)';

// When this file starts: Loki holds the lines it makes from then on.
let t0 = 0;

beforeAll(() => {
  t0 = Date.now();
});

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

  it('answer their root with a page, after the login', async () => {
    for (const pack of ['supervision', 'operation', 'slurm']) {
      expect((await call(`${HTTP}/webui/${pack}/`)).status, pack).toBe(401);
      const res = await call(`${HTTP}/webui/${pack}/`, akim);
      expect(res.status, pack).toBe(200);
      expect(res.headers.get('content-type'), pack).toBe('text/html; charset=utf-8');
      expect(await res.text(), pack).toContain('href="/lab/"');
    }
    // The page takes its look from the control page's stylesheet, behind the same Apache.
    expect((await call(`${HTTP}/lab/control.css`)).status).toBe(200);
  });

  it('leave the two refused writes in Loki, as the pack prints them', async () => {
    await expect
      .poll(
        async () =>
          (
            await lokiLines(
              '{job="syslog", host="mg1", app="bluebanquise-supervision-api"} |= "result=\\"refused\\""',
              t0
            )
          ).map(({ line }) => line),
        { timeout: 30_000, interval: 1_000 }
      )
      .toEqual(
        expect.arrayContaining([
          'AUDIT user="akim" pack="supervision" action="POST /api/hosts/c001/probe" hosts="" result="refused" job="" message="operator level needed, akim is viewer"\n',
          `AUDIT user="jdoe" pack="supervision" action="POST /api/hosts/c001/probe" hosts="" result="refused" job="" message="${FORM_MESSAGE}"\n`,
        ])
      );
  });
});
