import { beforeAll, describe, expect, it } from 'vitest';
import { activeTargets, call, CONTROL, control, HTTP, query, resetWorld } from './lab';

// Test 1 of the lab: the chain is up. Every target is scraped through the site's aliases, the
// labels are the ones of the render, and the only host not answering is the one the world says.

// Two polls of 60 s each, one after the other, and the calls around them.
const WHO_IS_DOWN_TIMEOUT = 150_000;

beforeAll(resetWorld);

describe('the control API', () => {
  it.each([
    ['from the runner', `${CONTROL}/lab/api/health`],
    ['through Apache', `${HTTP}/lab/api/health`],
  ])('answers its health %s', async (_where, url) => {
    expect((await call(url)).status).toBe(200);
  });
});

describe('the targets', () => {
  it('are 1044, with the counts of the render', async () => {
    const { activeTargets: targets } = await activeTargets();
    const count = (re: RegExp) => targets.filter((t) => re.test(t.labels.job)).length;
    expect(count(/_node_exporter$/)).toBe(488);
    expect(count(/^fn_gpu_dcgm_exporter$/)).toBe(64);
    expect(count(/^ipmi_/)).toBe(488);
    for (const job of [
      'slurm_exporter',
      'bluebanquise_supervision',
      'prometheus_master',
      'alertmanager',
    ]) {
      expect(count(new RegExp(`^${job}$`)), job).toBe(1);
    }
    expect(targets).toHaveLength(1044);
  });

  it('carry the labels of the inventory', async () => {
    const { activeTargets: targets } = await activeTargets();
    const c001 = targets.find((t) => t.labels.instance === 'c001:9100');
    expect(c001?.labels).toMatchObject({
      instance: 'c001:9100',
      job: 'fn_compute_node_exporter',
      host: 'c001',
      fn: 'fn_compute',
      rack: 'r01',
      cluster: 'atlas',
    });
    const bmc = targets.find((t) => t.labels.instance === 'c129-bmc');
    expect(bmc?.labels).toMatchObject({
      instance: 'c129-bmc',
      job: 'ipmi_hw_supermicro_as2125',
      host: 'c129',
    });
    const slurm = targets.find((t) => t.labels.job === 'slurm_exporter');
    expect(slurm).toBeDefined();
    expect(slurm?.labels).not.toHaveProperty('host');
  });
});

describe('who is down', () => {
  it(
    'is the host the world does not answer for, and nothing else',
    async () => {
      const res = await control('expected');
      expect(res.status).toBe(200);
      const { not_answering } = (await res.json()) as { not_answering: string[] };
      expect(not_answering).toEqual(['c212']);

      // One scrape of every target first: an `up` series each, so that "none down" is not "none yet".
      await expect
        .poll(async () => (await query('count(up)'))[0]?.value[1], {
          timeout: 60_000,
          interval: 2_000,
        })
        .toBe('1044');
      await expect
        .poll(
          async () =>
            (await query('up{job=~".+_node_exporter"} == 0')).map((s) => s.metric.host).sort(),
          { timeout: 60_000, interval: 2_000 }
        )
        .toEqual(not_answering);
      expect(await query('up{job=~"ipmi_.+|fn_gpu_dcgm_exporter"} == 0')).toEqual([]);
    },
    WHO_IS_DOWN_TIMEOUT
  );
});
