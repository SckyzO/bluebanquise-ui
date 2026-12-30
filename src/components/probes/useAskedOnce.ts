import { useEffect, useState } from 'react';
import { useRun } from '../../app/directorContext';
import type { FailureKind } from '../../data/model';
import { ReadError } from '../../data/readError';
import { useSource, type DataSource } from '../../data/source';

type ReadProblem = { message: string; kind: FailureKind | null };
type Asked<T> = { data: T | null; error: ReadProblem | null; retry: () => void };

/**
 * It asks once per mount and does not poll: the inventory changes when the role runs, not by the
 * second. With `enabled` false it asks nothing and gives nothing, as for a viewer, who may not read
 * it. `data` and `error` are both null while the answer is awaited; `retry` asks again, and so does a
 * new source, or a new cluster of the demo. An answer to an earlier request is dropped. The `kind` of
 * an error is null when the source does not say it, as the simulator. `ask` has to stay the same from
 * a render to the next.
 */
export function useAskedOnce<T>(
  enabled: boolean,
  ask: (source: DataSource) => Promise<T>
): Asked<T> {
  const source = useSource();
  const run = useRun();
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{
    source: DataSource;
    run: number;
    attempt: number;
    data: T | null;
    error: ReadProblem | null;
  } | null>(null);
  const answered =
    answer?.source === source && answer.run === run && answer.attempt === attempt ? answer : null;
  const wanted = enabled && answered === null;
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    ask(source).then(
      (data) => {
        if (current) setAnswer({ source, run, attempt, data, error: null });
      },
      (e: unknown) => {
        if (!current) return;
        const error = {
          message:
            e instanceof Error ? e.message : 'Supervision gave no answer that BBUI can read.',
          kind: e instanceof ReadError ? e.kind : null,
        };
        setAnswer({ source, run, attempt, data: null, error });
      }
    );
    return () => {
      current = false;
    };
  }, [source, run, attempt, wanted, ask]);
  return {
    data: enabled ? (answered?.data ?? null) : null,
    error: enabled ? (answered?.error ?? null) : null,
    retry: () => setAttempt((n) => n + 1),
  };
}
