import { useCallback, useMemo } from 'react';
import { formatAxis, useTimeZone } from '../app/time';
import { wallClock } from '../data/day';

const DAY_MS = 86_400_000;

/** The time between two labels of a chart's time axis, by range: six or so labels a chart. */
const TICK_STEPS: [rangeMs: number, stepMs: number][] = [
  [300_000, 60_000],
  [900_000, 120_000],
  [1_800_000, 300_000],
  [3_600_000, 600_000],
  [21_600_000, 3_600_000],
  [DAY_MS, 10_800_000],
];

/**
 * The points of `times` the time axis labels: the first point of each step of the wall clock in
 * `timeZone` (every round 5 minutes over 30 minutes, every hour over 6 hours, each day over 7), so
 * the labels read as round times. The first point is labelled only when it falls on one. A label
 * sits on the first point at or after its round time, up to one step of the series later over a
 * day or a week; the tooltip says the point's own time.
 *
 * No label comes twice. A range that gains the hour of summer time holds a little more than the
 * range on the wall clock, so a weekday over 7 days, or an hour over 24, can start in it twice:
 * only the newest keeps its label, as in a range with no change.
 */
export function timeTicks(
  times: number[],
  rangeMs: number,
  timeZone: string | undefined
): number[] {
  const step = TICK_STEPS.find(([range]) => rangeMs <= range)?.[1] ?? DAY_MS;
  const ticks: number[] = [];
  let previous: number | undefined;
  for (const t of times) {
    const wall = wallClock(t, timeZone);
    const bucket = Math.floor(wall / step);
    if (previous === undefined ? wall % step === 0 : bucket !== previous) ticks.push(t);
    previous = bucket;
  }
  const named = new Set<string>();
  return ticks
    .reverse()
    .filter((t) => {
      const label = formatTick(t, rangeMs, timeZone);
      if (named.has(label)) return false;
      named.add(label);
      return true;
    })
    .reverse();
}

const offsets = new Map<string, Intl.DateTimeFormat>();

/** The zone's offset from UTC at `t`, as `GMT+1`: what tells apart two times of the same wall clock. */
function offsetOf(t: number, timeZone: string | undefined): string {
  const key = timeZone ?? '';
  let format = offsets.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-GB', { timeZoneName: 'shortOffset', timeZone });
    offsets.set(key, format);
  }
  return format.formatToParts(t).find((p) => p.type === 'timeZoneName')?.value ?? '';
}

/**
 * The categories of a chart, one per point of `times`: the time as `formatAxis` writes it.
 * Across a change of daylight saving time the wall clock gives some times twice in the range (the
 * hour repeated at the change to winter time, or the first hour of a range that gains the hour of
 * summer time); those carry the zone's offset as well. No two points of a series on
 * `(start, end]`, as `queryRange` answers, share a category: the axis places a tick on the first
 * point of its category, and the tooltip says which of the two it is.
 */
export function axisCategories(
  times: number[],
  rangeMs: number,
  timeZone: string | undefined
): string[] {
  const plain = times.map((t) => formatAxis(t, rangeMs, timeZone));
  const count = new Map<string, number>();
  for (const c of plain) count.set(c, (count.get(c) ?? 0) + 1);
  return plain.map((c, i) => (count.get(c)! > 1 ? `${c} ${offsetOf(times[i]!, timeZone)}` : c));
}

const tickFormats = new Map<string, Intl.DateTimeFormat>();

/** A label of the time axis: `HH:MM` up to 24 hours, the weekday beyond, as `timeTicks` steps by day there. */
export function formatTick(t: number, rangeMs: number, timeZone: string | undefined): string {
  const byDay = rangeMs > DAY_MS;
  const key = `${byDay ? 'd' : 'm'}/${timeZone ?? ''}`;
  let format = tickFormats.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(
      'en-GB',
      byDay
        ? { weekday: 'short', timeZone }
        : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }
    );
    tickFormats.set(key, format);
  }
  return format.format(t);
}

/**
 * The time axis of a chart that draws `times`: its categories, those it labels, and their labels, in
 * the zone of the preferences. The axis labels round times; the tooltip writes the full category.
 * The three stay the same while the times and the range do: a chart drawn again starts its draw over.
 */
export function useTimeAxis(times: number[], rangeMs: number) {
  const timeZone = useTimeZone();
  const categories = useMemo(
    () => axisCategories(times, rangeMs, timeZone),
    [times, rangeMs, timeZone]
  );
  const ticks = useMemo(() => {
    const category = new Map(times.map((t, i) => [t, categories[i]!]));
    return new Map(
      timeTicks(times, rangeMs, timeZone).map((t) => [
        category.get(t)!,
        formatTick(t, rangeMs, timeZone),
      ])
    );
  }, [times, categories, rangeMs, timeZone]);
  const xTicks = useMemo(() => [...ticks.keys()], [ticks]);
  const formatXTick = useCallback(
    (category: string | number) => ticks.get(String(category)) ?? String(category),
    [ticks]
  );
  return { categories, xTicks, formatXTick };
}
