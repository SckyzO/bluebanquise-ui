// The questions a page asks Prometheus: the charts of the cluster, of a host and of its GPUs, the
// GPUs table, and which rules cover a host.
import type { Config, KpiKey } from '../config';
import { KPI_METRIC } from '../data/kpiMetric';
import type { HostGpu } from '../data/model';
import { fromGpuNow, fromGpuRange, fromPromRange } from '../data/normalize';
import { coverageQuery, gpuNowQuery, gpuQuery, hostQuery } from '../data/promql';
import { isClusterMetric, type RangeQuery } from '../data/range';
import type { Abandonable, DataSource } from '../data/source';
import {
  GPU_NOW_QUERIES,
  type GpuNowWire,
  type PromQueryRangeResponse,
  type PromQueryResponse,
} from '../data/wire';
import { readable, resultOf } from './checks';
import { createGate } from './gate';
import type { Http } from './http';

/**
 * How many questions of the pages are out at once. Over HTTP/1.1 a browser keeps six connections to
 * a site: while Prometheus hangs, its two reads (reads.ts) can hold two more, and one is left for
 * Alertmanager.
 */
const AT_ONCE = 3;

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
  config: { hosts: rules, kpis },
  signal: over,
  hasHost,
}: {
  http: Http;
  basePath: string;
  config: Pick<Config, 'hosts' | 'kpis'>;
  /** Ends every question when the login is refused. */
  signal: AbortSignal;
  /** False once the inventory has answered without this host. */
  hasHost(name: string): boolean;
}): Pick<DataSource, 'queryRange' | 'queryGpuRange' | 'queryGpus' | 'queryCovered'> {
  const api = `${basePath}relay/prometheus/api/v1/`;
  const gate = createGate(AT_ONCE);

  /** One question, until its answer, the refusal of the login, or `signal`: nobody waits for it. */
  async function ask<T>(
    url: string,
    check: (body: unknown) => body is T,
    signal?: AbortSignal
  ): Promise<T> {
    const ends = signal === undefined ? [over] : [over, signal];
    for (const end of ends) end.throwIfAborted();
    const question = new AbortController();
    // By hand: AbortSignal.any came to the last browsers in 2024 only.
    const stops = ends.map((end) => {
      const stop = () => question.abort(end.reason);
      end.addEventListener('abort', stop);
      return () => end.removeEventListener('abort', stop);
    });
    try {
      return await gate(question.signal, () =>
        http.json('Prometheus', `${api}${url}`, check, question.signal)
      );
    } finally {
      for (const stop of stops) stop();
    }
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
    async queryRange(q) {
      const [series] = fromPromRange(await range(expressionOf(q), q));
      return series ?? { name: '', points: [] };
    },
    async queryGpuRange(q) {
      return fromGpuRange(await range(gpuQuery(q.metric, known(q.host), rules), q));
    },
    async queryGpus({ host, start, end, signal }) {
      known(host);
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
  };
}
