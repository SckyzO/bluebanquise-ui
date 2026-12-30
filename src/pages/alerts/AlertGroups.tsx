import { Badge } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { SeverityBadge } from '../../components/SeverityBadge';
import { Cut } from '../../components/table/cells';
import { useConfig } from '../../config';
import { countText } from '../../data/clusterSize';
import type { Host } from '../../data/model';
import { rackOf } from '../../data/rackWords';
import { AlertRows, GroupRows, type RowsProps } from './AlertRows';
import { AlertSections, type ListProps, type Section } from './AlertSections';
import { groupLines, insideText, OPEN_MAX, type GroupLines } from './groupLines';
import type { AlertGroup } from './groups';

/** What a group says beside its name and its count. */
function groupText(g: AlertGroup, pendingOnly: boolean): string {
  if (g.alerts.length === 1) return g.alerts[0]!.summary;
  const count = pendingOnly ? `${g.alerts.length} pending` : `${g.firing} firing`;
  return `${count}${g.hosts === '' ? '' : ` on ${g.hosts}`}`;
}

/**
 * The alerts by alertname. A group of more than `OPEN_MAX` names its whole racks, and gives
 * each one line. A row calls `onOpen` with its fingerprint. Only a machine of `hosts`, the
 * host list, links to its page. `pendingOnly` while Alertmanager has not answered: the alerts are
 * the pending ones of Prometheus, and nobody has said how many fire. `pendingUnknown` while
 * Prometheus has not, and the pending ones belong in the list.
 */
export function AlertGroups({
  groups,
  inventory,
  total,
  pendingOnly,
  pendingUnknown,
  hosts,
  now,
  onOpen,
  ...list
}: ListProps &
  Omit<RowsProps, 'alerts'> & {
    groups: AlertGroup[];
    inventory: readonly Host[];
    total: number;
    pendingOnly: boolean;
    pendingUnknown: boolean;
  }) {
  const whole = useConfig().operations.stormRackPercent;
  const linesOf = useMemo(
    () =>
      new Map<string, GroupLines>(
        groups
          .filter((g) => g.alerts.length > OPEN_MAX)
          .map((g) => [g.name, groupLines(g.alerts, inventory, whole)])
      ),
    [groups, inventory, whole]
  );
  const rows = { hosts, now, silence: list.silence, onOpen };
  const sections = groups.map((g): Section => {
    const lines = linesOf.get(g.name);
    return {
      key: g.name,
      alerts: g.alerts,
      header: (
        <>
          <SeverityBadge severity={g.severity} />
          <span className="font-semibold">{g.name}</span>
          <Badge size="sm">{countText(g.alerts.length)}</Badge>
          {lines === undefined ? (
            <span className="min-w-0 flex-1 truncate text-sm text-(--color-text-secondary)">
              {groupText(g, pendingOnly)}
            </span>
          ) : (
            <Cut
              text={insideText(lines, rackOf(inventory))}
              className="min-w-0 flex-1 text-sm text-(--color-text-secondary)"
            />
          )}
          {lines === undefined &&
            g.racks.map((rack) => (
              <Badge key={rack} size="sm" className="font-mono">
                rack={rack}
              </Badge>
            ))}
        </>
      ),
      rows: () =>
        lines === undefined ? (
          <GroupRows alerts={g.alerts} {...rows} />
        ) : (
          <AlertRows
            label={g.name}
            racks={lines.racks}
            alerts={lines.others}
            name={g.name}
            {...rows}
          />
        ),
    };
  });
  const by = linesOf.size === 0 ? 'grouped by alertname' : 'by name';
  const hasRack = [...linesOf.values()].some((lines) => lines.racks.length > 0);
  const counts = `${countText(total)} alert${total === 1 ? '' : 's'} in ${groups.length} group${groups.length === 1 ? '' : 's'}, ${by}`;
  const more = [
    ...(hasRack ? ['A whole rack is one line.'] : []),
    ...(pendingUnknown ? ['The pending ones are not known.'] : []),
  ];
  const sub = more.length === 0 ? counts : `${counts}. ${more.join(' ')}`;
  return <AlertSections {...list} sections={sections} sub={sub} />;
}
