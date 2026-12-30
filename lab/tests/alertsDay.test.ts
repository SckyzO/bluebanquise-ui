import { beforeAll, describe, expect, it } from 'vitest';
import { LIVE_DEFAULTS, validateConfig, type Config } from '../../src/config';
import { fromAlertsDay, fromPromRange } from '../../src/data/normalize';
import { alertsDayQuery } from '../../src/data/promql';
import type { PromQueryRangeResponse } from '../../src/data/wire';
import { call, HTTP, PASSWORDS } from './lab';

// The day of alerts and of jobs that the Overview draws, asked of the real Prometheus through Apache
// and the relay, as a viewer.

const akim = { user: 'akim', password: PASSWORDS.akim };
const BBUI = `${HTTP}/webui/bbui/`;
// The lab has just started: a few scrapes give every series.
const POLL = { timeout: 60_000, interval: 2_000 };
const POLL_TIMEOUT = 90_000;

let config: Config;
beforeAll(async () => {
  const res = await call(`${BBUI}config.json`, akim);
  ({ config } = validateConfig(await res.json(), LIVE_DEFAULTS));
});

async function range(query: string, start: number, end: number, step: number) {
  const params = new URLSearchParams({
    query,
    start: String(start),
    end: String(end),
    step: String(step),
  });
  const res = await call(`${BBUI}relay/prometheus/api/v1/query_range?${params}`, akim);
  if (res.status !== 200) throw new Error(`${query}: ${res.status} ${await res.text()}`);
  return (await res.json()) as PromQueryRangeResponse;
}

describe('the alerts of the day', () => {
  const now = () => Math.floor(Date.now() / 1000);
  const day = async (query = alertsDayQuery(config.alerts.ignore)) => {
    const end = now();
    return fromAlertsDay(await range(query, end - 23 * 3600, end, 3600), end * 1000);
  };

  it(
    'counts those of the hour that ends now, and leaves the hours before the lab empty',
    async () => {
      await expect
        .poll(async () => {
          const { counts } = (await day()).at(-1)!;
          return counts !== null && counts.critical + counts.warning + counts.info > 0;
        }, POLL)
        .toBe(true);
      const hours = await day();
      expect(hours).toHaveLength(24);
      expect(hours[0]!.counts).toBeNull();
    },
    POLL_TIMEOUT
  );

  it(
    'says that Prometheus ran in an hour without any alert',
    async () => {
      const none = alertsDayQuery([{ name: 'alertname', op: '=~', value: '.+' }]);
      await expect
        .poll(async () => (await day(none)).at(-1)!.counts, POLL)
        .toEqual({ critical: 0, warning: 0, info: 0 });
    },
    POLL_TIMEOUT
  );
});

describe('the jobs of the day', () => {
  it.each(['jobsRunning', 'jobsPending'] as const)(
    'has one series for %s',
    async (key) => {
      await expect
        .poll(async () => {
          const end = Math.floor(Date.now() / 1000);
          const series = fromPromRange(await range(config.kpis[key], end - 60, end, 5));
          return [series.length, (series[0]?.points.length ?? 0) > 0];
        }, POLL)
        .toEqual([1, true]);
    },
    POLL_TIMEOUT
  );
});
