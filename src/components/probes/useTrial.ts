import { useCallback, useEffect, useMemo, useState } from 'react';
import { LoginRefused } from '../../app/session';
import { ReadError } from '../../data/readError';
import { useSource, type DataSource } from '../../data/source';
import { TrialRefused, type ProbeQuery, type TrialNow, type TrialPast } from '../../data/trial';

/** How long the form has to stay the same before it is tried by itself. */
const SETTLE_MS = 600;

export type Trial = {
  /**
   * `idle`: nothing to try. `refused`: Prometheus, or BBUI, says no to the query. `silent`: no answer
   * came. `failed`: it could not be asked, or its answer not read.
   */
  state: 'idle' | 'asking' | 'done' | 'refused' | 'silent' | 'failed';
  /** Which try this is the result of, for what holds for one only; null until it has one. */
  id: object | null;
  /** The answer, once `done`. */
  now: TrialNow | null;
  /**
   * The hosts that had a job then: with those of a later time, the verdict would change, and a
   * screen reader would read it again, while nothing is tried.
   */
  running: ReadonlySet<string>;
  /** The last days, which come after the answer; null when no series is of a chosen host. */
  past: TrialPast | 'asking' | Error | null;
  /** The time that both were asked for. */
  end: number | null;
  /** Why it is `refused`, `silent` or `failed`. */
  message: string | null;
  /** Tries now, without the wait. */
  run(): void;
};

type Answer = Omit<Trial, 'run' | 'id'>;

const NONE: ReadonlySet<string> = new Set();

const nothing = (state: Trial['state']): Answer => ({
  state,
  now: null,
  running: NONE,
  past: null,
  end: null,
  message: null,
});
const IDLE = nothing('idle');
const ASKING = nothing('asking');

const errorOf = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

function failureOf(e: unknown): Answer {
  if (e instanceof LoginRefused) {
    return { ...nothing('failed'), message: 'your login is no longer accepted.' };
  }
  const { message } = errorOf(e);
  if (
    e instanceof TrialRefused ||
    (e instanceof ReadError && (e.answered || e.kind === 'rejected'))
  ) {
    return { ...nothing('refused'), message };
  }
  if (!(e instanceof ReadError) || e.kind !== 'down') return { ...nothing('failed'), message };
  const why = 'The query may be too heavy, or Prometheus may be down.';
  // When BBUI gave no answer, nobody knows of the query nor of Prometheus.
  const isOfTool = e.late && !e.ofBbui;
  return {
    ...nothing('silent'),
    message: isOfTool ? `${message.replace(/\.$/, '')}. ${why}` : message,
  };
}

/**
 * Tries a query on the hosts `on`, 600 ms after the last change of either: a list with the same
 * names is no change. `q` is null while there is nothing to try. An answer to an older form is
 * dropped, and its questions are given up, as they are when the panel closes.
 */
export function useTrial(q: ProbeQuery | null, on: string[]): Trial {
  const source = useSource();
  const form = useMemo(
    () => (q === null || on.length === 0 ? null : JSON.stringify([q, on])),
    [q, on]
  );
  // A press of Enter: for the form as it was then.
  const [pressed, setPressed] = useState<{ form: string } | null>(null);
  const press = pressed?.form === form ? pressed : null;
  const [answer, setAnswer] = useState<{
    source: DataSource;
    form: string;
    press: typeof press;
    id: object;
    is: Answer;
  } | null>(null);

  useEffect(() => {
    if (form === null) return;
    const [{ query, side, threshold }, names] = JSON.parse(form) as [ProbeQuery, string[]];
    const left = new AbortController();
    const { signal } = left;
    const id = {};
    const give = (is: Answer) => {
      if (!signal.aborted) setAnswer({ source, form, press, id, is });
    };
    const ask = async () => {
      const { now: end, hosts } = source.getSnapshot();
      const running = new Set(
        hosts.flatMap((h) => (h.slurm === 'alloc' || h.slurm === 'mix' ? [h.name] : []))
      );
      let now: TrialNow;
      try {
        now = await source.queryTrial({ query, hosts: names, end, signal });
      } catch (e) {
        give(failureOf(e));
        return;
      }
      const done: Answer = { ...nothing('done'), now, running, end };
      if (now.label === null || signal.aborted) {
        give(done);
        return;
      }
      give({ ...done, past: 'asking' });
      const { label } = now;
      const past = await source
        .queryTrialPast({ query, side, threshold, hosts: names, label, end, signal })
        .catch(errorOf);
      give({ ...done, past });
    };
    const timer = setTimeout(() => void ask(), press === null ? SETTLE_MS : 0);
    return () => {
      clearTimeout(timer);
      left.abort();
      // The same form may come back later: it is tried again then.
      setAnswer(null);
    };
  }, [source, form, press]);

  const run = useCallback(() => {
    if (form !== null) setPressed({ form });
  }, [form]);
  const current =
    answer?.source === source && answer.form === form && answer.press === press ? answer : null;
  return { ...(form === null ? IDLE : (current?.is ?? ASKING)), id: current?.id ?? null, run };
}
