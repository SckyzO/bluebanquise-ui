// The questions a page asks. Of Prometheus: the charts of the cluster, of a host and of its GPUs,
// the GPUs table, which rules cover a host, and the alerts of the day. Of Supervision: the groups of
// its configuration.
import type { Config, KpiKey } from '../config';
import { KPI_METRIC } from '../data/kpiMetric';
import type { HostGpu, ProbeGroup } from '../data/model';
import {
  fromAlertsDay,
  fromGpuNow,
  fromGpuRange,
  fromPromRange,
  fromSupervisionGroups,
} from '../data/normalize';
import { alertsDayQuery, coverageQuery, gpuNowQuery, gpuQuery, hostQuery } from '../data/promql';
import { isClusterMetric, type RangeQuery } from '../data/range';
import { ReadError } from '../data/readError';
import type { Abandonable, DataSource } from '../data/source';
import {
  GPU_NOW_QUERIES,
  type GpuNowWire,
  type PromQueryRangeResponse,
  type PromQueryResponse,
  type SupervisionGroups,
} from '../data/wire';
import { readable, resultOf } from './checks';
import type { Clock } from './clock';
import { endsWith } from './endsWith';
import type { Gate } from './gate';
import type { HttpReader } from './http';
import { ABSENT_MS, ABSENT_ONCE_MS } from './packs';
import { CHART_PERIOD_MS, type Read } from './reads';

const isMatrix = readable(resultOf('matrix'), (r: PromQueryRangeResponse) => [
  fromPromRange(r),
  fromGpuRange(r),
]);

const NOTHING: PromQueryResponse = {
  status: 'success',
  data: { resultType: 'vector', result: [] },
};
const gpusOf = (answers: Partial<GpuNowWire>): HostGpu[] =>
  fromGpuNow({
    ...(Object.fromEntries(GPU_NOW_QUERIES.map((q) => [q, NOTHING])) as GpuNowWire),
    ...answers,
  });
const isVector = readable(resultOf('vector'), (r: PromQueryResponse) => gpusOf({ power: r }));

export function createQueries({
  http,
  basePath,
  config: { hosts: rules, kpis, alerts },
  signal: over,
  gate,
  hasHost,
  hasNoGpu,
}: {
  http: HttpReader;
  basePath: string;
  config: Pick<Config, 'hosts' | 'kpis' | 'alerts'>;
  /** Ends every question when the login is refused. */
  signal: AbortSignal;
  /** Where each question waits for its turn. */
  gate: Gate;
  /** False once the inventory has answered without this host. */
  hasHost(name: string): boolean;
  /**
   * True once the list of the cluster's GPUs has answered without this host. One whose GPUs start
   * to answer is found by the next read of the list.
   */
  hasNoGpu(name: string): boolean;
}): Pick<
  DataSource,
  'refreshMs' | 'queryRange' | 'queryGpuRange' | 'queryGpus' | 'queryCovered' | 'queryAlertsDay'
> {
  const api = `${basePath}relay/prometheus/api/v1/`;

  /** One question, until its answer, the refusal of the login, or `signal`: nobody waits for it. */
  function ask<T>(
    url: string,
    check: (body: unknown) => body is T,
    signal?: AbortSignal
  ): Promise<T> {
    return endsWith(signal === undefined ? [over] : [over, signal], (ends) =>
      gate(ends, () => http.json('Prometheus', `${api}${url}`, check, ends))
    );
  }

  function known(host: string): string {
    if (!hasHost(host)) throw new Error(`Not in the inventory: ${host}`);
    return host;
  }

  function range(
    query: string,
    { start, end, stepMs, signal }: Omit<RangeQuery, 'metric' | 'host'> & Abandonable
  ) {
    // Prometheus takes both ends in: from the first step after the start to the last one.
    const seconds = (steps: number) => String((steps * stepMs) / 1000);
    const params = new URLSearchParams({
      query,
      start: seconds(Math.floor(start / stepMs) + 1),
      end: seconds(Math.floor(end / stepMs)),
      step: seconds(1),
    });
    return ask(`query_range?${params}`, isMatrix, signal);
  }

  function expressionOf({ metric, host }: RangeQuery): string {
    if (!isClusterMetric(metric)) return hostQuery(metric, known(host ?? ''), rules);
    const tiles = Object.keys(KPI_METRIC) as KpiKey[];
    return kpis[tiles.find((tile) => KPI_METRIC[tile] === metric)!];
  }

  return {
    refreshMs: (metric) => CHART_PERIOD_MS[metric],
    async queryRange(q) {
      const [series] = fromPromRange(await range(expressionOf(q), q));
      return series ?? { name: '', points: [] };
    },
    async queryGpuRange(q) {
      return fromGpuRange(await range(gpuQuery(q.metric, known(q.host), rules), q));
    },
    async queryGpus({ host, start, end, signal }) {
      known(host);
      if (hasNoGpu(host)) return [];
      const time = String(end / 1000);
      const answers = await Promise.allSettled(
        GPU_NOW_QUERIES.map((q) => {
          const params = new URLSearchParams({
            query: gpuNowQuery(q, host, rules, end - start),
            time,
          });
          return ask(`query?${params}`, isVector, signal);
        })
      );
      // Not a column that failed: the table would show the few that answered before.
      over.throwIfAborted();
      const read = answers.flatMap((answer, i) =>
        answer.status === 'fulfilled' ? [[GPU_NOW_QUERIES[i], answer.value]] : []
      );
      const [first] = answers;
      if (read.length === 0 && first?.status === 'rejected') throw first.reason;
      return gpusOf(Object.fromEntries(read) as Partial<GpuNowWire>);
    },
    async queryCovered({ host, lines, rangeMs, end, signal }) {
      known(host);
      const time = String(end / 1000);
      // The two severities of a rule share their selector, and the question.
      const bySelector = new Map(lines.map((line) => [line.selector, line]));
      const covered = await Promise.all(
        [...bySelector].map(async ([selector, line]) => {
          const query = coverageQuery(line, host, rules, rangeMs);
          const answer = await ask(
            `query?${new URLSearchParams({ query, time })}`,
            isVector,
            signal
          );
          // `count` of nothing is no result, not a zero.
          return answer.data.result.length > 0 ? [selector] : [];
        })
      );
      return new Set(covered.flat());
    },
    async queryAlertsDay({ end, signal }) {
      // Hours that end now, and not on the clock's: `range` would cut the last one off.
      const last = Math.floor(end / 1000);
      const params = new URLSearchParams({
        query: alertsDayQuery(alerts.ignore),
        start: String(last - 23 * 3600),
        end: String(last),
        step: '3600',
      });
      return fromAlertsDay(await ask(`query_range?${params}`, isMatrix, signal), last * 1000);
    },
  };
}

/**
 * The groups of Supervision's configuration: one request for the visits that come together, and its
 * answer for those of the next minutes. The route is one proposed to the pack: a site without it is
 * not asked again soon, once a second 404 in a row has said so.
 */
export function createProbeGroups({
  http,
  clock,
  read: { name, url, periodMs, check },
}: {
  http: HttpReader;
  clock: Clock;
  read: Read<SupervisionGroups>;
}): (signal: AbortSignal) => Promise<ProbeGroup[]> {
  let kept: {
    groups: Promise<ProbeGroup[]>;
    signal: AbortSignal;
    since: number;
    ms: number;
  } | null = null;
  /** How many 404 in a row the last answers were. */
  let absences = 0;

  return (signal) => {
    // Either way: the browser's clock can be set back. One given up may not have ended yet.
    const fresh = kept !== null && Math.abs(clock.now() - kept.since) < kept.ms;
    if (kept !== null && fresh && !kept.signal.aborted) return kept.groups;
    const groups = http.json(name, url, check, signal).then(fromSupervisionGroups);
    // For as long as it takes, until it ends.
    const asked = { groups, signal, since: clock.now(), ms: Infinity };
    kept = asked;
    const keep = (ms: number) => Object.assign(asked, { since: clock.now(), ms });
    groups.then(
      () => {
        absences = 0;
        keep(periodMs);
      },
      (error: unknown) => {
        absences = error instanceof ReadError && error.kind === 'absent' ? absences + 1 : 0;
        keep(absences === 0 ? 0 : absences === 1 ? ABSENT_ONCE_MS : ABSENT_MS);
      }
    );
    return groups;
  };
}
