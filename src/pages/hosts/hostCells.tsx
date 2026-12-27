// The cells of the Hosts table that read the clock or open the host.
import { Link } from 'react-router';
import { Cut, Duration, Nothing } from '../../components/table/cells';
import { formatDuration } from '../../data/age';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';

const selectNow = (s: Snapshot) => s.now;

// The first two read the clock themselves: a tick draws them again and leaves the columns as they
// are, or the table would search, filter and sort every host each second.

export function For({ since }: { since: number | null }) {
  const now = useSnapshot(selectNow);
  return <Duration ms={since === null ? null : now - since} />;
}

/** "3 h · Kernel errors (dmesg)", or the reason alone when nobody knows since when. */
export function ForAndReason({ since, text }: { since: number | null; text: string }) {
  const now = useSnapshot(selectNow);
  return <Cut text={since === null ? text : `${formatDuration(now - since)} · ${text}`} />;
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

export function Reason({
  host,
  text,
  opens,
}: {
  host: string;
  /** Null when nothing says why. */
  text: string | null;
  opens: boolean;
}) {
  if (text === null) return <Nothing word="unknown" />;
  if (!opens) return <Cut text={text} />;
  // For its title too, a second link to the same page, which the table draws above the row's. The
  // keyboard has the first.
  return (
    <Link to={`/hosts/${host}`} tabIndex={-1} className="block">
      <Cut text={text} />
    </Link>
  );
}
