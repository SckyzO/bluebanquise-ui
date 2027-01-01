import { EmptyState } from '@sckyzo/cosmos-react';
import { Unplug } from 'lucide-react';
import type { ReactNode } from 'react';
import { Panel } from '../components/Panel';
import type { OptionalTool } from './mode';
import { useHasTool } from './site';

const NAMES: Record<OptionalTool, string> = {
  loki: 'Loki',
  slurmrestd: 'slurmrestd',
};

/** In the place of what a card shows, on a site that has not set up what `why` names. */
export const NotConfigured = ({ why }: { why: string }) => (
  <EmptyState compact icon={Unplug} title="Not configured" description={why} />
);

/**
 * What a card shows of an optional tool, or "Not configured" on a site that has not set it up. A
 * whole card gives its `title`, and the state shows in a card of that title; what is already in a
 * card gives none.
 */
export function Needs({
  part,
  title,
  children,
}: {
  part: OptionalTool;
  title?: string;
  children: ReactNode;
}) {
  if (useHasTool(part)) return children;
  const empty = (
    <NotConfigured why={`This card needs ${NAMES[part]}, which is not configured on this site.`} />
  );
  return title === undefined ? empty : <Panel title={title}>{empty}</Panel>;
}
