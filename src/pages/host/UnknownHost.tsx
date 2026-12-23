import { EmptyState, Link } from '@sckyzo/cosmos-react';
import { CircleHelp } from 'lucide-react';

/**
 * The page of a name that the inventory does not have. The state draws its title as a paragraph: the
 * h1 is for a screen reader and for the focus after a page change.
 */
export function UnknownHost({ name }: { name: string }) {
  return (
    <>
      <h1 className="sr-only">{name}</h1>
      <EmptyState
        icon={CircleHelp}
        title={`No host named ${name}`}
        description="It is not in the inventory."
        action={<Link href="/">Back to the overview</Link>}
      />
    </>
  );
}
