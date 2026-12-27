import { AlertBanner } from '@sckyzo/cosmos-react';
import { useContext } from 'react';
import type { Snapshot } from '../data/model';
import { outagesOf, outageText } from '../data/outages';
import { useSnapshot } from '../data/source';
import { blockageText } from './blockage';
import { LoginBlockedContext, LoginRefusedContext } from './role';
import { LOGIN_REFUSED } from './session';
import { useTimeZone } from './time';

function selectOutage(s: Snapshot) {
  const outage = outagesOf(s);
  return outage === null ? null : outageText(outage, s.now);
}

/**
 * On a live site, what the page no longer gets: its sources that have gone quiet, or all of them
 * once the login is no longer accepted, or checked. The page stays, with what it read last.
 */
export function SourceBanner() {
  const refused = useContext(LoginRefusedContext);
  const blocked = useContext(LoginBlockedContext);
  const timeZone = useTimeZone();
  const outage = useSnapshot(selectOutage);
  // First: the reads have stopped, so an outage would only grow older.
  if (refused) {
    return (
      <AlertBanner intent="warning" className="mb-4">
        {LOGIN_REFUSED.title} {LOGIN_REFUSED.hint}
      </AlertBanner>
    );
  }
  // Every source is quiet then, and none is at fault.
  if (blocked !== null) {
    const { title, hint } = blockageText(blocked, timeZone);
    return (
      <AlertBanner intent="warning" className="mb-4">
        {title} {hint}
      </AlertBanner>
    );
  }
  if (outage === null) return null;
  // The age changes all the time: only what comes before it is announced to a screen reader.
  return (
    <AlertBanner intent="warning" role="none" className="mb-4">
      <span role="alert">{outage.what}</span> {outage.detail}
    </AlertBanner>
  );
}
