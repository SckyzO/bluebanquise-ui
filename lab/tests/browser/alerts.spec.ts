import { expect, test, type Page } from '@playwright/test';
import { alertmanagerAlertUrl, alertmanagerHostUrl, prometheusUrl } from '../../../src/app/links';
import type { Config } from '../../../src/config';
import { DEFAULT_ALERT_RULES, hostOf } from '../../../src/data/hostOf';
import type { Alert } from '../../../src/data/model';
import type { PromQueryResponse } from '../../../src/data/wire';
import { ALERTMANAGER, PROMETHEUS, type AmAlert } from '../lab';
import { AKIM, fire, JDOE, tile } from './helpers';

// What a live site shows of Alertmanager and Prometheus, read from the lab's own.

/** Three alerts of one name, each with another way to name its host. The lab has no such rule. */
const namedOf = (alertname: string): Record<string, Record<string, string>> => ({
  c017: { alertname, severity: 'critical', host: 'c017' },
  c018: { alertname, severity: 'critical', node: 'c018', instance: 'mg1:9341' },
  c019: { alertname, severity: 'critical', instance: 'c019-bmc' },
});
// About the whole cluster, though it has the name of the machine that measures it.
const PENDING = {
  alertname: 'SlurmJobsPendingHigh',
  severity: 'warning',
  instance: 'mg1:9341',
};
const post = (...labels: Record<string, string>[]) =>
  fire(labels.map((l) => ({ labels: l, summary: 'Posted by a test' })));
/** The page reads Alertmanager every 10 s. */
const ARRIVES = { timeout: 15_000 };

/** The rows of the alerts of a name, whose group is opened when it is folded. */
async function rowsOf(page: Page, name: string) {
  const header = page.locator(`[data-group="${name}"]`);
  await expect(header).toBeVisible(ARRIVES);
  if ((await header.getAttribute('aria-expanded')) === 'false') await header.click();
  return page.getByRole('listitem').filter({ has: header }).locator('li[data-row]');
}

test.describe('an operator', () => {
  test.use({ httpCredentials: JDOE });

  test('sees each alert come, on the host its labels name', async ({ page }) => {
    const NAMED = 'LabComes';
    await page.goto('alerts');
    await expect(page.getByText(/^\d+ alerts? in \d+ groups?, grouped by alertname/)).toBeVisible();
    await expect(page.locator(`[data-group="${NAMED}"]`)).toHaveCount(0);
    await post(...Object.values(namedOf(NAMED)), PENDING);

    const named = await rowsOf(page, NAMED);
    await expect(page.locator(`[data-group="${NAMED}"]`)).toContainText('3 firing on c[017-019]');
    for (const host of ['c017', 'c018', 'c019']) {
      const row = named.filter({ hasText: `${NAMED} on ${host}: ` });
      await expect(row, host).toHaveCount(1);
    }
    const pending = await rowsOf(page, PENDING.alertname);
    await expect(pending).toHaveCount(1);
    await expect(pending).toContainText('—');
    await expect(pending).not.toContainText('mg1');
  });

  test('sees the charts of a host, and the GPUs of one that has some', async ({ page }) => {
    /** A curve through two points at least. */
    const CURVE = /^M[^A-Z]+[A-Z]/;
    // On a lab that has just started: two scrapes 15 s apart, then two points 5 s apart.
    const DRAWN = { timeout: 60_000 };
    test.setTimeout(120_000);
    await page.goto('hosts/c017/metrics');
    for (const key of ['cpu', 'memory', 'temperature', 'powerW']) {
      const curve = page.locator(`[data-metric="${key}"] .recharts-area-curve`);
      await expect(curve, key).toHaveAttribute('d', CURVE, DRAWN);
    }
    // Prometheus has answered, and has no GPU of it: the host has no such page.
    const sections = page.getByRole('navigation', { name: 'Host sections' });
    await expect(sections.getByRole('link', { name: 'Metrics', exact: true })).toBeVisible();
    await expect(sections.getByRole('link', { name: /^GPUs/ })).toHaveCount(0);

    await page.goto('hosts/g042/gpus');
    const gpus = page.getByRole('region', { name: 'GPUs', exact: true });
    const rows = gpus.getByRole('row').filter({ hasText: /^GPU \d/ });
    await expect(rows).toHaveCount(4);
    // Its temperature, its memory of its capacity and its power.
    for (const row of await rows.all()) {
      await expect(row).toContainText(/\d+ °C.*\d+ \/ \d+ GB.*\d+ W/);
    }
    const lines = gpus.locator('[data-gpu-metric="gpuTemperature"] .recharts-area-curve');
    await expect(lines).toHaveCount(4);
  });
});

test.describe('a viewer', () => {
  test.use({ httpCredentials: AKIM });

  test('sees the CPU, GPU and power tiles of the Overview with a number', async ({ page }) => {
    await page.goto('');
    await expect(tile(page, 'CPU allocated')).toContainText(/\d+\.\d %/);
    await expect(tile(page, 'GPU allocated')).toContainText(/\d+\.\d %/);
    await expect(tile(page, 'Cluster power')).toContainText(/\d+\.\d kW/);
  });
});

// The links of the pages, opened on the tools' own pages: what those ask their API, and get, says
// how they read the address.
test.describe('the links', () => {
  const LINKS: Config['links'] = {
    grafana: null,
    explore: null,
    alertmanager: ALERTMANAGER,
    prometheus: PROMETHEUS,
    thanos: null,
  };
  // The lab's config.json leaves them alone.
  const rules = DEFAULT_ALERT_RULES;

  /** Opens `url` and gives the first answer of the tool to a request that `asks`. */
  async function answerOf<T>(page: Page, url: string, asks: (request: URL) => boolean) {
    const answer = page.waitForResponse((r) => asks(new URL(r.url())));
    await page.goto(url);
    const response = await answer;
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()) as T;
  }
  const hostsOf = (labels: Record<string, string>[]) => [
    ...new Set(labels.map((l) => hostOf(l, rules, null))),
  ];

  test("to Prometheus gives every series of a host, and no other's", async ({ page }) => {
    const url = prometheusUrl(LINKS, 'c017', rules)!;
    const expression = new URL(url).searchParams.get('g0.expr');
    const { data } = await answerOf<PromQueryResponse>(
      page,
      url,
      ({ pathname, searchParams }) =>
        pathname === '/api/v1/query' && searchParams.get('query') === expression
    );
    expect(hostsOf(data.result.map(({ metric }) => metric))).toEqual(['c017']);
    const jobs = new Set(data.result.map(({ metric }) => metric.job));
    // Its own exporter, its BMC's, and two on mg1 that name it.
    for (const job of [
      'fn_compute_node_exporter',
      'ipmi_hw_supermicro_as2125',
      'bluebanquise_supervision',
      'slurm_exporter',
    ]) {
      expect(jobs).toContain(job);
    }
  });

  const NAMED = 'LabLinks';
  for (const [host, labels] of Object.entries(namedOf(NAMED))) {
    test(`to Alertmanager gives the alerts of ${host}, and no other's`, async ({ page }) => {
      await post(...Object.values(namedOf(NAMED)));
      const alert = { name: NAMED, labels, host };
      for (const url of [
        alertmanagerAlertUrl(LINKS, alert, rules),
        alertmanagerHostUrl(LINKS, host, [alert as Alert], rules),
      ]) {
        // The two addresses differ by what follows the #, which is no new page.
        await page.goto('about:blank');
        const groups = await answerOf<{ alerts: AmAlert[] }[]>(
          page,
          url!,
          ({ pathname }) => pathname === '/api/v2/alerts/groups'
        );
        const found = groups.flatMap((group) => group.alerts.map((a) => a.labels));
        expect(found, url!).toContainEqual(labels);
        expect(hostsOf(found), url!).toEqual([host]);
      }
    });
  }
});
