import { Card } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { usePreferences } from '../../app/preferencesContext';
import { RECENT_ROWS } from '../../app/preferences';
import { ActionsTable } from '../../components/ActionsTable';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';

const selectActions = (s: Snapshot) => s.actions;
const selectNow = (s: Snapshot) => s.now;

export function RecentActions() {
  const actions = useSnapshot(selectActions);
  const now = useSnapshot(selectNow);
  const { preferences, setPreference } = usePreferences();
  const rows = useMemo(() => [...actions].sort((a, b) => b.started - a.started), [actions]);
  return (
    <Card padding="none">
      <Card.Header>
        <div>
          <h2 className="text-base font-semibold">Recent actions</h2>
          <p className="text-sm text-(--color-text-secondary)">
            Jobs of the Supervision, Operation and Slurm packs, with who asked for them
          </p>
        </div>
      </Card.Header>
      <ActionsTable
        rows={rows}
        now={now}
        label="Recent actions"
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
