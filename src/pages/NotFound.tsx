import { EmptyState, Link } from '@sckyzo/cosmos-react';

export function NotFound() {
  return (
    <EmptyState
      title="Page not found"
      description="This page does not exist."
      action={<Link href="/">Back to the overview</Link>}
    />
  );
}
