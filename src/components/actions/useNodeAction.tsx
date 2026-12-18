import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef } from 'react';
import { USER, useRole } from '../../app/role';
import { useSource } from '../../data/source';
import { TAKE_OUT_ASK, actionToast, askOf, requestOf } from '../actionAsks';
import { useRunAction } from '../useRunAction';
import { BATCH_SIZE, batchesOf, isPowerChange, roleRefusal } from './guards';
import { useBatches, type SendKey, type SentAction } from './useBatches';

/**
 * Why Take out of production is not sent from here: on one node the host page runs it, Drain then
 * Start maintenance; the chain on several nodes comes with the Operations panel.
 */
export const TAKE_OUT_ONE_BY_ONE =
  'Take out of production runs from the host page, one node at a time.';

export interface SendOptions {
  /**
   * Gets why nothing was sent: the role's refusal or the pack's, for the dialog to show. Without
   * it, a toast says it.
   */
  onRefused?: (message: string) => void;
  /**
   * How many nodes were checked, the left-out ones included: the admin rule counts them, as the
   * menu did. By default, the hosts sent.
   */
  checked?: number;
}

/** Sends `key` on `hosts` with the reason typed. Gives what was sent, or null when nothing was. */
export type SendNodeAction = (
  key: SendKey,
  hosts: string[],
  reason: string,
  options?: SendOptions
) => SentAction | null;

/**
 * The one way a screen sends an action on nodes. At send it reads the role again: a viewer sends
 * nothing, nor does an operator a power change on more than one node. Power on, off and reset on
 * more than 8 nodes go to the Shell's batches; anything else goes in one call through
 * `useRunAction`, which toasts the job and journals the action with its reason. Probe now asks no
 * reason and is not journaled. A refusal, the role's or the pack's, goes to `onRefused`, and only
 * with no `onRefused` to a toast: the dialog says it once, under Confirm.
 */
export function useNodeAction(): SendNodeAction {
  const source = useSource();
  const run = useRunAction();
  const { start } = useBatches();
  const { role } = useRole();
  // The role as of now, for a handler made before it changed.
  const roleNow = useRef(role);
  useEffect(() => {
    roleNow.current = role;
  }, [role]);

  return useCallback<SendNodeAction>(
    (key, hosts, reason, { onRefused, checked = hosts.length } = {}) => {
      const title = actionToast(key === 'takeOut' ? TAKE_OUT_ASK.name : askOf(key).name, hosts);
      const refuse = (message: string) => {
        if (onRefused === undefined) toast.error(`${title}: refused`, { description: message });
        else onRefused(message);
        return null;
      };
      // The checked nodes count, and never fewer than the nodes sent.
      const refusal = roleRefusal(roleNow.current, key, Math.max(checked, hosts.length));
      if (refusal !== null) return refuse(refusal);
      if (key === 'takeOut') return refuse(TAKE_OUT_ONE_BY_ONE);
      const said = key === 'probe' ? '' : reason;
      if (isPowerChange(key) && hosts.length > BATCH_SIZE) {
        const order = new Map(source.getSnapshot().hosts.map((h, i) => [h.name, i]));
        return start(key, batchesOf(key, hosts, order), said, onRefused);
      }
      const job = run(title, requestOf(askOf(key), hosts, said), onRefused);
      if (job === null) return null;
      return {
        id: job,
        key,
        hosts,
        reason: said,
        by: USER,
        sentAt: source.getSnapshot().now,
        jobs: [job],
        batches: null,
      };
    },
    [source, run, start]
  );
}
