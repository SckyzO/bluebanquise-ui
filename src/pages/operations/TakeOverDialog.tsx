import { Modal } from '@sckyzo/cosmos-react';
import { useEffect } from 'react';
import { focusIfLost } from '../../app/focus';
import { formatWhen, useTimeZone } from '../../app/time';
import { breakable } from '../../components/breakable';
import { fold } from '../../data/nodeset';
import { joinNames } from '../../data/joinNames';
import { selectNow, useSnapshot } from '../../data/source';
import type { OtherHolder } from './claim';
import { nodeCount } from './planned';

/** The most characters of a folded set that the title holds. */
const TITLE_SET_MAX = 24;

/**
 * The question before Reassign…, for one holder or several. A long set is counted in the
 * title, and whole in the text.
 */
export function TakeOverDialog({
  hosts,
  holders,
  onClose,
  onConfirm,
}: {
  hosts: string[];
  holders: OtherHolder[];
  onClose(): void;
  onConfirm(): void;
}) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  // Its opener goes with the claim it takes: the page's heading takes the focus, not <body>.
  useEffect(() => focusIfLost, []);
  const nodes = fold(hosts);
  const counted = hosts.length > 1 && nodes.length > TITLE_SET_MAX;
  const one = hosts.length === 1;
  const [only] = holders;
  const message =
    holders.length === 1
      ? `${nodes} ${one ? 'has' : 'have'} been assigned to ${only.user} since ${formatWhen(only.since, now, timeZone)}. Reassign ${one ? 'it' : 'them'} to you?`
      : `These nodes are assigned to ${joinNames(holders.map((h) => h.user))}${counted ? `: ${nodes}` : ''}. Reassign them to you?`;
  return (
    <Modal.Alert
      open
      intent="warning"
      layout="horizontal"
      title={`Reassign ${counted ? nodeCount(hosts.length) : nodes} to you?`}
      message={<span className="wrap-anywhere">{breakable(message)}</span>}
      cancelLabel="Cancel"
      labels={{ confirm: 'Reassign' }}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
