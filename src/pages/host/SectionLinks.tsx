import type { ReactNode, Ref } from 'react';
import type { GpuPresence } from './gpus';
import { SectionLink } from './SectionLink';
import { HOST_SECTIONS, SECTION_ICONS, SECTION_LABELS, type HostSection } from './sections';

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
 * screen, and never moves the page. GPUs shows on a host with GPUs only.
 */
export function SectionLinks({
  current,
  failed,
  total,
  running,
  journal,
  gpus,
  ref,
}: {
  current: HostSection;
  /** The probes that fail, of `total`. */
  failed: number;
  total: number;
  /** The jobs running on the host. */
  running: number;
  /** The Journal's lines of the last 24 h. */
  journal: number;
  /** The host's GPUs, null for a host with none. */
  gpus: GpuPresence | null;
  ref?: Ref<HTMLElement>;
}) {
  const counts: Partial<Record<HostSection, ReactNode>> = {
    probes:
      failed > 0 ? (
        <Count shown={`${failed}/${total}`} said={`: ${failed} of ${total} failed`} danger />
      ) : undefined,
    jobs: <Count shown={String(running)} said={`: ${running} running`} />,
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
    <nav
      ref={ref}
      aria-label="Host sections"
      // The route focus leaves a change of section within the host alone, and the focus on this row.
      data-keep-focus=""
      // `w-0 min-w-full`: the row asks for no width of its own, so its links never widen the page.
      // `relative`: the screen-reader words of a count are absolute, and stay inside the scroll box.
      className="relative flex w-0 min-w-full gap-1 overflow-x-auto rounded-xl border border-(--color-border) p-1"
    >
      {HOST_SECTIONS.filter((section) => section !== 'gpus' || gpus !== null).map((section) => {
        const Icon = SECTION_ICONS[section];
        const active = section === current;
        return (
          <SectionLink
            key={section}
            section={section}
            variant={active ? 'colored' : 'subtle'}
            aria-current={active ? 'page' : undefined}
            className={[
              'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium no-underline',
              active ? 'bg-brand-50 dark:bg-brand-500/15' : '',
            ].join(' ')}
          >
            <Icon aria-hidden className="size-4" />
            {SECTION_LABELS[section]}
            {counts[section]}
          </SectionLink>
        );
      })}
    </nav>
  );
}
