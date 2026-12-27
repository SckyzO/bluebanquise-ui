import { useLayoutEffect, useState } from 'react';
import type { ConsoleRead } from './model';
import { useSource } from './source';

/**
 * The console of a host, followed for as long as the component shows: null until the source has
 * said something of this host.
 */
export function useConsole(host: string): ConsoleRead | null {
  const source = useSource();
  // With its host: the lines of the previous one never show under the name of the next.
  const [last, setLast] = useState<{ host: string; read: ConsoleRead } | null>(null);
  // Before the paint: a source that answers at once never shows the wait of one that does not.
  useLayoutEffect(
    () => source.tailConsole(host, (read) => setLast({ host, read })),
    [source, host]
  );
  return last?.host === host ? last.read : null;
}
