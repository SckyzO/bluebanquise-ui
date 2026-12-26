import { Badge, HealthCheckList, RelativeTime, type HealthCheck } from '@sckyzo/cosmos-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import type { HostDetail, ReadState } from '../../data/model';
import { causeOf } from '../../data/probeOutput';
import { heldError } from '../../data/refreshError';
import { NeverProbed } from './NoHostData';
import { ProbeSources } from './ProbeSources';
import { groupBlocks } from './probeSources';

// Failed, then unknown, then passed: the order of Cosmos's `sort="severity"`.
const rank = (ok: boolean | null) => (ok === false ? 0 : ok === null ? 1 : 2);

/** The probes of a host, with the output of the failed ones, and the groups that set them. */
export function Probes({
  host,
  supervision,
  read,
  now,
}: {
  host: string;
  supervision: NonNullable<HostDetail['supervision']>;
  /** The read that gives `supervision`. */
  read: ReadState;
  now: number;
}) {
  const { config, lastProbe, probes, maintenance } = supervision;
  const checks = useMemo<HealthCheck[]>(
    () =>
      [...probes]
        .sort((a, b) => rank(a.ok) - rank(b.ok))
        .map(({ id, label, args, ok, output }) => ({
          id,
          name: label,
          status: ok === null ? 'UNKNOWN' : ok ? 'OK' : 'CRIT',
          target: args === '' ? id : `${id} ${args}`,
          message: ok === null ? 'not run yet' : ok ? 'passed' : causeOf(output),
          checkedAt: lastProbe ?? undefined,
          output: ok === false && output !== '' ? output : undefined,
        })),
    [probes, lastProbe]
  );
  const [litGroup, setLitGroup] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  // `HealthCheckList` has no way to mark a row: its rows are marked from here, by position, which
  // holds because the list keeps the order it is given.
  useLayoutEffect(() => {
    const blocks = config === null ? [] : groupBlocks(config);
    const lit = blocks.find(({ name }) => name === litGroup)?.checks ?? [];
    const rows = list.current?.querySelector('ul')?.children ?? [];
    checks.forEach(({ id }, i) => rows[i]?.toggleAttribute('data-lit', lit.includes(id)));
  }, [checks, config, litGroup]);
  const failed = probes.filter((p) => p.ok === false).length;
  const allPassed = probes.length > 0 && probes.every((p) => p.ok === true);
  const groups = config?.groups.length ?? null;
  return (
    <div className="@container/probes">
      <RefreshError error={heldError(read, 'Supervision')} className="mb-2" />
      {/* The card goes beside the list from 80 rem of the section's width (1 280 px), under it below.
          A site that does not give the configuration has no card: the list takes the width. */}
      <div
        className={`grid grid-cols-1 items-start gap-4 ${
          config === null ? '' : '@min-[80rem]/probes:grid-cols-[minmax(0,1fr)_34rem]'
        }`}
      >
        <Panel
          title="Probes"
          sub={
            lastProbe === null ? (
              'Never probed'
            ) : (
              <>
                Last pass <RelativeTime value={lastProbe} now={now} />, {probes.length}{' '}
                {probes.length === 1 ? 'check' : 'checks'}
                {groups !== null && ` from ${groups} ${groups === 1 ? 'group' : 'groups'}`}
                {maintenance !== null && '. Not probed by the loop during maintenance.'}
              </>
            )
          }
          action={
            failed > 0 ? (
              <Badge intent="danger">{failed} failed</Badge>
            ) : lastProbe !== null && allPassed ? (
              <Badge intent="success">All passed</Badge>
            ) : undefined
          }
          flush
        >
          {/* From a 1 280 px screen, 14 rem keeps the longest label, "Matches the inventory", on one
              line in the five web fonts at every text size of Customize, even behind the chevron of
              a failed check (222 px in Montserrat at xl). Cosmos's default, 10 rem, wraps it in
              Montserrat at the default size, and in most of the fonts from lg. */}
          {/* A lighter tint in a light theme: at 10 % the secondary text falls under 4.5:1. */}
          <div
            ref={list}
            className="[&_li[data-lit]]:bg-brand-500/5 dark:[&_li[data-lit]]:bg-brand-500/10 [&_li[data-lit]]:shadow-[inset_3px_0_0_var(--color-brand-500)]"
          >
            {lastProbe === null && checks.length === 0 ? (
              <NeverProbed />
            ) : (
              <HealthCheckList
                ariaLabel="Probes"
                checks={checks}
                now={now}
                nameWidth="14rem"
                sort="none"
                card={false}
              />
            )}
          </div>
        </Panel>
        {config !== null && (
          <ProbeSources
            host={host}
            config={config}
            checks={probes.length}
            lit={litGroup}
            onLight={setLitGroup}
          />
        )}
      </div>
    </div>
  );
}
