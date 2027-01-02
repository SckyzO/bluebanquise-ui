import { Avatar, Button, Tooltip } from '@sckyzo/cosmos-react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { usePortraitOf } from '../../app/portraits';
import { useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { useStoreWrite } from '../../components/useStoreWrite';
import type { HostClaim } from '../../data/model';
import { waitingForStore } from '../../data/noData';
import { selectNow, selectReads, useSnapshot, useSource } from '../../data/source';
import { DemoBadge } from '../../components/DemoBadge';
import { assignedText, unassignedText } from '../operations/claim';

/**
 * "Assign to me", under the header's meta: who handles the host. It shows only while `active`: the
 * host has something to handle, or the store holds a claim on it; never before the store has said
 * who is on what: "Assign to me" would say that nobody is. With no
 * claim, the button takes it; on the user's own claim, "Unassign" releases it; on someone else's,
 * "Reassign…" asks the page's confirmation first (`onTakeOver`). It is one button whatever the
 * claim, its tooltip included, so the focus stays on it when the claim changes under it. For the same
 * reason it is not disabled while the store answers: `useStoreWrite` drops a second click.
 */
export function ClaimLine({
  host,
  claim,
  active,
  onTakeOver,
}: {
  host: string;
  claim: HostClaim | null;
  active: boolean;
  onTakeOver(): void;
}) {
  const { store } = useSource();
  const storeWrite = useStoreWrite();
  const { user } = useRole();
  const portraitOf = usePortraitOf();
  const now = useSnapshot(selectNow);
  const reads = useSnapshot(selectReads);
  const timeZone = useTimeZone();
  if (!active || waitingForStore(reads) !== null) return null;

  const mine = claim?.by === user;
  const button =
    claim === null
      ? {
          label: 'Assign to me',
          icon: ACTION_ICONS.assign,
          tooltip: 'Tells the team you handle this host. Kept by BBUI.',
          press: () => storeWrite(assignedText([host]), () => store.claim([host], user, true)),
        }
      : mine
        ? {
            label: 'Unassign',
            icon: ACTION_ICONS.unassign,
            tooltip: 'Tells the team you no longer handle this host.',
            press: () => storeWrite(unassignedText([host]), () => store.release([host], user)),
          }
        : {
            label: 'Reassign…',
            icon: ACTION_ICONS.reassign,
            tooltip: `Tells the team you handle this host instead of ${claim.by}. Asks first.`,
            press: onTakeOver,
          };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {claim !== null && (
        // A pill as tall as the button: the avatar, then who and since when, a shade
        // brighter than the meta above it.
        <span className="inline-flex items-center gap-1.5 rounded-full border border-(--color-border) py-px ps-px pe-2.5 text-xs text-(--color-text-base)">
          {/* The sentence names who: the avatar is for the eye. */}
          <span aria-hidden="true" className="inline-flex">
            <Avatar name={claim.by} src={portraitOf(claim.by)} size="2xs" appearance="solid" />
          </span>
          {/* An element of its own, so that its text does not start with the initials. */}
          <span>{`Assigned to ${mine ? 'you' : claim.by} since ${formatWhen(claim.since, now, timeZone)}`}</span>
        </span>
      )}
      {/* On a narrow header, the button and the badge go to the next line together. */}
      <span className="inline-flex items-center gap-2">
        <Tooltip content={button.tooltip}>
          <Button variant="secondary" size="xs" icon={button.icon} onClick={button.press}>
            {button.label}
          </Button>
        </Tooltip>
        <DemoBadge what="assignments" />
      </span>
    </div>
  );
}
