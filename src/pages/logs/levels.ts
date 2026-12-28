import type { LogLevelKey } from '@sckyzo/cosmos-react';
import type { LogLevel } from '../../data/logLevels';

/** The level the Cosmos LogViewer draws: it says `warn`, and `unknown` for a line with none. */
export function toViewerLevel(level: LogLevel | null): LogLevelKey {
  if (level === null) return 'unknown';
  return level === 'warning' ? 'warn' : level;
}
