// The GPU answers of Prometheus (dcgm-exporter) → the GPUs of a host.
import { hostOf, type HostRules } from '../hostOf';
import type { GpuSeries, HostGpu } from '../model';
import { seriesOf } from './metrics';
import type { GpuNowQuery, GpuNowWire, PromQueryRangeResponse, PromQueryResponse } from '../wire';

const indexOf = (labels: Record<string, string>): number | null => {
  const gpu = labels.gpu;
  return gpu !== undefined && /^\d+$/.test(gpu) ? Number(gpu) : null;
};

/**
 * One series per GPU, sorted by its `gpu` label, which stays its index. A result with no numeric
 * `gpu` label is dropped. Its points are those of `fromPromRange`.
 */
export function fromGpuRange(r: PromQueryRangeResponse): GpuSeries[] {
  const gpus: GpuSeries[] = [];
  for (const { metric, values } of r.data.result) {
    const gpu = indexOf(metric);
    if (gpu === null) continue;
    gpus.push({ gpu, series: seriesOf(metric.__name__ ?? '', values) });
  }
  return gpus.sort((a, b) => a.gpu - b.gpu);
}

/**
 * The models of the GPUs of each host, in the order of their `gpu` label, from the answer of
 * `GPU_INVENTORY`. A GPU has one series for each set of labels it had in the 7 days, such as one per
 * Slurm job: it counts once. When two series have two models, the answer does not say which card is
 * there now: the last one listed is taken. `known` is the inventory's names, or null while it has
 * not answered.
 */
export function fromGpuInventory(
  r: PromQueryResponse,
  rules: HostRules,
  known: ReadonlySet<string> | null
): Map<string, string[]> {
  const byHost = new Map<string, Map<number, string>>();
  for (const { metric } of r.data.result) {
    const host = hostOf(metric, rules, known);
    const gpu = indexOf(metric);
    if (host === null || gpu === null) continue;
    const models = byHost.get(host) ?? new Map<number, string>();
    byHost.set(host, models);
    models.set(gpu, metric.modelName ?? '');
  }
  return new Map(
    [...byHost].map(([host, models]) => [
      host,
      [...models].sort(([a], [b]) => a - b).map(([, model]) => model),
    ])
  );
}

type Row = { value: number | null; labels: Record<string, string> };

// The rows of each GPU of an instant answer, by index: several when the card was replaced.
function byGpu(r: PromQueryResponse): Map<number, Row[]> {
  const out = new Map<number, Row[]>();
  for (const { metric, value } of r.data.result) {
    const gpu = indexOf(metric);
    if (gpu === null) continue;
    const v = Number(value[1]);
    const row = { value: Number.isFinite(v) ? v : null, labels: metric };
    out.set(gpu, [...(out.get(gpu) ?? []), row]);
  }
  return out;
}

const CARD = ['modelName', 'pci_bus_id'] as const;
type Card = Partial<Record<(typeof CARD)[number], string>>;

/** Whether a row can be of this card: no label says otherwise. */
const isOf = (card: Card, { labels }: Row) =>
  CARD.every((name) => card[name] === undefined || (labels[name] ?? card[name]) === card[name]);

// The numbers now, before the increases: these also have the card that a GPU replaced in the range.
const NOW_FIRST: GpuNowQuery[] = [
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

/**
 * The GPUs of a host, the answers joined on `gpu`. A GPU missing from an answer, or with a sample
 * that is not a number, has `null` for it. Its model and bus id come from the labels of the
 * answers, the first that carries them; a row of another card than that one is left out.
 */
export function fromGpuNow(w: GpuNowWire): HostGpu[] {
  const answers = NOW_FIRST.map((q) => [q, byGpu(w[q])] as const);
  const indexes = new Set(answers.flatMap(([, rows]) => [...rows.keys()]));
  return [...indexes]
    .sort((a, b) => a - b)
    .map((index) => {
      const card: Card = {};
      const values: Partial<Record<GpuNowQuery, number | null>> = {};
      for (const [q, rows] of answers) {
        const row = rows.get(index)?.find((r) => isOf(card, r));
        if (row === undefined) continue;
        for (const name of CARD) card[name] ??= row.labels[name];
        values[q] = row.value;
      }
      const value = (q: GpuNowQuery) => values[q] ?? null;
      return {
        index,
        model: card.modelName ?? '',
        busId: card.pci_bus_id ?? '',
        temperature: value('temperature'),
        memoryTemperature: value('memoryTemperature'),
        utilization: value('utilization'),
        memoryUsedBytes: value('memoryUsed'),
        memoryCapacityBytes: value('memoryCapacity'),
        powerW: value('power'),
        smClockMHz: value('smClock'),
        xid: value('xid'),
        pcieReplays: value('pcieReplays'),
        energyKWh: value('energy'),
      };
    });
}
