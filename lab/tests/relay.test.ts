import { describe, expect, it } from 'vitest';
import { JOB_FIELDS } from '../../src/data/normalize/slurmrestd';
import type { AmSilenceV2, SlurmrestdJobs } from '../../src/data/wire';
import { ALERTMANAGER, call, HTTP, PASSWORDS, query } from './lab';

// BBUI in live mode behind Apache: its login, the levels of its relay, and the tools behind it.

const BBUI = `${HTTP}/webui/bbui/`;
const akim = { user: 'akim', password: PASSWORDS.akim };
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

const range = (expr: string, unit: string) => {
  const now = Date.now();
  // Loki's nanoseconds are written from the milliseconds, never computed as numbers past 2^53.
  const [start, end] = [now - 60_000, now].map((ms) =>
    unit === 'ns' ? `${ms}000000` : `${Math.floor(ms / 1000)}`
  );
  return `query=${encodeURIComponent(expr)}&start=${start}&end=${end}`;
};

/** The six paths a viewer reads, then the three that need the operator level. */
const viewerPaths = () => [
  'alertmanager/api/v2/alerts',
  'alertmanager/api/v2/silences',
  'prometheus/api/v1/query?query=up',
  `prometheus/api/v1/query_range?${range('up', 's')}&step=15`,
  'prometheus/api/v1/alerts',
  'prometheus/api/v1/rules?type=alert&exclude_alerts=true',
];
const operatorPaths = () => [
  `loki/loki/api/v1/query_range?${range('{job="syslog"}', 'ns')}`,
  'loki/loki/api/v1/label/app/values',
  'slurmrestd/jobs',
];

describe('BBUI behind Apache', () => {
  it.each(['', 'api/v1/me', 'relay/prometheus/api/v1/query?query=up'])(
    'answers "%s" with 401 and the realm without a login',
    async (path) => {
      const res = await call(`${BBUI}${path}`);
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toBe('Basic realm="BlueBanquise"');
    }
  );

  it('sends its address without the last slash to the page', async () => {
    const res = await call(`${HTTP}/webui/bbui`, akim);
    expect([res.status, res.url]).toEqual([200, BBUI]);
  });

  it('says who is logged in, and when they last read what is new', async () => {
    const res = await call(`${BBUI}api/v1/me`, akim);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user: 'akim', role: 'viewer', last_visit: null });
    const visit = await call(`${BBUI}api/v1/me/last-visit`, { ...akim, method: 'PUT', json: null });
    expect(visit.status).toBe(200);
    const { last_visit } = (await visit.json()) as { last_visit: string };
    expect(Math.abs(Date.parse(last_visit) - Date.now())).toBeLessThan(60_000);
    const after = await call(`${BBUI}api/v1/me`, akim);
    expect(await after.json()).toEqual({ user: 'akim', role: 'viewer', last_visit });
  });

  it('gives its version, its schema and its engine', async () => {
    const res = await call(`${BBUI}api/v1/status`, akim);
    expect(res.status).toBe(200);
    const status: unknown = await res.json();
    expect(status).toMatchObject({ schema: 4, engine: 'sqlite' });
    expect(status).toHaveProperty('version', expect.any(String));
  });

  it('gives a viewer Alertmanager and Prometheus, and refuses it Loki and the jobs', async () => {
    for (const path of viewerPaths()) {
      expect((await call(`${BBUI}relay/${path}`, akim)).status, path).toBe(200);
    }
    for (const path of operatorPaths()) {
      expect((await call(`${BBUI}relay/${path}`, akim)).status, path).toBe(403);
    }
  });

  it('gives an operator every path', async () => {
    for (const path of [...viewerPaths(), ...operatorPaths()]) {
      expect((await call(`${BBUI}relay/${path}`, jdoe)).status, path).toBe(200);
    }
  });

  it('gives the author and the comment of a silence to an operator, not to a viewer', async () => {
    const minute = 60_000;
    const at = (ms: number) => new Date(Date.now() + ms).toISOString();
    const made = await call(`${ALERTMANAGER}/api/v2/silences`, {
      method: 'POST',
      json: {
        matchers: [{ name: 'host', value: 'relay-test', isRegex: false, isEqual: true }],
        startsAt: at(0),
        endsAt: at(minute),
        createdBy: 'jdoe',
        comment: 'DIMM swap',
      },
    });
    expect(made.status).toBe(200);
    const { silenceID } = (await made.json()) as { silenceID: string };
    const seenBy = async (who: typeof akim) => {
      const res = await call(`${BBUI}relay/alertmanager/api/v2/silences`, who);
      const silences = (await res.json()) as AmSilenceV2[];
      return silences.find(({ id }) => id === silenceID)!;
    };
    expect(await seenBy(jdoe)).toMatchObject({ createdBy: 'jdoe', comment: 'DIMM swap' });
    expect(Object.keys(await seenBy(akim)).sort()).toEqual([
      'endsAt',
      'id',
      'matchers',
      'startsAt',
      'status',
      'updatedAt',
    ]);
  });

  it('gives as many series as Prometheus asked directly', async () => {
    const res = await call(`${BBUI}relay/prometheus/api/v1/query?query=up`, akim);
    const { data } = (await res.json()) as { data: { result: unknown[] } };
    expect(data.result.length).toBeGreaterThan(0);
    expect(data.result).toHaveLength((await query('up')).length);
  });

  it('gives a viewer the alert rules of Prometheus', async () => {
    const res = await call(`${BBUI}relay/prometheus/api/v1/rules?type=alert`, akim);
    const { data } = (await res.json()) as { data: { groups: { rules: { type: string }[] }[] } };
    const types = data.groups.flatMap((g) => g.rules.map((r) => r.type));
    expect(new Set(types)).toEqual(new Set(['alerting']));
  });

  // The lab's slurmrestd gives a job that is over and the working directory of each.
  it('gives the running and pending jobs of slurmrestd, with the fields of the pages alone', async () => {
    const res = await call(`${BBUI}relay/slurmrestd/jobs`, jdoe);
    expect(res.status).toBe(200);
    const { jobs } = (await res.json()) as SlurmrestdJobs;
    expect(jobs.length).toBeGreaterThan(0);
    const fields = Object.keys(JOB_FIELDS).sort();
    for (const job of jobs) {
      expect(Object.keys(job).sort()).toEqual(fields);
      expect(['RUNNING', 'PENDING']).toContain(job.job_state[0]);
    }
  });

  it('answers a path off its list with 404', async () => {
    const res = await call(`${BBUI}relay/prometheus/api/v1/targets`, jdoe);
    expect(res.status).toBe(404);
  });

  // The server's own are outside its base path, so Apache does not publish them.
  it.each(['metrics', 'readyz'])('has the page at "%s", behind the login', async (path) => {
    expect((await call(`${BBUI}${path}`)).status).toBe(401);
    const res = await call(`${BBUI}${path}`, akim);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    expect(await res.text()).toContain('<meta name="bbui-mode" content="live"');
  });
});
