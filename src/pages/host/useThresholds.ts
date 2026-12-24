import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRun } from '../../app/directorContext';
import { LoginRefused } from '../../app/session';
import type { AlertRule } from '../../data/model';
import type { Part } from '../../data/normalize/parts';
import type { HostMetric } from '../../data/range';
import { useSource } from '../../data/source';
import { lineOf, thresholdsOf, type Thresholds } from '../../data/thresholds';
import type { RangeAnswer } from '../../data/useRangeQuery';
import { useRules } from '../../data/useRules';

export type HostThresholds =
  | { state: 'known'; thresholds: Thresholds }
  /** The rules never answered, or the question of the coverage failed. */
  | { state: 'unknown' };

/**
 * What `read` gives at the start of a pause, until its end; null while live. A page that opens
 * paused, or a new run of the demo, reads it then. What is not `answered` yet at the start is read
 * again until it is.
 */
export function useAtPause<T>(
  read: () => T,
  paused: boolean,
  answered: (value: T) => boolean = () => true
): T | null {
  const run = useRun();
  const take = () => ({ paused, run, value: paused ? read() : null });
  const [held, setHeld] = useState(take);
  const late = held.value !== null && !answered(held.value) && answered(read());
  if (held.paused !== paused || held.run !== run || late) setHeld(take());
  return held.value;
}

const haveRules = (part: Part<AlertRule[]>) => part.data !== null;

/**
 * The thresholds the alert rules of Prometheus set for this host on the chart of `metric`: null
 * while they are not known yet, and for a metric no rule can draw a line on. Prometheus says which
 * rules cover the host over the range of `chart`: it is asked when the host, the range or a selector
 * changes and when the chart gets its first point, not at each answer of the chart or of the rules.
 * After a failure, it is asked again at the next read of the rules.
 */
export function useThresholds(
  host: string,
  metric: HostMetric,
  chart: RangeAnswer,
  rangeMs: number,
  paused: boolean
): HostThresholds | null {
  const source = useSource();
  const part = useRules();
  // The lines stay where they were on pause, as the curve does, or where the first rules to answer
  // during it put them.
  const atPause = useAtPause(source.rules.get, paused, haveRules);
  const rules = atPause?.data ?? part.data;
  const lines = useMemo(
    () => rules?.flatMap((rule) => lineOf(rule) ?? []).filter((l) => l.metric === metric) ?? null,
    [rules, metric]
  );
  // The selectors and not the list of rules, which is a new one at each read.
  const question =
    lines === null
      ? null
      : JSON.stringify([host, rangeMs, ...new Set(lines.map((l) => l.selector))]);
  const [answer, setAnswer] = useState<{
    question: string;
    /** null after a failure. */
    covered: ReadonlySet<string> | null;
  } | null>(null);

  const latest = useRef({ lines, end: chart.end });
  useLayoutEffect(() => {
    latest.current = { lines, end: chart.end };
  });

  const canDraw = metric === 'memory' || metric === 'temperature';
  const drawn = (chart.series?.points.length ?? 0) > 0;
  useEffect(() => {
    if (!canDraw || !drawn || question === null) return;
    const left = new AbortController();
    // The read of the rules a failure came after.
    let failedAt: Part<AlertRule[]> | null = null;
    const ask = () => {
      const { lines, end } = latest.current;
      if (lines === null || end === null) return;
      source.queryCovered({ host, lines, rangeMs, end, signal: left.signal }).then(
        (covered) => {
          if (!left.signal.aborted) setAnswer({ question, covered });
        },
        (e: unknown) => {
          // The banner over the page says a refused login.
          if (left.signal.aborted || e instanceof LoginRefused) return;
          failedAt = source.rules.get();
          setAnswer({ question, covered: null });
        }
      );
    };
    ask();
    const unsubscribe = source.rules.subscribe(() => {
      if (failedAt === null || source.rules.get() === failedAt) return;
      failedAt = null;
      ask();
    });
    return () => {
      unsubscribe();
      left.abort();
    };
  }, [source, host, rangeMs, question, canDraw, drawn]);

  if (!canDraw) return null;
  if (lines === null) return part.failure === null ? null : { state: 'unknown' };
  if (answer === null || answer.question !== question) return null;
  return answer.covered === null
    ? { state: 'unknown' }
    : { state: 'known', thresholds: thresholdsOf(lines, metric, answer.covered) };
}
