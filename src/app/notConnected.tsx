import { EmptyState } from '@sckyzo/cosmos-react';
import { Unplug } from 'lucide-react';
import { useContext, type ReactNode } from 'react';
import { MissingContext, type SitePart } from './site';

/** A part that data comes from. Settings is not one. */
type SourcePart = Exclude<SitePart, 'settings'>;

const NAMES: Record<SourcePart, string> = {
  alertmanager: 'Alertmanager',
  prometheus: 'Prometheus',
  supervision: 'the Supervision pack',
  operation: 'the Operation pack',
  slurm: 'the Slurm pack',
  loki: 'Loki',
  slurmrestd: 'slurmrestd',
};

/**
 * What needs a source, or "Not connected yet" while BBUI has no code to read it. A whole page gives
 * its `heading`, which the state does not draw: a page keeps an h1, for a screen reader and for the
 * focus after a page change.
 */
export function Needs({
  part,
  heading,
  children,
}: {
  part: SourcePart;
  heading?: string;
  children: ReactNode;
}) {
  const missing = useContext(MissingContext);
  if (!missing.includes(part)) return children;
  return (
    <>
      {heading !== undefined && <h1 className="sr-only">{heading}</h1>}
      <EmptyState
        icon={Unplug}
        title="Not connected yet"
        description={`This page needs ${NAMES[part]}. It comes with a next version.`}
      />
    </>
  );
}
