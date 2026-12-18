import { JOURNAL_DAY_MS } from '../../data/hostJournal';
import type { LogLine } from '../../data/model';
import { toViewerLevel } from '../logs/levels';

const SHOWN = 5;

/**
 * The lines of the Logs card: the warnings and above of the last 24 h, the five newest. `logs` is
 * oldest first, and so is the answer, as `LogViewer` takes its lines.
 */
export function cardLogs(logs: LogLine[], now: number): LogLine[] {
  return logs
    .filter((l) => {
      const level = toViewerLevel(l.level);
      return (
        (level === 'warn' || level === 'error' || level === 'fatal') && l.ts >= now - JOURNAL_DAY_MS
      );
    })
    .slice(-SHOWN);
}
