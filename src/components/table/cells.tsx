// The cells the tables share: nothing to say, a text cut on its line, a duration, a moment, nodes, a
// host whose row is its link, a person.
import { Avatar } from '@sckyzo/cosmos-react';
import { Link } from 'react-router';
import { useRole } from '../../app/role';
import { formatFull, formatWhen, useTimeZone } from '../../app/time';
import { formatDuration } from '../../data/age';
import { NODESET_TEXT_MAX, fold } from '../../data/nodeset';

/** A dash, which a screen reader reads as a word. */
export function Nothing({ word }: { word: string }) {
  return (
    <span className="text-(--color-text-muted)">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{word}</span>
    </span>
  );
}

/** A text on one line, cut where its column ends: hovered, it reads whole. */
export function Cut({ text, className = '' }: { text: string; className?: string }) {
  return (
    <span className={`block truncate ${className}`} title={text}>
      {text}
    </span>
  );
}

/** "41 min", "2 h 12"; the dash when nobody knows it. */
export function Duration({ ms }: { ms: number | null }) {
  return ms === null ? <Nothing word="unknown" /> : <>{formatDuration(ms)}</>;
}

/** "08:40", "10 Dec 07:00", with the full date as its title; the dash when nobody knows it. */
export function Moment({ at, now }: { at: number | null; now: number }) {
  const timeZone = useTimeZone();
  if (at === null) return <Nothing word="unknown" />;
  return (
    <time dateTime={new Date(at).toISOString()} title={formatFull(at, timeZone)}>
      {formatWhen(at, now, timeZone)}
    </time>
  );
}

// The page of one host is for whoever can read it, the list of several is for everyone.
function pageOf(hosts: readonly string[], set: string, canRead: boolean): string | null {
  if (hosts.length === 1) return canRead ? `/hosts/${set}` : null;
  // Hosts reads no longer set from its address.
  return set.length > NODESET_TEXT_MAX ? null : `/hosts?nodes=${encodeURIComponent(set)}`;
}

/**
 * One node, or a set of them, folded, which opens the page or the list of them. Cut where its room
 * ends, whole in its title. Beside other text, it needs a flex row.
 */
export function NodeSet({ hosts }: { hosts: readonly string[] }) {
  const { canRead } = useRole();
  if (hosts.length === 0) return <Nothing word="none" />;
  const set = fold([...hosts]);
  const to = pageOf(hosts, set, canRead);
  // As wide as its text, and no more: the rest of the cell is no link.
  const look = 'inline-block max-w-full min-w-0 truncate align-bottom font-mono';
  return to === null ? (
    <span className={look} title={set}>
      {set}
    </span>
  ) : (
    <Link
      to={to}
      title={set}
      className={`${look} text-brand-600 dark:text-brand-400 underline-offset-2 hover:underline`}
    >
      {set}
    </Link>
  );
}

/** `opens` for whoever can open the host: the name is then in the link of its row. */
export function HostName({ name, opens }: { name: string; opens: boolean }) {
  // That link lies over the whole row: under it, the title of a name that is cut would not show.
  const inLink = opens ? 'text-brand-600 dark:text-brand-400 relative z-1' : '';
  return (
    <span className={`block font-mono ${inLink}`}>
      <Cut text={name} />
    </span>
  );
}

/** Who: an avatar and a name, "you" for the reader. */
export function Person({ user }: { user: string }) {
  const { user: reader } = useRole();
  return (
    <span className="flex min-w-0 items-center gap-2">
      {/* The name says who: the avatar is for the eye. */}
      <span aria-hidden="true" className="-my-1 inline-flex shrink-0">
        <Avatar name={user} size="xs" />
      </span>
      <Cut text={user === reader ? 'you' : user} />
    </span>
  );
}
