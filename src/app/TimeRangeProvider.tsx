import { useMemo, useState, type ReactNode } from 'react';
import { TimeRangeContext } from './timeRangeContext';

/** Holds the last range picked in this session: the pages that open without `?range=` take it. */
export function TimeRangeProvider({ children }: { children: ReactNode }) {
  const [pick, setPick] = useState<string | null>(null);
  const value = useMemo(() => ({ pick, setPick }), [pick]);
  return <TimeRangeContext value={value}>{children}</TimeRangeContext>;
}
