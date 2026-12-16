import { toast } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { USER, useRole } from '../../app/role';
import { warnNotJournaled } from '../../components/useRunAction';
import type { Alert, Silence } from '../../data/model';
import { runAction, runEnvOf, type ActionRequest } from '../../data/runAction';
import { useSource } from '../../data/source';

export const SILENCE_HOURS = 2;

// Says in a toast what the source did, or why it refused; a role that cannot act sends nothing.
// `describe` words what the action gave back: the silence's id.
function attempt(
  canAct: boolean,
  env: ReturnType<typeof runEnvOf>,
  title: string,
  request: ActionRequest,
  describe: (id: string) => string
): void {
  if (!canAct) return;
  let result: ReturnType<typeof runAction>;
  try {
    result = runAction(env, request, USER);
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    toast.error(`${title}: refused`, { description: e.message });
    return;
  }
  toast.success(title, { description: describe(result.id) });
  if (result.journalError !== null) warnNotJournaled(result.journalError);
}

/**
 * Silencing an alert and expiring a silence, as the user, with a toast for each answer. Each is
 * journaled, with no text: the Alerts page asks no reason.
 */
export function useAlertActions() {
  const source = useSource();
  const { canAct } = useRole();
  return useMemo(() => {
    const env = runEnvOf(source);
    return {
      silence: (a: Alert) =>
        attempt(
          canAct,
          env,
          `Silence ${a.name}`,
          {
            name: 'Silence',
            // An alert with no host label is silenced on every host: it names none.
            hosts: a.host === null ? [] : [a.host],
            reason: '',
            send: (act) =>
              act.silence({ alertname: a.name, host: a.host ?? undefined }, SILENCE_HOURS, USER),
          },
          (id) => `${a.host ?? 'All hosts'} for ${SILENCE_HOURS} h, silence ${id}`
        ),
      silenceHost: (host: string) =>
        attempt(
          canAct,
          env,
          `Silence ${host}`,
          {
            name: 'Silence',
            hosts: [host],
            reason: '',
            send: (act) => act.silence({ host }, SILENCE_HOURS, USER),
          },
          (id) => `Every alert of ${host} for ${SILENCE_HOURS} h, silence ${id}`
        ),
      expire: (s: Silence) =>
        attempt(
          canAct,
          env,
          `Expire silence ${s.id}`,
          {
            name: 'Expire silence',
            // The host it covered, if it had an equal matcher on one: a "!=" or a regex names
            // the hosts it leaves out or a pattern, not a host.
            hosts: s.matchers
              .filter((m) => m.name === 'host' && m.isEqual && !m.isRegex)
              .map((m) => m.value),
            reason: '',
            // expireSilence gives nothing back: the silence's own id stands for the job.
            send: (act) => {
              act.expireSilence(s.id);
              return s.id;
            },
          },
          () => 'The silence ends now'
        ),
    };
  }, [source, canAct]);
}
