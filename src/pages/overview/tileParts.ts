// What the bar of each tile of the Overview is cut in, with the words of its legend.
import { seriesColor } from '@sckyzo/cosmos-charts';
import { countText } from '../../data/clusterSize';
import type { Alert } from '../../data/model';
import type { Row } from '../operations/stages';
import type { ComputeCounts, InfrastructureCounts } from './tileCounts';

export type Tone = 'good' | 'free' | 'warn' | 'bad' | 'quiet' | 'cpu' | 'gpu';
/** Of a state: the CPUs and the GPUs are none. */
export type StateTone = Exclude<Tone, 'cpu' | 'gpu'>;
/** The shapes of the node map's marks. `hollow` is a circle, the mark of a node that resumes. */
export type Shape = 'square' | 'hatched' | 'diamond' | 'circle' | 'hollow';

/**
 * The states have the colors of the node map in its default style, whatever style the site gives
 * its map; the CPUs and the GPUs, which are no state, the first two colors of Cosmos's charts.
 */
export const TONE_COLOR: Record<Tone, string> = {
  good: 'var(--color-green-500)',
  free: 'var(--color-blue-500)',
  warn: 'var(--color-amber-500)',
  bad: 'var(--color-red-500)',
  quiet: 'var(--color-gray-400)',
  cpu: 'var(--color-brand-500, #465fff)',
  gpu: seriesColor(1),
};

export interface TilePart {
  label: string;
  value: number;
  tone: Tone;
  shape: Shape;
  /** For what is no count. */
  unit?: '%';
}

/** "5", or "81 %". */
export const amountOf = ({ value, unit }: TilePart): string =>
  unit === undefined ? countText(value) : `${value}\u00a0${unit}`;

/** "5 drained" */
export const wordOf = (part: TilePart): string => `${amountOf(part)} ${part.label.toLowerCase()}`;

/** In their order; a part with nothing in it has no place in the bar and no word. */
const partsOf = (...parts: [label: string, value: number, tone: Tone, shape: Shape][]) =>
  parts
    .filter(([, value]) => value > 0)
    .map(([label, value, tone, shape]): TilePart => ({ label, value, tone, shape }));

export function issueParts(rows: readonly Row[]): TilePart[] {
  const of = (stage: Row['stage']) => rows.filter((r) => r.stage === stage).length;
  return partsOf(
    ['Nobody', of('detected'), 'bad', 'diamond'],
    ['Taken', of('taken'), 'warn', 'square'],
    ['Maint.', of('maintenance'), 'free', 'hatched']
  );
}

export const alertCounts = (counts: Record<Alert['severity'], number>): TilePart[] =>
  partsOf(
    ['Critical', counts.critical, 'bad', 'diamond'],
    ['Warning', counts.warning, 'warn', 'square'],
    ['Info', counts.info, 'free', 'square']
  );

/** Of the alerts that fire (`firingAlerts`). */
export function alertParts(firing: readonly Alert[]): TilePart[] {
  const of = (severity: Alert['severity']) => firing.filter((a) => a.severity === severity).length;
  return alertCounts({ critical: of('critical'), warning: of('warning'), info: of('info') });
}

/**
 * What the number of the alerts does not say: "1 about no host, 1 silenced". `hostless` fire about
 * no host (`NowData`): the alerts do not say it while the host list has not answered.
 */
export function alertsLine(alerts: readonly Alert[], hostless: number): string {
  const silenced = alerts.filter((a) => a.state === 'silenced').length;
  const said = [
    ...(hostless > 0 ? [`${countText(hostless)} about no host`] : []),
    ...(silenced > 0 ? [`${countText(silenced)} silenced`] : []),
  ];
  return said.join(', ') || 'none silenced';
}

/** The line of a phone, where the bar has no legend: "5 critical". */
export function criticalLine(firing: readonly Alert[]): string {
  const count = firing.filter((a) => a.severity === 'critical').length;
  return count === 0 ? 'none critical' : `${countText(count)} critical`;
}

/**
 * Idle is a filled square, hollow on the map: the mark of a legend looks like its part of the bar.
 */
export const computeParts = (c: ComputeCounts): TilePart[] =>
  partsOf(
    ['Working', c.working, 'good', 'square'],
    ['Idle', c.idle, 'free', 'square'],
    ['Drained', c.drained, 'warn', 'hatched'],
    ['Resuming', c.resuming, 'warn', 'hollow'],
    ['Down', c.down, 'bad', 'diamond']
  );

export const infrastructureParts = (c: InfrastructureCounts): TilePart[] =>
  partsOf(
    ['OK', c.ok, 'good', 'square'],
    ['Error', c.error, 'bad', 'diamond'],
    ['Maint.', c.maintenance, 'free', 'hatched'],
    ['Unknown', c.unknown, 'quiet', 'circle']
  );

/** Both, even with none of one: each names a curve of the last 24 hours. */
export const jobStates = (jobs: { running: number; pending: number }): TilePart[] => [
  { label: 'Running', value: jobs.running, tone: 'good', shape: 'square' },
  { label: 'Pending', value: jobs.pending, tone: 'quiet', shape: 'circle' },
];

export const jobParts = (jobs: { running: number; pending: number }): TilePart[] =>
  jobStates(jobs).filter((part) => part.value > 0);

/** Of the CPUs alone, on a site with no GPU. In whole percents, which add up to 100. */
export function cpuParts(percent: number): TilePart[] {
  const allocated = Math.round(percent);
  return partsOf(
    ['Allocated', allocated, 'cpu', 'square'],
    ['Free', 100 - allocated, 'quiet', 'circle']
  ).map((part) => ({ ...part, unit: '%' }));
}

/** The parts for who does not see them: "Critical 5, Warning 3, Info 1". */
export const spoken = (parts: readonly TilePart[]): string =>
  parts.map((p) => `${p.label} ${amountOf(p)}`).join(', ');

/** Between two parts of a ring, in degrees. */
export const RING_GAP = 5;
/** One node of 9,856 still shows. */
const LEAST = 6;

/**
 * How many degrees each part has. What the small ones gain is taken from the largest; without a gap,
 * one part alone is a whole ring.
 */
export function ringSpans(values: readonly number[]): number[] {
  if (values.length === 0) return [];
  const room = 360 - (values.length > 1 ? RING_GAP * values.length : 0);
  const total = values.reduce((sum, value) => sum + value, 0);
  const spans = values.map((value) => Math.max(LEAST, (value / total) * room));
  const largest = spans.indexOf(Math.max(...spans));
  spans[largest]! -= spans.reduce((sum, span) => sum + span, 0) - room;
  return spans;
}
