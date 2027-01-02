import { TooltipHelp } from '@sckyzo/cosmos-react';
import { rangePhrase } from '../../app/timeRange';
import { LOG_QUERY_LIMIT } from '../../data/logQuery';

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

/** Beside the title of the panel. */
export const LogLimitHelp = () => <TooltipHelp text={LIMIT_NOTE} labels={{ label: LIMIT_NOTE }} />;
