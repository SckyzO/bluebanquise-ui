// The links that the cards of the widgets share.
import { Link } from '@sckyzo/cosmos-react';
import type { ReactNode } from 'react';

/** The page that has all of it, at the top right of a card. */
export const AllOf = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href}>
    {children} <span aria-hidden="true">→</span>
  </Link>
);

/** What a list leaves out, under it. */
export const More = ({ href, children }: { href: string; children: ReactNode }) => (
  <p className="mt-2.5">
    <Link href={href} className="text-xs">
      {children}
    </Link>
  </p>
);
