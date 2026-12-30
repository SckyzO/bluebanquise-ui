import { Badge } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { useRole } from '../../app/role';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import { SeverityBadge } from '../../components/SeverityBadge';
import { useConfig } from '../../config';
import { countText } from '../../data/clusterSize';
import type { Host, Snapshot } from '../../data/model';
import { waitingForHosts, type Unanswered } from '../../data/noData';
import { useSnapshot } from '../../data/source';
import { alertOf } from '../operations/issues';
import { Nodes } from '../operations/itemCells';
import { titleOf } from '../operations/rows';
import { StaleNotices } from '../operations/StaleNotices';
import { NOW_SOURCE_NAMES, useOperations, type StalePack } from '../operations/useOperations';
import { AlertRows, GroupRows, type RowsProps } from './AlertRows';
import { AlertSections, type ListProps, type Section } from './AlertSections';
import { causesOf, namesText } from './causes';
import { groupLines, OPEN_MAX } from './groupLines';

const selectReads = (s: Snapshot) => s.reads;

// The longest set that the line of a cause says whole, in mono characters.
const SET_MAX = 24;

/** Whether an issue of this pack is a cause: it says what is wrong with a host. */
const isCausePack = (pack: StalePack['pack']) => pack === 'supervision' || pack === 'slurm';

/**
 * What the causes cannot be told without: the hosts, and each pack that says what is wrong with
 * them. One that has answered before has a notice above the list instead.
 */
function waitingOf(reads: Snapshot['reads'], stale: StalePack[]): Unanswered | null {
  const hosts = waitingForHosts(reads);
  if (hosts !== null) return hosts;
  const pack = (['supervision', 'slurm'] as const).find((id) =>
    stale.some((s) => s.pack === id && s.since === null)
  );
  return pack === undefined
    ? null
    : { read: reads[`${pack}Summary`], source: NOW_SOURCE_NAMES[pack] };
}

/**
 * The alerts by cause, the issues of Operations: a rack that is down is one line, with the
 * three alerts of each of its nodes. The only part of the page that asks what Operations does.
 */
export function ByCause({
  alerts,
  inventory,
  hosts,
  now,
  onOpen,
  pendingUnknown,
  ...list
}: ListProps & RowsProps & { inventory: readonly Host[]; pendingUnknown: boolean }) {
  const reads = useSnapshot(selectReads);
  const { canRead } = useRole();
  const whole = useConfig().operations.stormRackPercent;
  const { stages, stale } = useOperations('today', 'cause', { watch: false });
  const { rows } = stages;
  const causes = useMemo(
    () => causesOf(alerts, rows, (row) => titleOf(row, canRead)),
    [alerts, rows, canRead]
  );
  const linesOf = useMemo(
    () =>
      new Map(
        causes
          .filter((c) => c.alerts.length > OPEN_MAX)
          .map((c) => [c.title, groupLines(c.alerts, inventory, whole).racks])
      ),
    [causes, inventory, whole]
  );
  const waiting = waitingOf(reads, stale);
  if (waiting !== null) {
    return (
      <Panel title="Alerts" flush>
        <NoDataYet waiting={waiting} />
      </Panel>
    );
  }
  const shared = { hosts, now, silence: list.silence, onOpen };
  const sections = causes.map(({ title, row, severity, alerts: own }): Section => {
    const racks = linesOf.get(title);
    return {
      key: title,
      alerts: own,
      header: (
        <>
          {row !== null && <SeverityBadge severity={severity} />}
          <span className="flex items-center gap-x-3">
            <span className="font-semibold wrap-anywhere">{title}</span>
            <Badge size="sm">{countText(own.length)}</Badge>
          </span>
        </>
      ),
      aside: (
        <>
          {row !== null && (
            <span className="text-sm">
              <Nodes row={row} setMax={SET_MAX} oneLine />
            </span>
          )}
          <span className="min-w-0 flex-1 basis-40 truncate text-sm text-(--color-text-secondary)">
            {namesText(own)}
          </span>
        </>
      ),
      rows: () =>
        racks === undefined ? (
          <GroupRows alerts={own} named {...shared} />
        ) : (
          <AlertRows
            label={title}
            racks={racks}
            alerts={own}
            name={row === null ? null : alertOf(row.item!.cause)}
            named
            {...shared}
          />
        ),
    };
  });
  const known = causes.filter((c) => c.row !== null).length;
  const counts = `${countText(alerts.length)} alert${alerts.length === 1 ? '' : 's'}`;
  const sub = `${counts} from ${countText(known)} cause${known === 1 ? '' : 's'}, as Operations groups them${pendingUnknown ? '. The pending ones are not known.' : ''}`;
  const notices = stale.filter((s) => isCausePack(s.pack));
  return (
    <AlertSections
      {...list}
      sections={sections}
      sub={sub}
      notice={
        notices.length > 0 && (
          <div className="px-4 py-2">
            <StaleNotices stale={notices} />
          </div>
        )
      }
    />
  );
}
