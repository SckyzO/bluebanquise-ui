import { AlertBanner } from '@sckyzo/cosmos-react';
import { useContext, useEffect, useState } from 'react';
import { selectSnapshot, useSnapshot } from '../data/source';
import { troublesOf, type TroubleLine } from '../data/troubles';
import { blockageText } from './blockage';
import { LoginBlockedContext, LoginRefusedContext } from './role';
import { SaidContext } from './said';
import { LOGIN_REFUSED } from './session';
import { useTimeZone } from './time';
import { useReader } from './useReader';

/**
 * What a screen reader hears when it comes, once: the Overview has its own banner, which must not
 * say again what the one of the page before has said.
 */
function Announced({ text }: { text: string }) {
  const said = useContext(SaidContext);
  const [isNew] = useState(() => said?.has(text) !== true);
  return <span role={isNew ? 'alert' : undefined}>{text}</span>;
}

// Stronger than those of Cosmos: the banner must show among the colored tiles.
const EDGES = { danger: 'border-red-500/60!', warning: 'border-amber-500/50!' };

/** What a screen reader hears of a line. */
const announcedOf = ({ what, rest, isRestSaid }: TroubleLine) =>
  isRestSaid ? [what, rest] : [what];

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
  const said = useContext(SaidContext);
  // First a login refused: the reads have stopped, so an outage would only grow older. Then one that
  // is blocked: every source is quiet, and none is at fault.
  const login = refused ? LOGIN_REFUSED : blocked && blockageText(blocked, timeZone);
  const loginText = login && `${login.title} ${login.hint}`;
  const troubles = loginText === null ? troublesOf(snapshot, reader) : null;
  const texts = loginText !== null ? [loginText] : (troubles?.lines ?? []).flatMap(announcedOf);
  // After each change: what is over is announced again when it comes back.
  useEffect(() => {
    said?.clear();
    for (const text of texts) said?.add(text);
  });
  if (loginText !== null) {
    return (
      <AlertBanner intent="warning" role="none" className={className}>
        <Announced key={loginText} text={loginText} />
      </AlertBanner>
    );
  }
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
          {lines.map(({ key, what, age, rest, isRestSaid }) => (
            <p key={key} className="font-normal text-(--color-text-secondary)">
              <strong className="font-semibold text-(--color-text-primary)">
                <Announced key={what} text={what} />
                {age}
              </strong>{' '}
              {isRestSaid ? <Announced key={rest} text={rest} /> : rest}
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
