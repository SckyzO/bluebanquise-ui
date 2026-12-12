import { useEffect, useRef, useState } from 'react';
import type { LogQuery } from '../../data/logQuery';
import type { LogLine } from '../../data/model';
import { useSource } from '../../data/source';
import { MAX_LINES } from './lines';

/** The query by value: `levels` is a set to Loki, so its order does not make a new query. */
const queryKey = (q: LogQuery) => JSON.stringify({ ...q, levels: [...q.levels].sort() });

/** `view` and the lines of `more` not in `seen` yet (it takes them), the newest `MAX_LINES`. */
function append(view: LogLine[], more: LogLine[], seen: Set<string>): LogLine[] {
  const added = more.filter((l) => !seen.has(l.id));
  for (const l of added) seen.add(l.id);
  return added.length === 0 ? view : [...view, ...added].slice(-MAX_LINES);
}

/**
 * A bounded view of a log query that follows. It runs the query on mount, when `q` changes by
 * value and when `paused` goes back to false, and appends what the tail delivers, keeping the
 * newest `MAX_LINES`: the window sets where the view starts, it does not slide.
 *
 * The tail starts before the query, so no line that arrives while the query runs is lost; a line
 * in both is kept once (by id). While paused the tail keeps running, only to count `fresh`: it
 * keeps the source ticking, and resume needs no new subscription to count from.
 */
export function useLogs(
  q: LogQuery,
  paused: boolean
): { lines: LogLine[]; fresh: number; oldest: number | null; loading: boolean } {
  const source = useSource();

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
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const [view, setView] = useState<{
    lines: LogLine[];
    fresh: number;
    oldest: number | null;
    loading: boolean;
  }>({ lines: [], fresh: 0, oldest: null, loading: true });

  // A new run starts from an empty view that loads.
  const [run, setRun] = useState({ source, stable, resumes });
  if (run.source !== source || run.stable !== stable || run.resumes !== resumes) {
    setRun({ source, stable, resumes });
    setView({ lines: [], fresh: 0, oldest: null, loading: true });
  }

  useEffect(() => {
    let current = true;
    let lines: LogLine[] = [];
    let answered = false;
    // Ids of the lines in the view, and of those counted while paused.
    const seen = new Set<string>();
    const counted = new Set<string>();
    let early: LogLine[] = [];
    let oldest: number | null = null;
    let fresh = 0;

    const stop = source.tailLogs(stable, (more) => {
      if (!answered) {
        early = [...early, ...more];
      } else if (pausedRef.current) {
        const newer = more.filter((l) => !seen.has(l.id) && !counted.has(l.id));
        for (const l of newer) counted.add(l.id);
        fresh += newer.length;
        setView((v) => ({ ...v, fresh }));
      } else {
        lines = append(lines, more, seen);
        setView((v) => ({ ...v, lines }));
      }
    });

    source.queryLogs(stable).then(
      (answer) => {
        if (!current) return;
        answered = true;
        for (const l of answer) seen.add(l.id);
        oldest = answer.reduce<number | null>((m, l) => (m === null ? l.ts : Math.min(m, l.ts)), null);
        lines = append(answer.slice(-MAX_LINES), early, seen);
        early = [];
        setView({ lines, fresh, oldest, loading: false });
      },
      () => {
        if (current) setView((v) => ({ ...v, loading: false }));
      }
    );

    return () => {
      current = false;
      stop();
    };
  }, [source, stable, resumes]);

  return view;
}
