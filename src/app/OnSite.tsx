import type { ReactNode } from 'react';
import { NotFound } from '../pages/NotFound';
import { usePageAccess } from './pages';

/** The page at `to`, or the Not found page on a site that does not have it. */
export function OnSite({ to, children }: { to: string; children: ReactNode }) {
  return usePageAccess()(to) === 'absent' ? <NotFound /> : children;
}
