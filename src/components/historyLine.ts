import { formatAxis, zoneSuffix } from '../app/time';

const DAY_MS = 86_400_000;

/**
 * What a chart that reaches back before the measured history of its series says of the generated
 * past it draws there, and from when the history is measured; null when it draws none. `start` is
 * where the chart's window begins and `since` where the measured history of its series began, as
 * the Director said with the same answer (null without a Director: only the simulator has a
 * generated past).
 */
export function historyLine(
  start: number | null,
  since: number | null,
  timeZone: string | undefined
): string | null {
  if (since === null || start === null || start >= since) return null;
  return `Before ${formatAxis(since, DAY_MS, timeZone)}${zoneSuffix(timeZone)}: generated history (demo)`;
}
