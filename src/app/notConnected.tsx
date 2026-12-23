import { EmptyState } from '@sckyzo/cosmos-react';
import { Unplug } from 'lucide-react';
import { useContext, type ReactNode } from 'react';
import { Panel } from '../components/Panel';
import { MissingContext, type SitePart } from './site';

/** A part that data comes from. Settings is not one. */
type SourcePart = Exclude<SitePart, 'settings'>;

const NAMES: Record<SourcePart, string> = {
  supervision: 'the Supervision pack',
  operation: 'the Operation pack',
  slurm: 'the Slurm pack',
  loki: 'Loki',
  slurmrestd: 'slurmrestd',
};

/**
 * What needs a source, or "Not connected yet" while BBUI has no code to read it. A whole page gives
 * its `heading`, which the state does not draw: a page keeps an h1, for a screen reader and for the
 * focus after a page change. A card gives its `title`, and the state shows in a card of that title,
 * as tall as its cell with `fill`.
 * A page that can do better without the source gives what to show `instead`.
 */
export function Needs({
  part,
  heading,
  title,
  fill,
  instead,
  children,
}: {
  part: SourcePart;
  heading?: string;
  title?: string;
  fill?: boolean;
  instead?: ReactNode;
  children?: ReactNode;
}) {
  const missing = useContext(MissingContext);
  if (!missing.includes(part)) return children;
  if (instead !== undefined) return instead;
  const state = (
    <EmptyState
      compact={title !== undefined}
      icon={Unplug}
      title="Not connected yet"
      description={`This ${title === undefined ? 'page' : 'card'} needs ${NAMES[part]}. It comes with a next version.`}
    />
  );
  if (title !== undefined) {
    return (
      <Panel title={title} fill={fill}>
        {state}
      </Panel>
    );
  }
  return (
    <>
      {heading !== undefined && <h1 className="sr-only">{heading}</h1>}
      {state}
    </>
  );
}
