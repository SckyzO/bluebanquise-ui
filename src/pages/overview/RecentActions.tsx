import { Card } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { usePreferences } from '../../app/preferencesContext';
import { RECENT_ROWS } from '../../app/preferences';
import { ActionsTable } from '../../components/ActionsTable';
import { PACK_NAMES } from '../../data/actionNames';
import type { Snapshot } from '../../data/model';
import { noDataText } from '../../data/noData';
import { hasOperation, hasSlurm, hasSupervision } from '../../data/packs';
import { joinNames } from '../../data/production';
import { useSnapshot, useSource } from '../../data/source';

const selectActions = (s: Snapshot) => s.actions;
const selectNow = (s: Snapshot) => s.now;
const selectReads = (s: Snapshot) => s.reads;

export function RecentActions() {
  const actions = useSnapshot(selectActions);
  const now = useSnapshot(selectNow);
  const reads = useSnapshot(selectReads);
  const supervision = useSnapshot(hasSupervision);
  const operation = useSnapshot(hasOperation);
  const slurm = useSnapshot(hasSlurm);
  const { can } = useSource();
  const { preferences, setPreference } = usePreferences();
  const rows = useMemo(() => [...actions].sort((a, b) => b.started - a.started), [actions]);
  // The packs that keep a list of their jobs. Supervision keeps none: only the jobs that BBUI
  // starts can show.
  const listing = [
    ...(operation ? (['operation'] as const) : []),
    ...(slurm ? (['slurm'] as const) : []),
  ];
  if (listing.length === 0) return null;
  const named = [...(supervision && can.actions ? (['supervision'] as const) : []), ...listing];
  const packs = `${joinNames(named.map((p) => PACK_NAMES[p]))} ${named.length === 1 ? 'pack' : 'packs'}`;
  const waited = listing.find((pack) => reads[`${pack}Jobs`].asOf === null);
  // A list is not asked before its pack has answered: until then, the summary says why.
  const summary = waited && reads[`${waited}Summary`];
  const read = summary && (summary.asOf === null ? summary : reads[`${waited}Jobs`]);
  return (
    <Card padding="none">
      <Card.Header>
        <div>
          <h2 className="text-base font-semibold">Recent actions</h2>
          <p className="text-sm text-(--color-text-secondary)">
            Jobs of the {packs}, with who asked for them
          </p>
        </div>
      </Card.Header>
      <ActionsTable
        rows={rows}
        now={now}
        label="Recent actions"
        {...(waited && read
          ? {
              emptyTitle: `No data yet from ${PACK_NAMES[waited]}`,
              emptyDescription: noDataText({ read, source: PACK_NAMES[waited] }),
            }
          : {
              // With all three, the table's own words.
              emptyDescription:
                named.length === 3
                  ? undefined
                  : `Jobs of the ${packs} show up here once someone runs one.`,
            })}
        pageSize={preferences.recentActions}
        pageSizeOptions={RECENT_ROWS}
        onPageSizeChange={(size) => {
          const picked = RECENT_ROWS.find((n) => n === size);
          if (picked !== undefined) setPreference('recentActions', picked);
        }}
      />
    </Card>
  );
}
