import { EmptyState } from '@sckyzo/cosmos-react';
import { Unplug } from 'lucide-react';
import type { ReactNode } from 'react';
import { Panel } from '../components/Panel';
import { usePartState, type SitePart } from './site';

const NAMES: Record<SitePart, string> = {
  loki: 'Loki',
  slurmrestd: 'slurmrestd',
};

/**
 * What needs a source, or "Not connected yet" while BBUI has no code to read it, and "Not
 * configured" on a site that has not set the tool up: no version will bring it. A whole page gives
 * its `heading`, which the state does not draw: a page keeps an h1, for a screen reader and for the
 * focus after a page change. A card gives its `title`, and the state shows in a card of that title;
 * what is already in a card says `inCard`.
 */
export function Needs({
  part,
  heading,
  title,
  inCard = title !== undefined,
  children,
}: {
  part: SitePart;
  heading?: string;
  title?: string;
  inCard?: boolean;
  children?: ReactNode;
}) {
  const state = usePartState(part);
  if (state === 'read') return children;
  const configured = state === 'missing';
  const needs = `This ${inCard ? 'card' : 'page'} needs ${NAMES[part]}`;
  const empty = (
    <EmptyState
      compact={inCard}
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
    return <Panel title={title}>{empty}</Panel>;
  }
  return (
    <>
      {heading !== undefined && <h1 className="sr-only">{heading}</h1>}
      {empty}
    </>
  );
}
