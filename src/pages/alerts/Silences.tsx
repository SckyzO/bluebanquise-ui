import { Badge, Button, EmptyState, RelativeTime } from '@sckyzo/cosmos-react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import type { Silence } from '../../data/model';
import { useSource } from '../../data/source';

const matcherText = (m: Silence['matchers'][number]) =>
  `${m.name}${m.isRegex ? (m.isEqual ? '=~' : '!~') : m.isEqual ? '=' : '!='}"${m.value}"`;

/** Whether it says who made it and why: not to a viewer. */
const isSigned = (s: Silence) => s.createdBy !== null && s.comment !== null;

/**
 * The silences Alertmanager keeps, expired ones left out. `onExpire` is null where the user cannot
 * silence. `refreshError` is why the list is old, null when it is not.
 */
export function Silences({
  silences,
  now,
  refreshError,
  onExpire,
}: {
  silences: Silence[];
  now: number;
  refreshError: string | null;
  onExpire: ((s: Silence) => void) | null;
}) {
  const { can } = useSource();
  const kept = silences.filter((s) => s.state !== 'expired');
  return (
    <Panel title="Silences" action={<Badge>{kept.length}</Badge>} flush>
      <RefreshError error={refreshError} className="px-4 py-2" />
      {kept.length === 0 ? (
        <EmptyState
          compact
          icon={ACTION_ICONS.silence}
          title="No active silence"
          description={
            can.silences
              ? 'Silence an alert or its host from the list, and it shows here until it ends.'
              : 'A silence set in Alertmanager shows here until it ends.'
          }
        />
      ) : (
        <ul className="divide-y divide-(--color-border)">
          {kept.map((s) => (
            <li key={s.id} className="flex items-start gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs break-words">
                  {s.matchers.map(matcherText).join(', ')}
                </p>
                <p className="text-xs text-(--color-text-secondary)">
                  {isSigned(s) && `${s.comment} (by ${s.createdBy}), `}
                  {s.state === 'pending' ? (
                    <>
                      {isSigned(s) ? 'starts' : 'Starts'}{' '}
                      <RelativeTime value={s.startsAt} now={now} />
                    </>
                  ) : (
                    <>
                      {isSigned(s) ? 'ends' : 'Ends'} <RelativeTime value={s.endsAt} now={now} />
                    </>
                  )}
                </p>
              </div>
              {onExpire !== null && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={ACTION_ICONS.expireSilence}
                  aria-label={`Expire silence ${s.id}`}
                  onClick={() => onExpire(s)}
                >
                  Expire
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
