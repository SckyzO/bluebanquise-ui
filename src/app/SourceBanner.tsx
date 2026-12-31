import { AlertBanner } from '@sckyzo/cosmos-react';
import { useContext } from 'react';
import { selectSnapshot, useSnapshot } from '../data/source';
import { troublesOf } from '../data/troubles';
import { blockageText } from './blockage';
import { LoginBlockedContext, LoginRefusedContext } from './role';
import { LOGIN_REFUSED } from './session';
import { useTimeZone } from './time';
import { useReader } from './useReader';

// Stronger than those of Cosmos: the banner must show among the colored tiles.
const EDGES = { danger: 'border-red-500/60!', warning: 'border-amber-500/50!' };

/**
 * What the page no longer gets, and what it costs: the sources that do not answer or that give old
 * data, or all of them once the login is no longer accepted, or checked. The page stays, with what
 * it read last. The shell shows it over every page, but for the Overview, which has it under its
 * title.
 */
export function SourceBanner({ className = '' }: { className?: string }) {
  const refused = useContext(LoginRefusedContext);
  const blocked = useContext(LoginBlockedContext);
  const timeZone = useTimeZone();
  const reader = useReader();
  const snapshot = useSnapshot(selectSnapshot);
  // First: the reads have stopped, so an outage would only grow older.
  if (refused) {
    return (
      <AlertBanner intent="warning" className={className}>
        {LOGIN_REFUSED.title} {LOGIN_REFUSED.hint}
      </AlertBanner>
    );
  }
  // Every source is quiet then, and none is at fault.
  if (blocked !== null) {
    const { title, hint } = blockageText(blocked, timeZone);
    return (
      <AlertBanner intent="warning" className={className}>
        {title} {hint}
      </AlertBanner>
    );
  }
  const troubles = troublesOf(snapshot, reader);
  if (troubles === null) return null;
  const { intent, lines, others } = troubles;
  // The age changes all the time: only what comes before it is announced to a screen reader.
  return (
    <AlertBanner
      intent={intent}
      role="none"
      bodyAs="div"
      className={`gap-4! px-4! py-2.5! max-sm:flex-col max-sm:items-start max-sm:gap-1.5! [&>svg]:size-5! ${EDGES[intent]} ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <div className="flex min-w-0 flex-col gap-1">
          {lines.map(({ key, what, age, rest }) => (
            <p key={key} className="font-normal text-(--color-text-secondary)">
              <strong className="font-semibold text-(--color-text-primary)">
                <span role="alert">{what}</span>
                {age}
              </strong>{' '}
              {rest}
            </p>
          ))}
        </div>
        {others !== null && (
          <span className="ml-auto text-xs font-normal text-(--color-text-secondary)">
            {others}
          </span>
        )}
      </div>
    </AlertBanner>
  );
}
