import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRun } from '../../app/directorContext';
import { hiddenTab } from '../../app/hidden';
import { LoginRefused } from '../../app/session';
import type { LogQuery } from '../../data/logQuery';
import type { LogLine } from '../../data/model';
import { useSource } from '../../data/source';
import { MAX_LINES } from './lines';

/** The query by value: `levels` is a set to Loki, so its order does not make a new query. */
const queryKey = (q: LogQuery | null) =>
  JSON.stringify(q === null ? null : { ...q, levels: [...q.levels].sort() });

/** How long after a failure the source is asked again. */
const RETRY_MS = 30_000;

/**
 * `view` and the lines of `more` whose id it does not hold, the newest `MAX_LINES`, oldest first: a
 * line can come long after those written after it.
 */
function append(view: LogLine[], more: LogLine[]): LogLine[] {
  const held = new Set(view.map((l) => l.id));
  const added = more.filter((l) => !held.has(l.id));
  return [...view, ...added].sort((a, b) => a.ts - b.ts).slice(-MAX_LINES);
}

type Gap = { from: number; to: number };

/** One time that has both. */
const joined = (a: Gap | null, b: Gap): Gap =>
  a === null ? b : { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) };

type View = {
  lines: LogLine[];
  fresh: number;
  over: boolean;
  loading: boolean;
  error: string | null;
  stale: string | null;
  missing: Gap | null;
};
const LOADING: View = {
  lines: [],
  fresh: 0,
  over: false,
  loading: true,
  error: null,
  stale: null,
  missing: null,
};

const NOTHING: View = { ...LOADING, loading: false };

/**
 * A bounded view of a log query that follows. It runs the query on mount, when `q` changes by
 * value and when `paused` goes back to false, and appends what the tail delivers, keeping the
 * newest `MAX_LINES`: the window sets where the view starts, it does not slide.
 *
 * The tail starts before the query, so no line that arrives while the query runs is lost; a line
 * in both is kept once (by id; the ids compared are those of the view and of the answer, so
 * nothing grows with the time the page stays open). While paused the tail keeps running, only to
 * count `fresh`: it keeps the source ticking. `over`: the source left lines out while paused, and
 * the count is too low. `oldest` is the time of the oldest line in `lines`.
 * A query that fails gives `error`, stops the tail, and both start again 30 s later, or when a
 * hidden tab shows again; a filter change, or pause then resume, runs it at once. So does a new run
 * of the demo: the lines on screen are of the world it replaced. A refused login is no `error`:
 * the banner over the page says it. A tail that fails keeps the lines: `stale` says why, until it
 * goes again. `missing`: when lines may be in neither the answer nor the tail, until the same query is
 * answered again, which `again` asks for, or another one takes its place. With no `q` there is nothing to ask: no line, and nothing loads.
 */
export function useLogs(
  q: LogQuery | null,
  paused: boolean
): {
  lines: LogLine[];
  fresh: number;
  over: boolean;
  oldest: number | null;
  loading: boolean;
  error: string | null;
  stale: string | null;
  missing: Gap | null;
  again(): void;
  /** Counts the runs of the query: it changes each time the view starts over. */
  run: number;
} {
  const source = useSource();
  const world = useRun();

  // `q` as of its last change by value, so a new object with the same values runs nothing.
  const [stable, setStable] = useState(q);
  if (queryKey(stable) !== queryKey(q)) setStable(q);

  // Each resume is a new run of the query, and so is each `again`.
  const [wasPaused, setWasPaused] = useState(paused);
  const [asks, setAsks] = useState(0);
  if (wasPaused !== paused) {
    setWasPaused(paused);
    if (!paused) setAsks(asks + 1);
  }

  const pausedRef = useRef(paused);
  // A layout effect: the ref is current before any delivery of the tail can read it.
  useLayoutEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const [view, setView] = useState(LOADING);

  // A new run starts from an empty view that loads.
  const [run, setRun] = useState({ source, world, stable, asks, count: 0 });
  if (run.source !== source || run.world !== world || run.stable !== stable || run.asks !== asks) {
    setRun({ source, world, stable, asks, count: run.count + 1 });
    const isSame = run.source === source && run.world === world && run.stable === stable;
    // The lines are still missing until the answer, which may not come.
    setView((v) => ({ ...LOADING, missing: isSame ? v.missing : null }));
  }

  useEffect(() => {
    if (stable === null) return;
    const asked = stable;
    let stop = () => {};
    let retry: ReturnType<typeof setTimeout> | undefined;
    /** A run is due: it starts as soon as the tab shows. */
    let isDue = true;

    function start() {
      if (!isDue || hiddenTab.now()) return;
      isDue = false;
      clearTimeout(retry);
      const asking = new AbortController();
      const { signal } = asking;
      let lines: LogLine[] = [];
      let answered = false;
      /** The ids of the answer: the tail may give its lines again, those the view cut too. */
      let given: ReadonlySet<string> = new Set();
      // Lines the tail delivered before the answer; only the newest ones can reach the view.
      let early: LogLine[] = [];
      let fresh = 0;
      /** What this run was told to be missing, which its own answer does not bring. */
      let missing: View['missing'] = null;

      const stopTail = source.tailLogs(asked, {
        onLines(delivered, more) {
          if (signal.aborted) return;
          if (!answered) {
            early = append(early, delivered);
            return;
          }
          const added = delivered.filter((l) => !given.has(l.id));
          if (pausedRef.current) {
            fresh += added.length;
            setView((v) => ({ ...v, fresh, over: v.over || more }));
          } else {
            lines = append(lines, added);
            setView((v) => ({ ...v, lines }));
          }
        },
        onError(stale) {
          if (!signal.aborted) setView((v) => ({ ...v, stale }));
        },
        onMissing(gap) {
          if (signal.aborted) return;
          missing = joined(missing, gap);
          setView((v) => ({
            ...v,
            missing: joined(v.missing, gap),
            // The count has only the lines that came.
            over: v.over || pausedRef.current,
          }));
        },
      });
      stop = () => {
        asking.abort();
        stopTail();
      };

      source.queryLogs(asked, signal).then(
        (answer) => {
          if (signal.aborted) return;
          answered = true;
          given = new Set([...answer, ...early].map((l) => l.id));
          lines = append(answer, early);
          early = [];
          setView((v) => ({
            ...LOADING,
            stale: v.stale,
            missing,
            lines,
            loading: false,
          }));
        },
        (reason: unknown) => {
          if (signal.aborted) return;
          stop();
          isDue = true;
          retry = setTimeout(start, RETRY_MS);
          setView((v) => ({
            ...LOADING,
            missing: v.missing,
            ...(!(reason instanceof LoginRefused) && {
              loading: false,
              error: reason instanceof Error ? reason.message : String(reason),
            }),
          }));
        }
      );
    }

    start();
    const unwatch = hiddenTab.subscribe(start);
    return () => {
      unwatch();
      clearTimeout(retry);
      stop();
    };
  }, [source, world, stable, asks]);

  let oldest: number | null = null;
  for (const l of view.lines) oldest = oldest === null ? l.ts : Math.min(oldest, l.ts);
  const again = () => setAsks((n) => n + 1);
  return { ...(stable === null ? NOTHING : view), oldest, again, run: run.count };
}
