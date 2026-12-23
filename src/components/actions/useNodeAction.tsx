import { toast } from '@sckyzo/cosmos-react';
import { useCallback, useEffect, useRef } from 'react';
import { useRole } from '../../app/role';
import { TAKE_OUT_OF_PRODUCTION } from '../../data/actionNames';
import type { Silence } from '../../data/model';
import type { ActionRequest } from '../../data/runAction';
import { hostsOf, silencesOn } from '../../data/silences';
import { useSource } from '../../data/source';
import {
  EXPIRE_SILENCE_ASK,
  REASON_ASKS,
  SILENCE_ASK,
  TAKE_OUT_ASK,
  actionToast,
  askOf,
  requestOf,
} from '../actionAsks';
import { useRunAction } from '../useRunAction';
import { shortId } from './actionText';
import { BATCH_SIZE, batchesOf, isPowerChange, roleRefusal } from './guards';
import { NO_SILENCE } from './menuItems';
import { useBatches, type SendKey, type SentAction } from './useBatches';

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
  /**
   * What Silence mutes, and until when: the one alert name, or null for every alert of the hosts,
   * and its end on the world clock. Silence takes nothing else, and throws without it.
   */
  silence?: { alertname: string | null; endsAt: number };
}

/** The name of what `key` sends, as the toasts and the journal say it. */
function nameOf(key: SendKey): string {
  if (key === 'takeOut') return TAKE_OUT_ASK.name;
  if (key === 'silence') return SILENCE_ASK.name;
  if (key === 'expireSilence') return EXPIRE_SILENCE_ASK.name;
  return askOf(key).name;
}

/** "Silence 3f2a1b2c… expired", "Silences 3f2a1b2c…, 9b1c0000… expired". */
function expiredText(silences: readonly Silence[]): string {
  const ids = silences.map((s) => shortId(s.id)).join(', ');
  return `${silences.length === 1 ? 'Silence' : 'Silences'} ${ids} expired`;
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
 * `useRunAction`, which toasts the job and journals the action with its reason. Take out of
 * production sends its drain, which carries the one entry under the take-out's name, and the
 * Shell's runner starts maintenance once the drain ends. Probe now asks no reason and is not
 * journaled. Alertmanager starts no job: Silence sends its matchers with the reason as its
 * comment, Expire silence ends every active silence on the hosts as the snapshot has them at send,
 * and each writes one entry and is done on every host once Alertmanager answered; neither toasts,
 * since the dialog that sent it shows the result. A refusal, the role's or the pack's, goes to
 * `onRefused`, and only with no `onRefused` to a toast: the dialog says it once, under Confirm.
 */
export function useNodeAction(): SendNodeAction {
  const source = useSource();
  const run = useRunAction();
  const runSilence = useRunAction('silences');
  const { start, follow } = useBatches();
  const { user, role } = useRole();
  // The role as of now, for a handler made before it changed.
  const roleNow = useRef(role);
  useEffect(() => {
    roleNow.current = role;
  }, [role]);

  return useCallback<SendNodeAction>(
    (key, hosts, reason, { onRefused, checked = hosts.length, silence } = {}) => {
      const title = actionToast(nameOf(key), hosts);
      const refuse = (message: string) => {
        if (onRefused === undefined) toast.error(`${title}: refused`, { description: message });
        else onRefused(message);
        return null;
      };
      // The checked nodes count, and never fewer than the nodes sent.
      const refusal = roleRefusal(roleNow.current, key, Math.max(checked, hosts.length));
      if (refusal !== null) return refuse(refusal);
      const said = key === 'probe' ? '' : reason;
      if (isPowerChange(key) && hosts.length > BATCH_SIZE) {
        const order = new Map(source.getSnapshot().hosts.map((h, i) => [h.name, i]));
        return start(key, batchesOf(key, hosts, order), said, onRefused);
      }
      const sentAs = (id: string, answered: SentAction['answered']): SentAction => ({
        id,
        key,
        hosts,
        reason: said,
        by: user,
        sentAt: source.getSnapshot().now,
        jobs: answered === null ? [id] : [],
        batches: null,
        maintenance: key === 'takeOut' ? { job: null, refused: null } : null,
        answered,
      });
      if (key === 'silence') {
        if (silence === undefined) throw new Error('Silence needs its alert name and its end.');
        const { alertname, endsAt } = silence;
        const created = (id: string) => `Silence ${shortId(id)} created`;
        const request: ActionRequest = {
          name: SILENCE_ASK.name,
          hosts,
          reason: said,
          send: (act) =>
            act.silence(
              { ...(alertname !== null && { alertname }), hosts, endsAt, comment: said },
              user
            ),
        };
        // The dialog's result says it was created: no toast over it.
        const id = runSilence(title, request, onRefused, () => null);
        if (id === null) return null;
        return sentAs(id, Object.fromEntries(hosts.map((host) => [host, created(id)])));
      }
      if (key === 'expireSilence') {
        // The silences as they are now: one may have ended since the dialog opened.
        const ending = silencesOn(source.getSnapshot().silences, hosts);
        if (ending.length === 0) return refuse(NO_SILENCE);
        const request: ActionRequest = {
          name: EXPIRE_SILENCE_ASK.name,
          hosts,
          reason: said,
          // Alertmanager gives nothing back: the first silence's id stands for the action.
          send: (act) => {
            for (const s of ending) act.expireSilence(s.id);
            return ending[0]!.id;
          },
        };
        // The dialog's result says which ended: no toast over it.
        const id = runSilence(title, request, onRefused, () => null);
        if (id === null) return null;
        const answered = Object.fromEntries(
          hosts.map((host) => {
            const on = ending.filter((s) => hostsOf(s, [host]).length > 0);
            return [host, on.length === 0 ? 'No silence was left on it' : expiredText(on)];
          })
        );
        return sentAs(id, answered);
      }
      // A take-out is filed once, under its own name, by its drain, as the host page's run does.
      const request =
        key === 'takeOut'
          ? {
              ...requestOf(REASON_ASKS.drain, hosts, user, said),
              journalAs: TAKE_OUT_OF_PRODUCTION,
            }
          : requestOf(askOf(key), hosts, user, said);
      const job = run(title, request, onRefused);
      if (job === null) return null;
      const sent = sentAs(job, null);
      if (key === 'takeOut') follow(sent);
      return sent;
    },
    [source, user, run, runSilence, start, follow]
  );
}
