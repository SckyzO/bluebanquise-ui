import { Modal } from '@sckyzo/cosmos-react';
import { useEffect } from 'react';
import { focusIfLost } from '../../app/focus';
import { formatWhen, useTimeZone } from '../../app/time';
import { breakable } from '../../components/breakable';
import type { Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { joinNames } from '../../data/joinNames';
import { useSnapshot } from '../../data/source';
import type { OtherHolder } from './claim';
import { nodeCount } from './planned';

const selectNow = (s: Snapshot) => s.now;

/** The most characters of a folded set that the title holds. */
const TITLE_SET_MAX = 24;

/**
 * The host spec's question before Take over, for one holder or several. A long set is counted in the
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
  const [only] = holders;
  const message =
    holders.length === 1
      ? `${only.user} is on ${nodes} since ${formatWhen(only.since, now, timeZone)}. Take over?`
      : `${joinNames(holders.map((h) => h.user))} are on these nodes${counted ? `: ${nodes}` : ''}. Take over?`;
  return (
    <Modal.Alert
      open
      intent="warning"
      layout="horizontal"
      title={`Take over ${counted ? nodeCount(hosts.length) : nodes}?`}
      // On a phone, this layout has no padding beside the text.
      message={<span className="block px-4 wrap-anywhere sm:px-0">{breakable(message)}</span>}
      cancelLabel="Cancel"
      labels={{ confirm: 'Take over' }}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
