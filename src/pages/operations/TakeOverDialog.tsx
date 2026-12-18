import { Modal } from '@sckyzo/cosmos-react';
import { useEffect } from 'react';
import { focusIfLost } from '../../app/focus';
import { formatWhen, useTimeZone } from '../../app/time';
import type { Snapshot } from '../../data/model';
import { fold } from '../../data/nodeset';
import { joinNames } from '../../data/production';
import { useSnapshot } from '../../data/source';
import type { OtherHolder } from './claim';

const selectNow = (s: Snapshot) => s.now;

/** The host spec's question before Take over, for one holder or several. */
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
  const [only] = holders;
  const message =
    holders.length === 1
      ? `${only.user} is on ${nodes} since ${formatWhen(only.since, now, timeZone)}. Take over?`
      : `${joinNames(holders.map((h) => h.user))} are on these nodes. Take over?`;
  return (
    <Modal.Alert
      open
      intent="warning"
      layout="horizontal"
      title={`Take over ${nodes}`}
      message={message}
      cancelLabel="Cancel"
      labels={{ confirm: 'Take over' }}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
