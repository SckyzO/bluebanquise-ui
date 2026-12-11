import { toast } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { USER, useRole } from '../../app/role';
import type { Alert, Silence } from '../../data/model';
import { useActions } from '../../data/source';

export const SILENCE_HOURS = 2;

// Says in a toast what the source did, or why it refused; a role that cannot act sends nothing.
function attempt(canAct: boolean, title: string, send: () => string): void {
  if (!canAct) return;
  let description: string;
  try {
    description = send();
  } catch (e) {
    if (!(e instanceof Error)) throw e;
    toast.error(`${title}: refused`, { description: e.message });
    return;
  }
  toast.success(title, { description });
}

/** Silencing an alert and expiring a silence, as the user, with a toast for each answer. */
export function useAlertActions() {
  const act = useActions();
  const { canAct } = useRole();
  return useMemo(
    () => ({
      silence: (a: Alert) =>
        attempt(canAct, `Silence ${a.name}`, () => {
          const id = act.silence(
            { alertname: a.name, host: a.host ?? undefined },
            SILENCE_HOURS,
            USER
          );
          return `${a.host ?? 'All hosts'} for ${SILENCE_HOURS} h, silence ${id}`;
        }),
      silenceHost: (host: string) =>
        attempt(canAct, `Silence ${host}`, () => {
          const id = act.silence({ host }, SILENCE_HOURS, USER);
          return `Every alert of ${host} for ${SILENCE_HOURS} h, silence ${id}`;
        }),
      expire: (s: Silence) =>
        attempt(canAct, `Expire silence ${s.id}`, () => {
          act.expireSilence(s.id);
          return 'The silence ends now';
        }),
    }),
    [act, canAct]
  );
}
