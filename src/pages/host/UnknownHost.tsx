import { EmptyState, Link } from '@sckyzo/cosmos-react';
import { CircleHelp } from 'lucide-react';

/** The page of a name that the inventory does not have. */
export function UnknownHost({ name }: { name: string }) {
  return (
    <EmptyState
      icon={CircleHelp}
      title={`No host named ${name}`}
      description="It is not in the inventory."
      action={<Link href="/">Back to the overview</Link>}
    />
  );
}
