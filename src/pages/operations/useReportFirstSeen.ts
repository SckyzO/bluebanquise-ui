// First-seen times (spec §3): the keys of the signals with no time of their own go to the store,
// which keeps when a UI first saw each, and drops a key a day after it was last sent. Sent from the
// Shell, so the band, Now and the Overview agree whatever page is open.
import { useEffect } from 'react';
import { useRole } from '../../app/role';
import type { Snapshot } from '../../data/model';
import { useSnapshot, useSource } from '../../data/source';
import { endedKeys, untimedKeys } from './issues';

const RESEND_MS = 10 * 60_000;

// What calls for a report: the user the board is read for, the board's revision, the ten-minute slot,
// the key set and the keys that ended, without their times, which move with the clock. One string,
// equal between their changes, so a tick that moves none of them renders nothing and sends nothing.
// Null before the board has answered: a live site that has just opened has read nothing yet, and the
// set would be empty. Null too while a pack is judged at an earlier time, in a hidden tab: its hosts
// are as they were then, and a report would bring back what has ended since.
function selectReport(s: Snapshot): string | null {
  const { supervision, slurm } = s.sources;
  if (s.reads.board.asOf === null) return null;
  if (supervision.judgedAt !== undefined || slurm.judgedAt !== undefined) return null;
  const shown = untimedKeys(s).join(' ');
  const ended = endedKeys(s).map(({ key }) => key);
  return `${s.board.me.user}|${s.board.revision}|${Math.floor(s.now / RESEND_MS)}|${shown}|${ended.join(' ')}`;
}

/**
 * Sends the whole key set when it changes, on every revision of the board and at least every ten
 * minutes, so a key shown for long is never a day past its last report; and when the identity
 * changes. Only a role that can write sends (D7), on a source with a store: the keys carry Slurm
 * reasons, and phase 2's store answers a viewer 403, as the simulated one drops a viewer's report.
 * The switch back to an operator sends at once. A set with no key goes too: the store then drops the
 * keys that nobody has sent for a day, which would else date the same failure, until its own report.
 * The keys whose failure is over go with it, for the store to forget them at once (`endedKeys`).
 */
export function useReportFirstSeen(): void {
  const source = useSource();
  const { canWrite } = useRole();
  const report = useSnapshot(selectReport);
  useEffect(() => {
    if (!canWrite || report === null) return;
    const snapshot = source.getSnapshot();
    // A report that fails is dropped, with no toast: nobody asked for it, and the next one sends the
    // whole set again.
    source.store
      .reportFirstSeen(snapshot.now, untimedKeys(snapshot), endedKeys(snapshot))
      .catch(() => {});
  }, [source, report, canWrite]);
}
