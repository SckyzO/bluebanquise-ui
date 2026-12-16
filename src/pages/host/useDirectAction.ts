import { useCallback } from 'react';
import { DIRECT_ASKS, actionToast, requestOf, type DirectKey } from '../../components/actionAsks';
import { useRunAction } from '../../components/useRunAction';

/** Runs an action that asks nothing on a host, and says so in a toast. */
export function useDirectAction(host: string): (key: DirectKey) => void {
  const runAction = useRunAction();
  return useCallback(
    (key) => {
      const hosts = [host];
      runAction(actionToast(DIRECT_ASKS[key].name, hosts), requestOf(DIRECT_ASKS[key], hosts));
    },
    [host, runAction]
  );
}
