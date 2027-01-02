import type { LogLine as ViewerLine } from '@sckyzo/cosmos-react';
import type { LogLevel } from '../../data/logLevels';
import type { LogLine } from '../../data/model';
import { toViewerLevel } from './levels';

/** Lines the log view keeps: the memory of the page is bounded, whatever the stream does. */
export const MAX_LINES = 400;
/** Those it shows on a phone, where they are all in the page. */
export const PHONE_LINES = 50;

export interface LogFilters {
  host: string;
  group: string;
  rack: string;
  unit: string;
  /** The levels to show; every level of `LOG_LEVELS` is no filter on levels. */
  levels: ReadonlySet<LogLevel>;
  contains: string;
}

/** The viewer's line: the host is its source, the unit leads the message, both are also fields. */
export function toViewerLine(l: LogLine): ViewerLine {
  return {
    id: l.id,
    time: l.ts,
    level: toViewerLevel(l.level),
    source: l.host ?? undefined,
    message: l.unit === null ? l.text : `${l.unit}: ${l.text}`,
    fields: {
      ...(l.host !== null && { host: l.host }),
      ...(l.unit !== null && { unit: l.unit }),
      ...(l.level !== null && { level: l.level }),
    },
  };
}
