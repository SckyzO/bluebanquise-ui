// What happened: the events and the jobs of the packs in one list, each action once (happened.ts).
import { Card, EmptyState, SegmentedControl } from '@sckyzo/cosmos-react';
import { History } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { focusableHeading } from '../../app/focus';
import type { WhatHappened } from '../../app/preferences';
import { usePreferences } from '../../app/preferencesContext';
import { useHasTool } from '../../app/site';
import { Feed } from '../../components/Feed';
import { JobResultDialog } from '../../components/JobResultDialog';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import { ScrollRegion } from '../../components/ScrollRegion';
import { useWindow } from '../../components/table/widths';
import { PACK_NAMES } from '../../data/actionNames';
import { happened } from '../../data/happened';
import { joinNames } from '../../data/joinNames';
import type { ActionJob, ClusterEvent, Snapshot } from '../../data/model';
import { noDataText, reasonOf } from '../../data/noData';
import { hasOperation, hasSlurm } from '../../data/packs';
import { readRefreshError } from '../../data/refreshError';
import { selectSnapshot, useSnapshot } from '../../data/source';

const TITLE = 'What happened';
const DAY_MS = 24 * 3_600_000;
const NO_EVENTS: ClusterEvent[] = [];

const OPTIONS: { value: WhatHappened; label: string }[] = [
  { value: 'all', label: 'Everything' },
  { value: 'actions', label: 'Actions' },
];

/** How far back a site with Loki goes: a day, or the oldest audit line when some are left out. */
function backTo({ now, auditCut, events }: Snapshot): { since: number; text: string } {
  const day = { since: now - DAY_MS, text: 'The last 24 hours' };
  const lines = auditCut ? events.filter((e) => e.audit !== undefined) : [];
  if (lines.length === 0) return day;
  // Newest first.
  const oldest = lines.at(-1)!.ts;
  if (oldest <= day.since) return day;
  return { since: oldest, text: `The last ${lines.length} pack events` };
}

type Listing = 'operation' | 'slurm';

/** Why some rows may be missing, a sentence for each source that has not answered; null for none. */
function waitingFor({ reads }: Snapshot, loki: boolean, listing: readonly Listing[]) {
  // Loki has the events of the packs, and Alertmanager's alerts make theirs.
  const events = [
    { read: reads.audit, source: 'Loki' },
    { read: reads.alerts, source: 'Alertmanager' },
  ];
  const awaited = [
    ...(loki ? events.filter(({ read }) => read.asOf === null) : []),
    ...listing
      .filter((pack) => reads[`${pack}Jobs`].asOf === null)
      .map((pack) => ({
        read: reasonOf(reads[`${pack}Summary`], reads[`${pack}Jobs`]),
        source: PACK_NAMES[pack],
      })),
  ];
  const sentences = new Set(awaited.map(noDataText));
  return sentences.size === 0 ? null : [...sentences].join(' ');
}

/** Only for who `useHasHappened`. */
export function HappenedCard() {
  const snapshot = useSnapshot(selectSnapshot);
  const loki = useHasTool('loki');
  const operation = useSnapshot(hasOperation);
  const slurm = useSnapshot(hasSlurm);
  const { split } = useWindow();
  const { preferences, setPreference } = usePreferences();
  const { events, actions, now } = snapshot;
  const listing: Listing[] = [
    ...(operation ? (['operation'] as const) : []),
    ...(slurm ? (['slurm'] as const) : []),
  ];
  // Without the events there are actions alone, and without the jobs there is nothing to pick.
  const picks = loki && listing.length > 0;
  const only = picks ? preferences.whatHappened : 'all';
  const back = loki ? backTo(snapshot) : null;
  const since = back === null ? null : back.since;
  const rows = useMemo(
    () => happened(loki ? events : NO_EVENTS, actions, { only, since }),
    [loki, events, actions, only, since]
  );
  const waiting = waitingFor(snapshot, loki, listing);

  // Here and not in its row, which newer ones can push out while it is read.
  const [shown, setShown] = useState<ActionJob | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement>(null);
  const open = useCallback((job: ActionJob, from: HTMLElement) => {
    opener.current = from;
    setShown(job);
  }, []);
  const close = () => {
    if (opener.current?.isConnected !== true) opener.current = focusableHeading(heading.current);
    setShown(null);
  };

  const packs = `${joinNames(listing.map((p) => PACK_NAMES[p]))} ${listing.length === 1 ? 'pack' : 'packs'}`;
  const empty = !loki
    ? 'No action yet'
    : only === 'actions'
      ? 'No action in 24 hours'
      : 'Nothing happened in 24 hours';
  const list =
    rows.length > 0 ? (
      <>
        <Feed rows={rows} now={now} label={TITLE} onOpen={open} />
        {waiting !== null && (
          <p className="mt-3 text-sm text-(--color-text-secondary)">{waiting}</p>
        )}
      </>
    ) : waiting !== null ? (
      <NoDataYet waiting={waiting} />
    ) : (
      <EmptyState compact icon={History} title={empty} />
    );
  return (
    <>
      <Panel
        title={TITLE}
        sub={back?.text ?? `Actions of the ${packs}. The events need Loki.`}
        heading={heading}
        action={
          picks && (
            <SegmentedControl
              aria-label="What to list"
              size="sm"
              options={OPTIONS}
              value={only}
              onChange={(picked) => setPreference('whatHappened', picked)}
            />
          )
        }
        wrap
        fill
        flush
      >
        <Card.Body className="flex min-h-0 flex-1 flex-col">
          {/* Beside the charts it scrolls in their height; alone on its line it grows with the page. */}
          {split ? <ScrollRegion label={`${TITLE}, scrollable`}>{list}</ScrollRegion> : list}
          <RefreshError
            error={loki ? readRefreshError(snapshot.reads.audit, 'Loki') : null}
            className="mt-3"
          />
        </Card.Body>
      </Panel>
      {shown !== null && <JobResultDialog job={shown} returnFocus={opener} onClose={close} />}
    </>
  );
}
