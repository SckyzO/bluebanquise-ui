import { TooltipHelp } from '@sckyzo/cosmos-react';
import { rangePhrase } from '../../app/timeRange';
import { LOG_QUERY_LIMIT } from '../../data/logQuery';
import { COUNT_LIMIT_MS } from './useLogCounts';

/** The LogQL of the filters, as Loki is asked it. */
export function LogQueryLine({ logql, range }: { logql: string; range: string }) {
  return (
    <p className="text-sm text-(--color-text-secondary)">
      <span className="sr-only">LogQL query: </span>
      <code className="font-mono break-all text-(--color-text-primary)">{logql}</code> for the{' '}
      {rangePhrase(range)}
    </p>
  );
}

const LIMIT_NOTE = `Loki is asked for at most ${LOG_QUERY_LIMIT} lines per query`;
const COUNT_NOTE =
  `${LIMIT_NOTE}. The level buttons count the lines up to a range of 1 hour, while Loki counts ` +
  `them within ${COUNT_LIMIT_MS / 1000} seconds: a longer count would hold up the lines.`;

/** Beside the title of the panel. `isCluster`: the lines are those of every host. */
export function LogLimitHelp({ isCluster = false }: { isCluster?: boolean }) {
  const text = isCluster ? COUNT_NOTE : LIMIT_NOTE;
  return <TooltipHelp text={text} labels={{ label: text }} />;
}
