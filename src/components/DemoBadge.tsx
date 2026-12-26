import { Badge, Tooltip } from '@sckyzo/cosmos-react';

/**
 * The "Demo" badge of what BBUI's simulated store keeps (`what`: "notes", "claims", "logbook
 * entries"): its tooltip says it lives in the tab until a reload. A tab stop, so a keyboard reaches
 * the tooltip too. Violet, as the mockup's "phase 2" badge.
 */
export function DemoBadge({ what }: { what: string }) {
  return (
    <Tooltip
      content={`Kept in this tab until reload. BBUI keeps ${what} in its own database in phase 2, shared by the team.`}
    >
      <span tabIndex={0} className="-m-1 inline-flex p-1">
        <Badge intent="violet" size="sm">
          Demo
        </Badge>
      </span>
    </Tooltip>
  );
}
