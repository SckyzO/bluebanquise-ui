import { toast } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { useRole } from '../../app/role';
import { warnNotJournaled } from '../../components/useRunAction';
import { EXPIRE_SILENCE, SILENCE } from '../../data/actionNames';
import type { Alert, Silence } from '../../data/model';
import { runAction, runEnvOf, type ActionRequest } from '../../data/runAction';
import { hostsOf } from '../../data/silences';
import { useSource } from '../../data/source';

export const SILENCE_HOURS = 2;
/** The comment of a one-click silence: Alertmanager requires one, and the page asks none. */
export const SILENCE_COMMENT = 'silenced from BlueBanquise UI';

// Says in a toast what the source did, or why it refused; sends nothing where the user cannot
// silence. `describe` words what the action gave back: the silence's id.
function attempt(
  canSilence: boolean,
  user: string,
  env: ReturnType<typeof runEnvOf>,
  title: string,
  request: ActionRequest,
  describe: (id: string) => string
): void {
  if (!canSilence) return;
  let result: ReturnType<typeof runAction>;
  try {
    result = runAction(env, request, user);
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
  const { user, canSilence } = useRole();
  return useMemo(() => {
    const env = runEnvOf(source);
    // SILENCE_HOURS from the snapshot's now, read when the silence is sent.
    const endsAt = () => source.getSnapshot().now + SILENCE_HOURS * 3600e3;
    return {
      silence: (a: Alert) =>
        attempt(
          canSilence,
          user,
          env,
          `Silence ${a.name}`,
          {
            name: SILENCE,
            // An alert with no host label is silenced on every host: it names none.
            hosts: a.host === null ? [] : [a.host],
            reason: '',
            send: (act) =>
              act.silence(
                {
                  alertname: a.name,
                  ...(a.host !== null && { hosts: [a.host] }),
                  endsAt: endsAt(),
                  comment: SILENCE_COMMENT,
                },
                user
              ),
          },
          (id) => `${a.host ?? 'All hosts'} for ${SILENCE_HOURS} h, silence ${id}`
        ),
      silenceHost: (host: string) =>
        attempt(
          canSilence,
          user,
          env,
          `Silence ${host}`,
          {
            name: SILENCE,
            hosts: [host],
            reason: '',
            send: (act) =>
              act.silence({ hosts: [host], endsAt: endsAt(), comment: SILENCE_COMMENT }, user),
          },
          (id) => `Every alert of ${host} for ${SILENCE_HOURS} h, silence ${id}`
        ),
      expire: (s: Silence) =>
        attempt(
          canSilence,
          user,
          env,
          `Expire silence ${s.id}`,
          {
            name: EXPIRE_SILENCE,
            // The nodes it was on: those its `=` or `=~` host matcher holds. A silence with
            // neither, such as one with a "!=" alone, names none.
            hosts: hostsOf(
              s,
              source.getSnapshot().hosts.map((h) => h.name)
            ),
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
  }, [source, user, canSilence]);
}
