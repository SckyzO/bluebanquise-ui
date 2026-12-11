import type { LogLevelKey } from '@sckyzo/cosmos-react';

/** The Loki `level` labels the page filters on, with the word each shows. */
export const LOKI_LEVELS = ['error', 'warning', 'info'] as const;

/**
 * The level the Cosmos LogViewer draws for a Loki `level` label. Loki says `warning`, the viewer
 * `warn`; syslog's `err`, `crit`, `alert`, `emerg` and `panic` go to the viewer's `error` or
 * `fatal`, `notice` to `info`. A line with no level, or one this does not know, is `unknown`.
 */
export function toViewerLevel(level: string | null): LogLevelKey {
  switch (level?.toLowerCase()) {
    case 'trace':
      return 'trace';
    case 'debug':
      return 'debug';
    case 'info':
    case 'notice':
      return 'info';
    case 'warn':
    case 'warning':
      return 'warn';
    case 'err':
    case 'error':
      return 'error';
    case 'fatal':
    case 'crit':
    case 'critical':
    case 'alert':
    case 'emerg':
    case 'emergency':
    case 'panic':
      return 'fatal';
    default:
      return 'unknown';
  }
}
