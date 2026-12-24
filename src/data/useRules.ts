import { useSyncExternalStore } from 'react';
import type { AlertRule } from './model';
import type { Part } from './normalize/parts';
import { useSource } from './source';

/** The alert rules of Prometheus, which are read while a component uses this hook. */
export function useRules(): Part<AlertRule[]> {
  const { rules } = useSource();
  return useSyncExternalStore(rules.subscribe, rules.get);
}
