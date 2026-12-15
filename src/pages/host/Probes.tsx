import { Badge, HealthCheckList, RelativeTime, type HealthCheck } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import type { HostDetail } from '../../data/model';
import { Panel } from '../../components/Panel';

/** The probes of the host's group, with the output of the failed ones. */
export function Probes({
  supervision,
  group,
  now,
}: {
  supervision: HostDetail['supervision'];
  group: string;
  now: number;
}) {
  const { lastProbe, probes, maintenance } = supervision;
  const checks = useMemo<HealthCheck[]>(
    () =>
      probes.map(({ id, label, args, ok, output }) => ({
        id,
        name: label,
        status: ok === null ? 'UNKNOWN' : ok ? 'OK' : 'CRIT',
        target: args === '' ? id : `${id} ${args}`,
        message: ok === null ? 'not run yet' : ok ? 'passed' : output.split('\n')[0],
        checkedAt: lastProbe ?? undefined,
        output: ok === false && output !== '' ? output : undefined,
      })),
    [probes, lastProbe]
  );
  const failed = probes.filter((p) => p.ok === false).length;
  return (
    <Panel
      title="Probes"
      sub={
        lastProbe === null ? (
          'Never probed'
        ) : (
          <>
            Last pass <RelativeTime value={lastProbe} now={now} />, {probes.length} checks for{' '}
            {group}
            {maintenance !== null && '. Not probed by the loop during maintenance.'}
          </>
        )
      }
      action={
        failed > 0 ? (
          <Badge intent="danger">{failed} failed</Badge>
        ) : lastProbe !== null ? (
          <Badge intent="success">All passed</Badge>
        ) : undefined
      }
      flush
      fill
    >
      {/* The longest label, "Matches the inventory", is 21 characters: 14 rem keeps it on one line. */}
      <HealthCheckList
        ariaLabel="Probes"
        checks={checks}
        now={now}
        nameWidth="14rem"
        sort="severity"
        card={false}
      />
    </Panel>
  );
}
