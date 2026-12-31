import { useMemo } from 'react';
import type { Reader } from '../data/services';
import { useRole } from './role';
import { useHasTool } from './site';

/** What says which services the reader has: the role, and the tools of the site. */
export function useReader(): Reader {
  const { canRead } = useRole();
  const hasLoki = useHasTool('loki');
  return useMemo(() => ({ canRead, hasLoki }), [canRead, hasLoki]);
}
