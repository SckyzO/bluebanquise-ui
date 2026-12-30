// What the stand-in of a site answers in place of the packs, the federator and the tools, from a
// world of the simulator. Only the questions that BBUI asks: any other one is null, and the run fails
// on it (site.ts), so that no figure is of an error page.
import { FEDERATOR_ROUTES } from '../../lab/site/http/federator';
import { OPERATION_ROUTES } from '../../lab/site/http/operation';
import { matchRoute, type Reply, type Route } from '../../lab/site/http/router';
import { SLURM_ROUTES } from '../../lab/site/http/slurm';
import { supervisionRoutes } from '../../lab/site/http/supervision';
import { createProposed } from '../../lab/site/proposed';
import type { User } from '../../server/auth/users';
import { DEFAULT_KPI_EXPRESSIONS, type KpiKey } from '../../src/config';
import { KPI_METRIC } from '../../src/data/kpiMetric';
import { matches, parseMatchers } from '../../src/data/matchers';
import { GPU_INVENTORY, GPU_SERIES, HOST_SERIES } from '../../src/data/promql';
import type { GpuMetric, HostMetric } from '../../src/data/range';
import type {
  GpuNowQuery,
  LokiQueryResponse,
  PromQueryRangeResponse,
  PromQueryResponse,
} from '../../src/data/wire';
import { unitsOf } from '../../src/sim/query';
import { rulesAnswer } from '../../src/sim/rules';
import { amAlerts, amSilences, promAlerts } from '../../src/sim/serialize/alerts';
import { gpuLabels, gpuNow, gpuRangeMatrix } from '../../src/sim/serialize/gpus';
import { audit } from '../../src/sim/serialize/journal';
import { lokiQueryRange } from '../../src/sim/serialize/loki';
import { alertsDayMatrix, rangeMatrix } from '../../src/sim/serialize/metrics';
import { slurmrestdJobs } from '../../src/sim/serialize/slurmrestd';
import type { World } from '../../src/sim/world';

const packRoutes = (proposed: boolean): Record<string, readonly Route[]> => {
  const on = createProposed(proposed);
  return {
    cluster: FEDERATOR_ROUTES(on),
    supervision: supervisionRoutes(on),
    operation: OPERATION_ROUTES,
    slurm: SLURM_ROUTES,
  };
};
/** The packs of today, without what BBUI proposes to them. */
const TODAY = packRoutes(false);
const PROPOSED = packRoutes(true);
/** Nobody's password is checked here: it would count as time of the packs. */
const READER: User = { name: 'jdoe', role: 'operator' };

const ok = (body: unknown): Reply => ({ status: 200, body });

/** What a pack, or the federator (`cluster`), answers to a read. */
export function packAnswer(
  world: World,
  pack: string,
  path: string,
  query: URLSearchParams
): Reply | null {
  if (!Object.hasOwn(TODAY, pack)) return null;
  const routeIn = (routes: readonly Route[]) => {
    const match = matchRoute(routes, 'GET', path);
    return match === null || 'allow' in match ? null : match;
  };
  const match = routeIn(TODAY[pack]);
  if (match === null) {
    // BBUI asks for what it proposes too, and does without: the packs of today have no such page.
    return routeIn(PROPOSED[pack]) === null ? null : { status: 404, body: { error: 'Not Found' } };
  }
  return match.route.run({ world, user: READER, params: match.params, query, body: undefined });
}

const vector = (result: PromQueryResponse['data']['result']): PromQueryResponse => ({
  status: 'success',
  data: { resultType: 'vector', result },
});

/** The host that a query for one host names, in any of its labels. */
const hostIn = (world: World, query: string): string | undefined =>
  [...query.matchAll(/"([^"]+)"/g)].map(([, value]) => value).find((v) => world.byName.has(v));

const keyOf = <K extends string>(series: Record<K, string>, query: string): K | undefined =>
  (Object.keys(series) as K[]).find((key) => query.includes(`${series[key]}{`));

const GPU_NAMES = Object.fromEntries(
  Object.entries(GPU_SERIES).map(([metric, { name }]) => [metric, name])
) as Record<GpuMetric, string>;

const GPU_NOW_NAMES: Record<GpuNowQuery, string> = {
  temperature: GPU_NAMES.gpuTemperature,
  memoryTemperature: GPU_NAMES.gpuMemoryTemperature,
  utilization: GPU_NAMES.gpuUtilization,
  memoryUsed: GPU_NAMES.gpuMemoryUsed,
  memoryCapacity: 'DCGM_FI_DEV_FB_CAPACITY_BYTES',
  power: GPU_NAMES.gpuPowerW,
  smClock: GPU_NAMES.gpuSmClock,
  xid: 'DCGM_FI_DEV_XID_ERROR',
  pcieReplays: 'DCGM_FI_DEV_PCIE_REPLAY_TOTAL',
  energy: 'DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL',
};

function rangeAnswer(world: World, params: URLSearchParams): PromQueryRangeResponse | null {
  const query = params.get('query') ?? '';
  const [start, end, stepMs] = ['start', 'end', 'step'].map((n) => Number(params.get(n)) * 1000);
  if (query.startsWith('count by (severity)')) return alertsDayMatrix(world, end);
  // Prometheus takes both ends in, and the world leaves the start out.
  const window = { start: start - stepMs, end, stepMs };
  const tile = (Object.keys(DEFAULT_KPI_EXPRESSIONS) as KpiKey[]).find(
    (key) => DEFAULT_KPI_EXPRESSIONS[key] === query
  );
  if (tile !== undefined) return rangeMatrix(world, { metric: KPI_METRIC[tile], ...window });
  const host = hostIn(world, query);
  if (host === undefined) return null;
  const ofGpu = keyOf(GPU_NAMES, query);
  if (ofGpu !== undefined) return gpuRangeMatrix(world, { metric: ofGpu, host, ...window });
  const metric = keyOf<HostMetric>(HOST_SERIES, query);
  return metric === undefined ? null : rangeMatrix(world, { metric, host, ...window });
}

function gpuInventory(world: World): PromQueryResponse {
  const at = world.now / 1000;
  return vector(
    world.hosts.flatMap(({ inv, group }) =>
      Array.from({ length: group.gpus }, (_, gpu) => ({
        metric: {
          __name__: GPU_NAMES.gpuTemperature,
          instance: `${inv.name}:9400`,
          host: inv.name,
          ...gpuLabels(gpu),
        },
        value: [at, '50'] as [number, string],
      }))
    )
  );
}

function instantAnswer(world: World, params: URLSearchParams): PromQueryResponse | null {
  const query = params.get('query') ?? '';
  if (query === GPU_INVENTORY) return gpuInventory(world);
  const host = hostIn(world, query);
  if (host === undefined) return null;
  const end = Number(params.get('time')) * 1000;
  // Whether the rule of a line covers the host: it does.
  if (query.startsWith('count(present_over_time(')) {
    return vector([{ metric: {}, value: [end / 1000, '1'] }]);
  }
  const column = keyOf(GPU_NOW_NAMES, query);
  if (column === undefined) return null;
  const [, seconds = '1800'] = /\[(\d+)s:\]/.exec(query) ?? [];
  return gpuNow(world, { host, start: end - Number(seconds) * 1000, end })[column];
}

const LOG_QUERY = /^\{(.*?)\}(?: \|= "AUDIT")?(?: \| \w+=~"\(\?i\)(.*)")?$/;

/** The newest lines, `limit` at most, of the streams the selector and the levels of `query` keep. */
function logAnswer(world: World, params: URLSearchParams): LokiQueryResponse | null {
  const [, selector = '', levels] = LOG_QUERY.exec(params.get('query') ?? '') ?? [];
  const matchers = parseMatchers(selector);
  if (matchers === null) return null;
  const from = world.now - parseInt(params.get('since') ?? '3600s', 10) * 1000;
  const kept = [audit(world), lokiQueryRange(world.logs)]
    .flatMap(({ data }) => data.result)
    .filter(({ stream }) => matches(matchers, stream))
    .filter(({ stream }) => levels === undefined || levels.split('|').includes(stream.level))
    .flatMap(({ stream, values }) => values.map((value) => ({ stream, value })))
    .filter(({ value }) => Number(value[0]) / 1e6 >= from)
    .sort((a, b) => Number(b.value[0]) - Number(a.value[0]))
    .slice(0, Number(params.get('limit') ?? 100));
  const streams = new Map<Record<string, string>, [string, string][]>();
  for (const { stream, value } of kept) {
    streams.set(stream, [...(streams.get(stream) ?? []), value]);
  }
  const result = [...streams].map(([stream, values]) => ({ stream, values }));
  return { status: 'success', data: { resultType: 'streams', result } };
}

/**
 * What slurmrestd says of a job besides the fields that the simulator gives, which are those BBUI
 * reads: about 170 in all (server/relay/slurmrestd.ts), of the same kinds, whatever their names.
 */
const JOB_REST = Object.fromEntries(
  Array.from({ length: 160 }, (_, i): [string, unknown] => {
    if (i % 2 === 0)
      return [`rest_number_${i}`, { set: true, infinite: false, number: 86_400 + i }];
    if (i % 5 === 0) return [`rest_list_${i}`, ['PARTITION_ASSIGNED', 'ACCRUE_COUNT_CLEARED']];
    return [`rest_text_${i}`, i % 3 === 0 ? `/home/jdoe/runs/2026/case-${i}/submit.sh` : ''];
  })
);

/** What a tool answers to a read, `path` as BBUI's server asks it. */
export function toolAnswer(
  world: World,
  tool: string,
  path: string,
  query: URLSearchParams
): Reply | null {
  const answer = (() => {
    switch (`${tool}/${path}`) {
      case 'alertmanager/api/v2/alerts':
        return amAlerts(world, world.now);
      case 'alertmanager/api/v2/silences':
        return amSilences(world, world.now);
      case 'prometheus/api/v1/alerts':
        return promAlerts(world);
      case 'prometheus/api/v1/rules':
        return rulesAnswer();
      case 'prometheus/api/v1/query':
        return instantAnswer(world, query);
      case 'prometheus/api/v1/query_range':
        return rangeAnswer(world, query);
      case 'loki/loki/api/v1/query_range':
        return logAnswer(world, query);
      case 'loki/loki/api/v1/label/app/values':
        return { status: 'success', data: unitsOf(world.logs) };
      case 'slurmrestd/slurm/v0.0.46/jobs':
        return { jobs: slurmrestdJobs(world).jobs.map((job) => ({ ...job, ...JOB_REST })) };
      default:
        return null;
    }
  })();
  return answer === null ? null : ok(answer);
}
