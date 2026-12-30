import { useCallback, useEffect, useMemo, useState } from 'react';
import { ReadError } from '../../data/readError';
import { useSource, type DataSource } from '../../data/source';
import { TrialRefused, type ProbeQuery, type TrialNow, type TrialPast } from '../../data/trial';

/** How long the form has to stay the same before it is tried by itself. */
const SETTLE_MS = 600;

export type Trial = {
  /** `idle`: nothing to try. `refused`: the query is wrong. `silent`: Prometheus did not say. */
  state: 'idle' | 'asking' | 'done' | 'refused' | 'silent';
  /** The answer, once `done`. */
  now: TrialNow | null;
  /** The last days, which come after the answer; null when no series is of a chosen host. */
  past: TrialPast | 'asking' | Error | null;
  /** The time that both were asked for. */
  end: number | null;
  /** Why it is `refused`. */
  message: string | null;
  /** Tries now, without the wait. */
  run(): void;
};

type Answer = Omit<Trial, 'run'>;

const nothing = (state: Trial['state']): Answer => ({
  state,
  now: null,
  past: null,
  end: null,
  message: null,
});
const IDLE = nothing('idle');
const ASKING = nothing('asking');

const errorOf = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

function failureOf(e: unknown): Answer {
  const refused = e instanceof TrialRefused || (e instanceof ReadError && e.kind === 'rejected');
  return refused ? { ...nothing('refused'), message: e.message } : nothing('silent');
}

/**
 * Tries a query on `hosts`, 600 ms after the last change of either: a list with the same names is
 * no change. `q` is null while there is nothing to try. An answer to an older form is dropped, and
 * its questions are given up, as they are when the panel closes.
 */
export function useTrial(q: ProbeQuery | null, hosts: string[]): Trial {
  const source = useSource();
  const form = useMemo(
    () => (q === null || hosts.length === 0 ? null : JSON.stringify([q, hosts])),
    [q, hosts]
  );
  // A press of Enter: for the form as it was then.
  const [pressed, setPressed] = useState<{ form: string } | null>(null);
  const press = pressed?.form === form ? pressed : null;
  const [answer, setAnswer] = useState<{
    source: DataSource;
    form: string;
    press: typeof press;
    is: Answer;
  } | null>(null);

  useEffect(() => {
    if (form === null) return;
    const [{ query, side, threshold }, names] = JSON.parse(form) as [ProbeQuery, string[]];
    const left = new AbortController();
    const { signal } = left;
    const give = (is: Answer) => {
      if (!signal.aborted) setAnswer({ source, form, press, is });
    };
    const ask = async () => {
      const end = source.getSnapshot().now;
      let now: TrialNow;
      try {
        now = await source.queryTrial({ query, hosts: names, end, signal });
      } catch (e) {
        give(failureOf(e));
        return;
      }
      const done: Answer = { ...nothing('done'), now, end };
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
    };
  }, [source, form, press]);

  const run = useCallback(() => {
    if (form !== null) setPressed({ form });
  }, [form]);
  const current =
    answer?.source === source && answer.form === form && answer.press === press ? answer.is : null;
  return { ...(form === null ? IDLE : (current ?? ASKING)), run };
}
