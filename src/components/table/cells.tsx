// The cells the tables share: nothing to say, a text cut on its line, a duration, a moment, nodes or
// how many they are, a host whose row is its link, a person.
import { Avatar, Link as TextLink } from '@sckyzo/cosmos-react';
import { Link } from 'react-router';
import { usePortraitOf } from '../../app/portraits';
import { useRole } from '../../app/role';
import { formatFull, formatWhen, useTimeZone } from '../../app/time';
import { countText } from '../../data/clusterSize';
import { formatDuration } from '../../data/age';
import { fold } from '../../data/nodeset';
import { rackOf, rackWords } from '../../data/rackWords';
import { useSnapshot } from '../../data/source';
import { pageOf } from './pageOf';

/** A dash, which a screen reader reads as a word. */
export function Nothing({ word }: { word: string }) {
  return (
    <span className="text-(--color-text-muted)">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{word}</span>
    </span>
  );
}

/**
 * A text on one line, cut where its column ends: hovered, it reads whole. `title`: all of it, when
 * `text` leaves some out.
 */
export function Cut({
  text,
  title = text,
  className = '',
}: {
  text: string;
  title?: string;
  className?: string;
}) {
  return (
    <span className={`block truncate ${className}`} title={title}>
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

/**
 * "58 nodes in 53 racks": a set too long for its place. The count opens the list of the nodes, unless
 * `link` is false; the set is the title of the whole. The racks go under it when short of room.
 */
export function CountedSet({ hosts, link = true }: { hosts: readonly string[]; link?: boolean }) {
  const { canRead } = useRole();
  const where = useSnapshot((s) => rackWords(hosts, rackOf(s.hosts)));
  const set = fold([...hosts]);
  const to = link ? pageOf(hosts, set, canRead) : null;
  const count = `${countText(hosts.length)} ${hosts.length === 1 ? 'node' : 'nodes'}`;
  return (
    <span title={set}>
      {to === null ? (
        count
      ) : (
        <Link
          to={to}
          className="text-brand-600 dark:text-brand-400 whitespace-nowrap underline-offset-2 hover:underline"
        >
          {count}
        </Link>
      )}
      {where !== null && (
        <>
          {' '}
          <span className="inline-block max-w-full wrap-anywhere text-(--color-text-secondary)">
            {where}
          </span>
        </>
      )}
    </span>
  );
}

// The longest set that a line of text says whole.
const LINE_SET_MAX = 24;

/**
 * One node, or a set of them, at the start or in the middle of a text. A long one is cut on its line,
 * whole in its title, with how many nodes it has: "c[001,003,00… (147)". `href` makes it a link; a cut one always leads to its
 * nodes, for whoever has no mouse to read its title.
 */
export function SetInText({ hosts, href = null }: { hosts: string[]; href?: string | null }) {
  const set = fold(hosts);
  const long = set.length > LINE_SET_MAX;
  const to = href ?? (long && hosts.length > 1 ? pageOf(hosts, set, false) : null);
  // The count, up to "(30000)", stays on the line of the set.
  const cut = 'inline-block max-w-[calc(100%-4rem)] truncate align-bottom';
  const title = long ? set : undefined;
  return (
    <>
      {to !== null ? (
        <TextLink
          href={to}
          title={title}
          className={`font-mono ${long ? 'max-w-[calc(100%-4rem)] align-bottom' : ''}`}
        >
          {long ? <span className="min-w-0 truncate">{set}</span> : set}
        </TextLink>
      ) : long ? (
        <span title={title} className={cut}>
          {set}
        </span>
      ) : (
        set
      )}
      {long && hosts.length > 1 && ` (${hosts.length})`}
    </>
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
  const portraitOf = usePortraitOf();
  return (
    <span className="flex min-w-0 items-center gap-2">
      {/* The name says who: the avatar is for the eye. */}
      <span aria-hidden="true" className="-my-1 inline-flex shrink-0">
        <Avatar name={user} src={portraitOf(user)} size="xs" />
      </span>
      <Cut text={user === reader ? 'you' : user} />
    </span>
  );
}
