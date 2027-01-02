import type { LogLine as ViewerLine } from '@sckyzo/cosmos-react';
import { LOG_LEVELS, type LogLevel } from '../../data/logLevels';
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

/** The levels to ask Loki for: none is no filter, and the lines of no known level come too. */
export const askedLevels = ({ levels }: Pick<LogFilters, 'levels'>): LogLevel[] =>
  LOG_LEVELS.every((l) => levels.has(l)) ? [] : LOG_LEVELS.filter((l) => levels.has(l));

/** `filters` with that value of a field of a line, as the panel of the line gives it. */
export function filterOn(filters: LogFilters, field: string, value: string): LogFilters {
  if (field === 'host') return { ...filters, host: value };
  if (field === 'unit') return { ...filters, unit: value };
  if (field === 'level') {
    return { ...filters, levels: new Set(LOG_LEVELS.filter((l) => l === value)) };
  }
  return filters;
}

/** The viewer's line on a page of every host: the host is its source, the unit leads the message, both are also fields. */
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

/** The viewer's line on the page of its host: the unit is its source. */
export function toHostLine(l: LogLine): ViewerLine {
  return {
    id: l.id,
    time: l.ts,
    level: toViewerLevel(l.level),
    source: l.unit ?? undefined,
    message: l.text,
    fields: {
      ...(l.unit !== null && { unit: l.unit }),
      ...(l.level !== null && { level: l.level }),
    },
  };
}
