// The questions a page asks Prometheus: the charts of the cluster, of a host and of its GPUs, and
// the GPUs table.
import type { Config, KpiKey } from '../config';
import { KPI_METRIC } from '../data/kpiMetric';
import type { HostGpu } from '../data/model';
import { fromGpuNow, fromGpuRange, fromPromRange } from '../data/normalize';
import { gpuNowQuery, gpuQuery, hostQuery } from '../data/promql';
import { isClusterMetric, type RangeQuery } from '../data/range';
import type { DataSource } from '../data/source';
import type {
  GpuNowQuery,
  GpuNowWire,
  PromQueryRangeResponse,
  PromQueryResponse,
} from '../data/wire';
import { readable, resultOf } from './checks';
import type { Http } from './http';

/** The numbers of the GPUs table, one query each. */
const GPU_NOW: readonly GpuNowQuery[] = [
  'temperature',
  'memoryTemperature',
  'utilization',
  'memoryUsed',
  'memoryCapacity',
  'power',
  'smClock',
  'xid',
  'pcieReplays',
  'energy',
];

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
    ...(Object.fromEntries(GPU_NOW.map((q) => [q, NOTHING])) as GpuNowWire),
    ...answers,
  });
const isVector = readable(resultOf('vector'), (r: PromQueryResponse) => gpusOf({ power: r }));

export function createQueries({
  http,
  basePath,
  config: { hosts: rules, kpis },
  signal,
  hasHost,
}: {
  http: Http;
  basePath: string;
  config: Pick<Config, 'hosts' | 'kpis'>;
  /** Ends every question when the login is refused. */
  signal: AbortSignal;
  /** False once the inventory has answered without this host. */
  hasHost(name: string): boolean;
}): Pick<DataSource, 'queryRange' | 'queryGpuRange' | 'queryGpus'> {
  const api = `${basePath}relay/prometheus/api/v1/`;

  function known(host: string): string {
    if (!hasHost(host)) throw new Error(`Not in the inventory: ${host}`);
    return host;
  }

  function range(query: string, { start, end, stepMs }: Omit<RangeQuery, 'metric' | 'host'>) {
    // Prometheus takes both ends in: from the first step after the start to the last one.
    const seconds = (steps: number) => String((steps * stepMs) / 1000);
    const params = new URLSearchParams({
      query,
      start: seconds(Math.floor(start / stepMs) + 1),
      end: seconds(Math.floor(end / stepMs)),
      step: seconds(1),
    });
    return http.json('Prometheus', `${api}query_range?${params}`, isMatrix, signal);
  }

  function expressionOf({ metric, host }: RangeQuery): string {
    if (!isClusterMetric(metric)) return hostQuery(metric, known(host ?? ''), rules);
    const tiles = Object.keys(KPI_METRIC) as KpiKey[];
    return kpis[tiles.find((tile) => KPI_METRIC[tile] === metric)!];
  }

  return {
    async queryRange(q) {
      const [series] = fromPromRange(await range(expressionOf(q), q));
      return series ?? { name: '', points: [] };
    },
    async queryGpuRange(q) {
      return fromGpuRange(await range(gpuQuery(q.metric, known(q.host), rules), q));
    },
    async queryGpus({ host, start, end }) {
      known(host);
      const time = String(end / 1000);
      const answers = await Promise.allSettled(
        GPU_NOW.map((q) => {
          const params = new URLSearchParams({
            query: gpuNowQuery(q, host, rules, end - start),
            time,
          });
          return http.json('Prometheus', `${api}query?${params}`, isVector, signal);
        })
      );
      const read = answers.flatMap((answer, i) =>
        answer.status === 'fulfilled' ? [[GPU_NOW[i], answer.value]] : []
      );
      const [first] = answers;
      if (read.length === 0 && first?.status === 'rejected') throw first.reason;
      return gpusOf(Object.fromEntries(read) as Partial<GpuNowWire>);
    },
  };
}
