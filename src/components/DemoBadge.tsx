import { Tooltip } from '@sckyzo/cosmos-react';

/**
 * The "Demo" badge of what BBUI's simulated store keeps (`what`: "notes", "claims", "logbook
 * entries"): its tooltip says it lives in the tab until a reload. A tab stop, so a keyboard reaches
 * the tooltip too. It has the look of the mockup's "phase 2" badge, a small violet pill: Cosmos's
 * `Badge` has no violet intent (docs/cosmos-ports.md).
 */
export function DemoBadge({ what }: { what: string }) {
  return (
    <Tooltip
      content={`Kept in this tab until reload. BBUI keeps ${what} in its own database in phase 2, shared by the team.`}
    >
      <span tabIndex={0} className="-m-1 inline-flex p-1">
        <span className="text-3xs inline-flex items-center rounded-full bg-violet-100 px-1.5 leading-4 font-semibold text-violet-700 dark:bg-violet-500/20 dark:text-violet-300">
          Demo
        </span>
      </span>
    </Tooltip>
  );
}
