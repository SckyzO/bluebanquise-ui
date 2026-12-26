import { useEffect, useState } from 'react';
import type { FailureKind, ProbeGroup } from '../../data/model';
import { ReadError } from '../../data/readError';
import { useSource, type DataSource } from '../../data/source';

type GroupsError = { message: string; kind: FailureKind | null };

/**
 * The probe configuration of each inventory group. It asks once per mount and does not poll: the
 * inventory changes when the role runs, not by the second. With `enabled` false it asks nothing and
 * gives nothing, as for a viewer, who may not read it. `groups` and `error` are both null while the
 * answer is awaited; `retry` asks again, and so does a new source. An answer to an earlier request is
 * dropped. The `kind` of an error is null when the source does not say it, as the simulator.
 */
export function useProbeGroups(enabled: boolean): {
  groups: ProbeGroup[] | null;
  error: GroupsError | null;
  retry: () => void;
} {
  const source = useSource();
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{
    source: DataSource;
    attempt: number;
    groups: ProbeGroup[] | null;
    error: GroupsError | null;
  } | null>(null);
  const answered = answer?.source === source && answer.attempt === attempt ? answer : null;
  const wanted = enabled && answered === null;
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    source.queryProbeGroups().then(
      (groups) => {
        if (current) setAnswer({ source, attempt, groups, error: null });
      },
      (e: unknown) => {
        if (!current) return;
        const error = {
          message: e instanceof Error ? e.message : 'The groups could not be read.',
          kind: e instanceof ReadError ? e.kind : null,
        };
        setAnswer({ source, attempt, groups: null, error });
      }
    );
    return () => {
      current = false;
    };
  }, [source, attempt, wanted]);
  return {
    groups: enabled ? (answered?.groups ?? null) : null,
    error: enabled ? (answered?.error ?? null) : null,
    retry: () => setAttempt((n) => n + 1),
  };
}
