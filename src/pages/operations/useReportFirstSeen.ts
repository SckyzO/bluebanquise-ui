// First-seen times (spec §3): the keys of the signals with no time of their own go to the store,
// which keeps when a UI first saw each, and drops a key a day after it was last sent. Sent from the
// Shell, so the band, Now and the Overview agree whatever page is open.
import { useEffect } from 'react';
import type { Snapshot } from '../../data/model';
import { useSnapshot, useSource } from '../../data/source';
import { untimedKeys } from './issues';

const RESEND_MS = 10 * 60_000;

// What calls for a report: the key set, the board's revision and the ten-minute slot. One string,
// equal between their changes, so a tick that moves none of them renders nothing and sends nothing.
const selectReport = (s: Snapshot) =>
  `${s.board.revision}|${Math.floor(s.now / RESEND_MS)}|${untimedKeys(s).join(' ')}`;

/**
 * Sends the whole key set when it changes, on every revision of the board and at least every ten
 * minutes, so a key shown for long is never a day past its last report. Every role sends: the
 * source drops a viewer's report, as phase 2's store answers it 403.
 */
export function useReportFirstSeen(): void {
  const source = useSource();
  const report = useSnapshot(selectReport);
  useEffect(() => {
    const snapshot = source.getSnapshot();
    source.store.reportFirstSeen(snapshot.now, untimedKeys(snapshot));
  }, [source, report]);
}
