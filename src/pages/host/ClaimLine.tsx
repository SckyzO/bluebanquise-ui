import { Avatar, Badge, Button, Tooltip } from '@sckyzo/cosmos-react';
import { ArrowRightLeft, Check, Hand } from 'lucide-react';
import { USER } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { useStoreWrite } from '../../components/useStoreWrite';
import type { HostClaim, Snapshot } from '../../data/model';
import { useSnapshot, useSource } from '../../data/source';

const selectNow = (s: Snapshot) => s.now;

const DEMO =
  'Kept in this tab until reload. BBUI keeps claims in its own database in phase 2, shared by the team.';

/**
 * "I'm on it", under the header's meta: who handles the host. It shows only while `active`: the
 * host has something to handle, or the store holds a claim on it. With no claim, the button takes
 * it; on the user's own claim, "I'm done" releases it; on someone else's, "Take over" asks the
 * page's confirmation first (`onTakeOver`). It is one button whatever the claim, its tooltip
 * included, so the focus stays on it when the claim changes under it.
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
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  if (!active) return null;

  const mine = claim?.by === USER;
  const button =
    claim === null
      ? {
          label: "I'm on it",
          icon: Hand,
          tooltip: 'Tells the team you handle this host. Kept by BBUI.',
          press: () => storeWrite(`You are on ${host}`, () => store.claim(host, USER)),
        }
      : mine
        ? {
            label: "I'm done",
            icon: Check,
            tooltip: 'Tells the team you no longer handle this host.',
            press: () =>
              storeWrite(`You are no longer on ${host}`, () => store.release(host, USER)),
          }
        : {
            label: 'Take over',
            icon: ArrowRightLeft,
            tooltip: `Tells the team you handle this host instead of ${claim.by}. Asks first.`,
            press: onTakeOver,
          };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {claim !== null && (
        // The mockup's pill, as tall as the button: the avatar, then who and since when, a shade
        // brighter than the meta above it.
        <span className="inline-flex items-center gap-1.5 rounded-full border border-(--color-border) py-px ps-px pe-2.5 text-xs text-(--color-text-base)">
          {/* The sentence names who: the avatar is for the eye. */}
          <span aria-hidden="true" className="inline-flex">
            <Avatar name={claim.by} size="xs" />
          </span>
          {/* An element of its own, so that its text does not start with the initials. */}
          <span>{`${mine ? 'You are' : `${claim.by} is`} on it since ${formatWhen(claim.since, now, timeZone)}`}</span>
        </span>
      )}
      {/* On a narrow header, the button and the badge go to the next line together. */}
      <span className="inline-flex items-center gap-2">
        <Tooltip content={button.tooltip}>
          <Button variant="secondary" size="xs" icon={button.icon} onClick={button.press}>
            {button.label}
          </Button>
        </Tooltip>
        <Tooltip content={DEMO}>
          <span tabIndex={0} className="-m-1 inline-flex p-1">
            <Badge size="sm">Demo</Badge>
          </span>
        </Tooltip>
      </span>
    </div>
  );
}
