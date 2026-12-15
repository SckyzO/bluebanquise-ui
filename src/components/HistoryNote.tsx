import { TooltipHelp } from '@sckyzo/cosmos-react';
import { useTimeZone } from '../app/time';
import { historyLine } from './historyLine';

/** `historyLine` as a help tooltip. */
export function HistoryNote({ start, since }: { start: number | null; since: number | null }) {
  const timeZone = useTimeZone();
  const text = historyLine(start, since, timeZone);
  if (text === null) return null;
  return <TooltipHelp text={text} icon="info" labels={{ info: text }} />;
}
