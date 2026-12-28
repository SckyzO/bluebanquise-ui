import { afterEach, describe, expect, it } from 'vitest';
import type {
  PackJob,
  SummaryV1,
  SupervisionGroups,
  SupervisionHostConfig,
  SupervisionHostDetail,
  SupervisionHosts,
} from '../../src/data/wire';
import { call, control, HTTP, PASSWORDS, resetWorld, SITE } from './lab';

// What is proposed to the Supervision pack: the probe configuration, two routes (proposal 6 of
// lab/reference/README.md), the probe on a Prometheus query and "not checked" (9 and 10). Through
// Apache, but for the exporter, which has no login and no path there.

const SUPERVISION = `${HTTP}/webui/supervision`;
const akim = { user: 'akim', password: PASSWORDS.akim };
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

describe('the probe configuration behind Apache', () => {
  it('gives an operator the configuration of a host, each setting with its group', async () => {
    const res = await call(`${SUPERVISION}/api/hosts/g042/config`, jdoe);
    expect(res.status).toBe(200);
    const config = (await res.json()) as SupervisionHostConfig;
    expect(config.host).toBe('g042');
    expect(config.probes.ssh_check_fs_usage).toEqual({
      value: '/ 95',
      group: 'rack_g03',
      overrides: [{ group: 'fn_gpu', value: '/ 90' }],
    });
  });

  it('gives an operator the block of each group', async () => {
    const res = await call(`${SUPERVISION}/api/groups`, jdoe);
    expect(res.status).toBe(200);
    const { groups } = (await res.json()) as SupervisionGroups;
    expect(groups).toHaveLength(12);
    expect(groups.find((g) => g.name === 'rack_g03')?.hosts).toHaveLength(16);
  });

  it.each(['api/hosts/g042/config', 'api/groups'])('refuses a viewer %s with 403', async (path) => {
    expect((await call(`${SUPERVISION}/${path}`, akim)).status).toBe(403);
  });

  it.each(['api/hosts/g042/config', 'api/groups'])(
    'answers %s with 401 without a login',
    async (path) => {
      expect((await call(`${SUPERVISION}/${path}`)).status).toBe(401);
    }
  );
});

describe('a probe on a query that could not check', () => {
  const PROBE = 'check_prometheus@node_temperature';
  const HOST = 'g001';
  const EXPORTER = `http://${SITE}:9810/metrics`;

  async function propose(on: boolean): Promise<void> {
    const res = await control('proposed', { on });
    if (res.status !== 200) throw new Error(`proposed: ${res.status} ${await res.text()}`);
  }

  afterEach(async () => {
    await propose(true);
    await resetWorld();
  });

  async function read<T>(path: string): Promise<T> {
    const res = await call(`${HTTP}/webui/${path}`, jdoe);
    if (res.status !== 200) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }

  /** Posts to a pack, and gives its job once it has ended. */
  async function run(pack: string, path: string, json: unknown): Promise<PackJob> {
    const res = await call(`${HTTP}/webui/${pack}/${path}`, { ...jdoe, method: 'POST', json });
    if (res.status !== 202) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    const { job } = (await res.json()) as { job: string };
    const ended = () => read<PackJob>(`${pack}/api/jobs/${job}`);
    await expect
      .poll(async () => (await ended()).state, { timeout: 30_000, interval: 200 })
      .not.toBe('running');
    return ended();
  }

  const answers = async () => {
    const [list, detail, summary, exported] = await Promise.all([
      read<SupervisionHosts>('supervision/api/hosts'),
      read<SupervisionHostDetail>(`supervision/api/hosts/${HOST}`),
      read<SummaryV1>('supervision/api/summary'),
      call(EXPORTER).then((res) => res.text()),
    ]);
    return { list, detail, summary, exported };
  };

  it('is in the host, the list and the exporter, and in none of them with the proposals off', async () => {
    // A node that boots has no temperature in Prometheus, and answers SSH.
    const reset = await run('operation', 'api/power', { action: 'reset', hosts: HOST });
    expect(reset.state).toBe('success');
    const probed = await run('supervision', `api/hosts/${HOST}/probe`, {});
    expect(probed).toMatchObject({
      state: 'success',
      message: `${HOST}: 10 of 11 passed, 1 not checked`,
    });

    const { list, detail, summary, exported } = await answers();
    expect(detail.summary).toMatchObject({ state: 'ok', failed: [], not_checked: [PROBE] });
    expect(detail.probes?.probes[PROBE]).toMatchObject({ exit_code: 3, error: false });
    expect(list.hosts.find(({ host }) => host === HOST)?.not_checked).toEqual([PROBE]);
    expect(list.hosts.filter(({ not_checked }) => not_checked === undefined)).toEqual([]);
    expect(summary.hosts[HOST]).toMatchObject({ state: 'ok', text: 'ok' });
    const labels = `{host="${HOST}",group="fn_gpu",probe="${PROBE}"}`;
    expect(exported).toContain(`bluebanquise_supervision_probe_not_checked${labels} 1\n`);
    expect(exported).not.toContain(`bluebanquise_supervision_probe_ok${labels}`);

    await propose(false);
    const today = await answers();
    const texts = JSON.stringify([today, await read(`supervision/api/jobs/${probed.job}`)]);
    expect(texts).not.toMatch(/check_prometheus|not.checked/);
    expect(texts).toContain(`${HOST}: every probe passed`);
    expect(today.detail.summary).toMatchObject({ state: 'ok', failed: [] });
    expect(Object.keys(today.detail.probes!.probes)).toHaveLength(8);
    expect(today.summary.hosts[HOST]).toMatchObject({ state: 'ok', text: 'ok' });
  });
});
