import { useCallback, useEffect, useRef, useState } from 'react';
import { useRun } from '../../app/directorContext';
import { LoginRefused } from '../../app/session';
import { useSource, type DataSource } from '../../data/source';
import type { Tried } from '../../data/packTrial';

/** One probe run once on some hosts, with a row for each from the start. */
export type ProbeRun = {
  /** Tells a run from another, for what holds for one only. */
  id: object;
  /** As it was run, whatever the form says since. */
  probe: string;
  args: string;
  rows: Tried[];
  /** When the last host was done; null while one is not. */
  endedAt: number | null;
};

/** The script of a probe, whose name in the inventory may go on after an `@`. */
export const scriptOf = (probe: string): string => probe.replace(/@.*$/, '');

function reasonOf(e: unknown): string {
  if (e instanceof LoginRefused) return 'Your login is no longer accepted.';
  return e instanceof Error ? e.message : String(e);
}

const isDone = ({ test, error }: Tried) => test !== null || error !== null;

/**
 * Runs a probe on some hosts, all at once and one question each: a host that gives no result keeps
 * its reason in its row, and the others go on. A new run gives up the one before, and so does the
 * end of the panel. What a run found goes with its cluster when the demo makes another.
 */
export function useProbeTests(): {
  run: ProbeRun | null;
  start(probe: string, args: string, hosts: readonly string[]): void;
  /** Forgets the run, and gives up what is left of it. */
  drop(): void;
} {
  const source = useSource();
  const cluster = useRun();
  const [held, setHeld] = useState<{
    source: DataSource;
    cluster: number;
    run: ProbeRun;
  } | null>(null);
  const left = useRef<AbortController | null>(null);
  useEffect(() => () => left.current?.abort(), [source]);

  const start = useCallback(
    (probe: string, args: string, hosts: readonly string[]) => {
      left.current?.abort();
      const mine = new AbortController();
      left.current = mine;
      const { signal } = mine;
      const id = {};
      const rows = hosts.map((host): Tried => ({ host, test: null, error: null }));
      setHeld({ source, cluster, run: { id, probe, args, rows, endedAt: null } });
      const give = (row: Tried) => {
        const { now } = source.getSnapshot();
        setHeld((was) => {
          // One given up may still answer.
          if (was?.run.id !== id) return was;
          const next = was.run.rows.map((r) => (r.host === row.host ? row : r));
          return {
            ...was,
            run: { ...was.run, rows: next, endedAt: next.every(isDone) ? now : null },
          };
        });
      };
      for (const host of hosts) {
        source.testProbe({ host, probe: scriptOf(probe), args, signal }).then(
          (test) => give({ host, test, error: null }),
          (e: unknown) => give({ host, test: null, error: reasonOf(e) })
        );
      }
    },
    [source, cluster]
  );
  const drop = useCallback(() => {
    left.current?.abort();
    setHeld(null);
  }, []);
  const isMine = held?.source === source && held.cluster === cluster;
  return { run: isMine ? held.run : null, start, drop };
}
