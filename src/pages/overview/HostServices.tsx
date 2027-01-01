import { CircleCheck, CircleDashed, CircleX, type LucideIcon } from 'lucide-react';
import { useEffect, useId } from 'react';
import {
  SERVICES_CHECK,
  servicesOfHosts,
  type HostCheck,
  type HostService,
} from '../../data/hostServices';
import type { HostRead } from '../../data/model';
import { holds } from '../../data/normalize/parts';
import { useSource } from '../../data/source';
import { STATE_INK } from './servicesState';

const LOOKS: Record<HostService['state'], [Icon: LucideIcon, ink: string]> = {
  up: [CircleCheck, STATE_INK.ok],
  down: [CircleX, STATE_INK.down],
  unknown: [CircleDashed, STATE_INK.waiting],
};

/** Why a host gives no services. */
const WHY_NONE = {
  reading: (hosts: string) => `Reading the services of ${hosts}`,
  unknown: (hosts: string) => `The services of ${hosts} are not known`,
  none: (hosts: string) => `No check of the services on ${hosts}`,
};
type WhyNone = keyof typeof WHY_NONE;

function checkOf(read: HostRead): HostCheck | WhyNone {
  if (read === null) return 'none';
  if (read.status === 'loading') return 'reading';
  const { supervision, reads } = read;
  const { asOf, failure } = reads.supervision;
  if (supervision === null) {
    // The pack answers, and does not know the host.
    if (asOf !== null || failure?.kind === 'absent') return 'none';
    return holds(failure) ? 'unknown' : 'reading';
  }
  const check = supervision.probes.find(({ id }) => id === SERVICES_CHECK);
  if (check === undefined) return supervision.lastProbe === null ? 'unknown' : 'none';
  // An inventory may give the check no service to look at.
  if (check.args.trim() === '') return 'none';
  // What it said before it went silent is not how they are now.
  return holds(failure) ? { ...check, ok: null, output: '' } : check;
}

/**
 * The system services of a few hosts, as Supervision last checked them: for operators, whom the
 * packs let read a host. The hosts are read while this is shown, and never before.
 */
export function HostServices({
  hosts,
  isFresh,
}: {
  hosts: string[];
  /** Whether Supervision answers, with fresh data. */
  isFresh: boolean;
}) {
  const source = useSource();
  const title = useId();
  // One string: a render with the same hosts asks for nothing again.
  const names = hosts.join(' ');
  useEffect(() => source.watchHosts(names.split(' '), 'services'), [source, names]);

  const checks = new Map<string, HostCheck>();
  const without: Record<WhyNone, string[]> = { reading: [], unknown: [], none: [] };
  for (const host of hosts) {
    const check = checkOf(source.hostDetail(host));
    if (typeof check === 'string') without[check].push(host);
    else checks.set(host, isFresh ? check : { ...check, ok: null, output: '' });
  }
  return (
    <div className="mt-3 flex flex-col gap-1.5 border-t border-(--color-border) pt-3 text-xs">
      {checks.size > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span id={title} className="text-(--color-text-muted)">
            On {[...checks.keys()].join(', ')}, by Supervision
          </span>
          <ul aria-labelledby={title} className="contents">
            {servicesOfHosts(checks).map(({ name, state, down }) => {
              const [Icon, ink] = LOOKS[state];
              return (
                <li
                  key={name}
                  className={`inline-flex items-center gap-1.5 ${state === 'up' ? '' : ink}`}
                >
                  <Icon aria-hidden className={`size-3.5 shrink-0 ${ink}`} />
                  <span>
                    {name}
                    {state === 'up' && <span className="sr-only"> runs</span>}
                    {state === 'down' && ` down on ${down.join(', ')}`}
                    {state === 'unknown' && ' not known'}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {(Object.keys(WHY_NONE) as WhyNone[]).map(
        (why) =>
          without[why].length > 0 && (
            <p key={why} className="text-(--color-text-muted)">
              {WHY_NONE[why](without[why].join(', '))}
            </p>
          )
      )}
    </div>
  );
}
