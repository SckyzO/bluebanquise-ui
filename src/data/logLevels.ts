// The levels of a log line, and the names a site writes them with.

/** From the worst. */
export const LOG_LEVELS = ['error', 'warning', 'info'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
/** How many lines of each level. Those of no known level are in none. */
export type LogCounts = Record<LogLevel, number>;

/** The names of syslog, of the kernel and of the programs that write their own. */
export const LEVEL_NAMES: Record<LogLevel, readonly string[]> = {
  error: ['emergency', 'emerg', 'panic', 'fatal', 'alert', 'critical', 'crit', 'error', 'err'],
  warning: ['warning', 'warn'],
  info: ['notice', 'informational', 'info', 'debug', 'trace'],
};

/** Any case. A name of no level gives null. */
export function logLevelOf(name: string): LogLevel | null {
  const lower = name.toLowerCase();
  return LOG_LEVELS.find((level) => LEVEL_NAMES[level].includes(lower)) ?? null;
}
