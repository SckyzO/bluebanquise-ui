import { Tabs } from '@sckyzo/cosmos-react';
import type { ReactNode, Ref } from 'react';
import { useMatch, useSearchParams } from 'react-router';
import type { GpuPresence } from './gpus';
import {
  HOST_SECTIONS,
  SECTION_ICONS,
  sectionHref,
  sectionLabel,
  type HostSection,
} from './sections';

/** A link's count: the digits for the eye, words for a screen reader ("Probes: 1 of 9 failed"). */
function Count({ shown, said, danger }: { shown: string; said: string; danger?: boolean }) {
  return (
    <>
      <span
        aria-hidden="true"
        className={`rounded-full px-1.5 text-xs font-medium tabular-nums ${
          danger === true
            ? 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300'
            : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
        }`}
      >
        {shown}
      </span>
      <span className="sr-only">{said}</span>
    </>
  );
}

/**
 * The host page's row of section links: a `nav` of links, not tabs, since a section is a route.
 * The current one has `aria-current="page"`. The row scrolls sideways inside itself on a narrow
 * screen, and never moves the page. A section in `absent` has no link: GPUs on a host with none, the
 * sections of a pack on a site without it.
 */
export function SectionLinks({
  current,
  failed,
  total,
  running,
  journal,
  gpus,
  absent,
  store,
  ref,
}: {
  current: HostSection;
  /** The probes that fail, of `total`: null while nothing says how many there are. */
  failed: number;
  total: number | null;
  /** The jobs running on the host, null while nothing says. */
  running: number | null;
  /** The Journal's lines of the last 24 h. */
  journal: number;
  /** The host's GPUs, null for a host with none. */
  gpus: GpuPresence | null;
  absent: ReadonlySet<HostSection>;
  /** Whether the site has BBUI's store, for the name of the Journal. */
  store: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  const host = useMatch('/hosts/:name/*')?.params.name;
  const [params] = useSearchParams();
  if (host === undefined) throw new Error('SectionLinks is for the host page');
  const counts: Partial<Record<HostSection, ReactNode>> = {
    probes:
      failed === 0 ? undefined : total === null ? (
        <Count shown={String(failed)} said={`: ${failed} failed`} danger />
      ) : (
        <Count shown={`${failed}/${total}`} said={`: ${failed} of ${total} failed`} danger />
      ),
    jobs:
      running === null ? undefined : (
        <Count shown={String(running)} said={`: ${running} running`} />
      ),
    journal:
      journal > 0 ? <Count shown={String(journal)} said={`: ${journal} in 24 h`} /> : undefined,
    gpus:
      gpus !== null && gpus.inTrouble > 0 ? (
        <Count
          shown={String(gpus.inTrouble)}
          said={`: ${gpus.inTrouble} of ${gpus.total} in trouble`}
          danger
        />
      ) : undefined,
  };
  return (
    // `data-keep-focus`: the route focus leaves a change of section within the host alone, and the
    // focus on this row. `w-0 min-w-full`: the row asks for no width of its own, so its links never
    // widen the page.
    <div ref={ref} data-keep-focus="" className="w-0 min-w-full">
      <Tabs value={current} variant="underline">
        <Tabs.List aria-label="Host sections">
          {HOST_SECTIONS.filter((section) => !absent.has(section)).map((section) => (
            <Tabs.Trigger
              key={section}
              value={section}
              href={sectionHref(host, section, params)}
              icon={SECTION_ICONS[section]}
            >
              {sectionLabel(section, store)}
              {counts[section]}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </Tabs>
    </div>
  );
}
