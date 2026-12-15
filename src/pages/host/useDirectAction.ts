import { useCallback } from 'react';
import { DIRECT_ASKS, actionToast, type DirectKey } from '../../components/actionAsks';
import { useRunAction } from '../../components/useRunAction';
import { useActions } from '../../data/source';

/** Runs an action that asks nothing on a host, and says so in a toast. */
export function useDirectAction(host: string): (key: DirectKey) => void {
  const act = useActions();
  const runAction = useRunAction();
  return useCallback(
    (key) => {
      const hosts = [host];
      runAction(actionToast(DIRECT_ASKS[key].name, hosts), () => DIRECT_ASKS[key].send(act, hosts));
    },
    [act, host, runAction]
  );
}
