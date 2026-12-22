import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRun } from '../../app/directorContext';
import type { LogQuery } from '../../data/logQuery';
import type { LogLine } from '../../data/model';
import { useSource } from '../../data/source';
import { MAX_LINES } from './lines';

/** The query by value: `levels` is a set to Loki, so its order does not make a new query. */
const queryKey = (q: LogQuery) => JSON.stringify({ ...q, levels: [...q.levels].sort() });

/** `view` and the lines of `more` whose id it does not hold, the newest `MAX_LINES`. */
function append(view: LogLine[], more: LogLine[]): LogLine[] {
  const held = new Set(view.map((l) => l.id));
  const added = more.filter((l) => !held.has(l.id));
  return [...view, ...added].slice(-MAX_LINES);
}

/**
 * A bounded view of a log query that follows. It runs the query on mount, when `q` changes by
 * value and when `paused` goes back to false, and appends what the tail delivers, keeping the
 * newest `MAX_LINES`: the window sets where the view starts, it does not slide.
 *
 * The tail starts before the query, so no line that arrives while the query runs is lost; a line
 * in both is kept once (by id; the ids compared are those of the view and of the answer, so
 * nothing grows with the time the page stays open). While paused the tail keeps running, only to
 * count `fresh`: it keeps the source ticking. `oldest` is the time of the oldest line in `lines`.
 * A query that fails gives `error` and stops the tail; a filter change, or pause then resume,
 * runs it again. So does a new run of the demo: the lines on screen are of the world it replaced.
 */
export function useLogs(
  q: LogQuery,
  paused: boolean
): {
  lines: LogLine[];
  fresh: number;
  oldest: number | null;
  loading: boolean;
  error: string | null;
  /** Counts the runs of the query: it changes each time the view starts over. */
  run: number;
} {
  const source = useSource();
  const world = useRun();

  // `q` as of its last change by value, so a new object with the same values runs nothing.
  const [stable, setStable] = useState(q);
  if (queryKey(stable) !== queryKey(q)) setStable(q);

  // Each resume is a new run of the query.
  const [wasPaused, setWasPaused] = useState(paused);
  const [resumes, setResumes] = useState(0);
  if (wasPaused !== paused) {
    setWasPaused(paused);
    if (!paused) setResumes(resumes + 1);
  }

  const pausedRef = useRef(paused);
  // A layout effect: the ref is current before any delivery of the tail can read it.
  useLayoutEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const [view, setView] = useState<{
    lines: LogLine[];
    fresh: number;
    loading: boolean;
    error: string | null;
  }>({ lines: [], fresh: 0, loading: true, error: null });

  // A new run starts from an empty view that loads.
  const [run, setRun] = useState({ source, world, stable, resumes, count: 0 });
  if (
    run.source !== source ||
    run.world !== world ||
    run.stable !== stable ||
    run.resumes !== resumes
  ) {
    setRun({ source, world, stable, resumes, count: run.count + 1 });
    setView({ lines: [], fresh: 0, loading: true, error: null });
  }

  useEffect(() => {
    let current = true;
    let lines: LogLine[] = [];
    let answered = false;
    // Lines the tail delivered before the answer; only the newest ones can reach the view.
    let early: LogLine[] = [];
    let fresh = 0;

    let stop: (() => void) | null = source.tailLogs(stable, (more) => {
      if (!current) return;
      if (!answered) {
        early = [...early, ...more].slice(-MAX_LINES);
      } else if (pausedRef.current) {
        fresh += more.length;
        setView((v) => ({ ...v, fresh }));
      } else {
        lines = append(lines, more);
        setView((v) => ({ ...v, lines }));
      }
    });

    source.queryLogs(stable).then(
      (answer) => {
        if (!current) return;
        answered = true;
        lines = append(answer, early);
        early = [];
        setView({ lines, fresh, loading: false, error: null });
      },
      (reason: unknown) => {
        if (!current) return;
        current = false;
        stop?.();
        stop = null;
        early = [];
        setView({
          lines: [],
          fresh: 0,
          loading: false,
          error: reason instanceof Error ? reason.message : String(reason),
        });
      }
    );

    return () => {
      current = false;
      stop?.();
    };
  }, [source, world, stable, resumes]);

  let oldest: number | null = null;
  for (const l of view.lines) oldest = oldest === null ? l.ts : Math.min(oldest, l.ts);
  return { ...view, oldest, run: run.count };
}
