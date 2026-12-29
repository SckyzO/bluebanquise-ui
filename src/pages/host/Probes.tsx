import {
  Badge,
  HealthCheckList,
  LabelsProvider,
  RelativeTime,
  type HealthCheck,
} from '@sckyzo/cosmos-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Panel } from '../../components/Panel';
import { formatWhen, useTimeZone } from '../../app/time';
import { AddProbeButton } from '../../components/probes/AddProbeButton';
import { RefreshError } from '../../components/RefreshError';
import type { Host, HostDetail, ProbeResult, ReadState } from '../../data/model';
import { causeOf } from '../../data/probeOutput';
import { allPassed } from '../../data/checks';
import { heldError } from '../../data/refreshError';
import { lastCheckedText } from './lastChecked';
import { NeverProbed, NoHostData } from './NoHostData';
import { ProbeSources } from './ProbeSources';
import { groupBlocks } from './probeSources';

/** A probe's status in the list. Its one warning is a probe that was not checked. */
const statusOf = ({ ok, notChecked }: ProbeResult) =>
  ok === null ? (notChecked ? 'WARN' : 'UNKNOWN') : ok ? 'OK' : 'CRIT';

// Failed, then not checked, then unknown, then passed: the order of Cosmos's `sort="severity"`.
const ORDER = ['CRIT', 'WARN', 'UNKNOWN', 'OK'];
const rank = (probe: ProbeResult) => ORDER.indexOf(statusOf(probe));

// The other statuses keep the words of Cosmos.
const LABELS = { healthStatus: { WARN: 'Not checked' } };

/** One line for the list, whose `message` is a text: what the last pass found of the probe. */
function messageOf(probe: ProbeResult, when: (t: number) => string): string {
  const { ok, notChecked, output } = probe;
  if (ok) return 'passed';
  if (ok === null && !notChecked) return 'not run yet';
  const last = lastCheckedText(probe, when);
  const cause = causeOf(output);
  return last === null ? cause : [cause.replace(/\.$/, ''), last].filter(Boolean).join('. ');
}

/** Before Supervision has given anything of the host, or once it has nothing of it any more. */
const NOTHING = { config: null, lastProbe: null, probes: [], maintenance: null };

/**
 * The probes of a host, with the output of those that failed or could not check, and the groups that
 * set them. The card stays while there is nothing to list, and says why: its header holds the panel
 * that adds a probe, and what is typed there.
 */
export function Probes({
  host,
  supervision,
  read,
  now,
}: {
  host: Host;
  supervision: HostDetail['supervision'];
  /** The read that gives `supervision`. */
  read: ReadState;
  now: number;
}) {
  const { config, lastProbe, probes, maintenance } = supervision ?? NOTHING;
  const timeZone = useTimeZone();
  const checks = useMemo<HealthCheck[]>(
    () =>
      [...probes]
        .sort((a, b) => rank(a) - rank(b))
        .map((probe) => {
          const { id, label, args, ok, output } = probe;
          return {
            id,
            name: label,
            status: statusOf(probe),
            target: args === '' ? id : `${id} ${args}`,
            message: messageOf(probe, (t) => formatWhen(t, now, timeZone)),
            checkedAt: lastProbe ?? undefined,
            output: ok !== true && output !== '' ? output : undefined,
          };
        }),
    [probes, lastProbe, now, timeZone]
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
  const notChecked = probes.filter((p) => p.notChecked).length;
  const groups = config?.groups.length ?? null;
  return (
    <div className="@container/probes">
      {supervision !== null && (
        <RefreshError error={heldError(read, 'Supervision')} className="mb-2" />
      )}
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
            supervision === null ? undefined : lastProbe === null ? (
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
            // On a phone one over the other: side by side they leave the text a few words a line.
            <div className="flex items-center gap-3 max-sm:flex-col max-sm:items-end max-sm:gap-2">
              {failed + notChecked > 0 ? (
                <div className="flex items-center gap-2">
                  {failed > 0 && <Badge intent="danger">{failed} failed</Badge>}
                  {notChecked > 0 && <Badge intent="warning">{notChecked} not checked</Badge>}
                </div>
              ) : (
                lastProbe !== null &&
                allPassed(probes) && <Badge intent="success">All passed</Badge>
              )}
              <AddProbeButton variant="secondary" draft={{ hosts: [host.name] }} />
            </div>
          }
          flush={supervision !== null}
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
            {supervision === null ? (
              <NoHostData host={host} read={read} />
            ) : lastProbe === null && checks.length === 0 ? (
              <NeverProbed />
            ) : (
              <LabelsProvider labels={LABELS}>
                <HealthCheckList
                  ariaLabel="Probes"
                  checks={checks}
                  now={now}
                  nameWidth="14rem"
                  sort="none"
                  card={false}
                />
              </LabelsProvider>
            )}
          </div>
        </Panel>
        {config !== null && (
          <ProbeSources
            host={host.name}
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
