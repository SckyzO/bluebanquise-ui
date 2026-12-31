import { EmptyState, Link } from '@sckyzo/cosmos-react';

/** The state draws its title as a paragraph: the h1 is for a screen reader and for the focus. */
export function NotFound() {
  return (
    <>
      <h1 className="sr-only">Not found</h1>
      <EmptyState
        title="Page not found"
        description="This page does not exist."
        action={<Link href="/">Back to the overview</Link>}
      />
    </>
  );
}
