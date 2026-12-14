import { TooltipHelp } from '@sckyzo/cosmos-react';
import { formatAxis, useTimeZone } from '../app/time';

const DAY_MS = 86_400_000;

/**
 * A chart that reaches back before the measured history of its series draws a generated past
 * there: this hint says so, and from when the history is measured. `start` is where the chart's
 * window begins and `since` where the measured history of its series began, as the Director said
 * with the same answer (null without a Director: only the simulator has a generated past).
 */
export function HistoryNote({ start, since }: { start: number | null; since: number | null }) {
  const timeZone = useTimeZone();
  if (since === null || start === null || start >= since) return null;
  const text = `Before ${formatAxis(since, DAY_MS, timeZone)}: generated history (demo)`;
  return <TooltipHelp text={text} labels={{ label: text }} />;
}
