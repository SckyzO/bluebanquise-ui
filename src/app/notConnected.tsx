import { EmptyState } from '@sckyzo/cosmos-react';
import { Unplug } from 'lucide-react';
import { useContext, type ReactNode } from 'react';
import { Panel } from '../components/Panel';
import { MissingContext, ToolsContext, type SitePart } from './site';

const NAMES: Record<SitePart, string> = {
  hostDetails: 'the details of each host',
  loki: 'Loki',
  slurmrestd: 'slurmrestd',
};

/**
 * What needs a source, or "Not connected yet" while BBUI has no code to read it, and "Not
 * configured" on a site that has not set the tool up: no version will bring it. A whole page gives
 * its `heading`, which the state does not draw: a page keeps an h1, for a screen reader and for the
 * focus after a page change. A card gives its `title`, and the state shows in a card of that title.
 */
export function Needs({
  part,
  heading,
  title,
  children,
}: {
  part: SitePart;
  heading?: string;
  title?: string;
  children?: ReactNode;
}) {
  const missing = useContext(MissingContext);
  const tools = useContext(ToolsContext);
  const configured = part === 'hostDetails' || tools.has(part);
  if (configured && !missing.includes(part)) return children;
  const needs = `This ${title === undefined ? 'page' : 'card'} needs ${NAMES[part]}`;
  const state = (
    <EmptyState
      compact={title !== undefined}
      icon={Unplug}
      title={configured ? 'Not connected yet' : 'Not configured'}
      description={
        configured
          ? `${needs}. It comes with a next version.`
          : `${needs}, which is not configured on this site.`
      }
    />
  );
  if (title !== undefined) {
    return <Panel title={title}>{state}</Panel>;
  }
  return (
    <>
      {heading !== undefined && <h1 className="sr-only">{heading}</h1>}
      {state}
    </>
  );
}
