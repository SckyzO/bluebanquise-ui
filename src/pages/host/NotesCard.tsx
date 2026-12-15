import { Badge, Button, EmptyState, Input, RelativeTime, Tooltip } from '@sckyzo/cosmos-react';
import { StickyNote } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { USER } from '../../app/role';
import { Panel } from '../../components/Panel';
import { useStoreWrite } from '../../components/useStoreWrite';
import type { HostNote } from '../../data/model';
import { useSource } from '../../data/source';
import { STORE_TEXT_MAX, validateReason } from '../../data/validate';

const SHOWN = 5;
const DEMO =
  'Kept in this tab until reload. BBUI keeps notes in its own database in phase 2, shared by the team.';

/**
 * The notes of a host, from BBUI's store: the newest five, oldest of them first, and a field to
 * add one. A note is one line, checked as a reason is; the error shows under the field.
 */
export function NotesCard({ host, notes, now }: { host: string; notes: HostNote[]; now: number }) {
  const { store } = useSource();
  const storeWrite = useStoreWrite();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [all, setAll] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const listed = [...(all ? notes : notes.slice(0, SHOWN))].reverse();

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() === '') return;
    const refused = validateReason(text, STORE_TEXT_MAX);
    setError(refused ?? undefined);
    if (refused !== null) return;
    if (storeWrite(`Note added to ${host}`, () => store.addNote(host, text.trim(), USER))) {
      setText('');
      field.current?.focus();
    }
  };

  return (
    <Panel
      title="Notes"
      action={
        <Tooltip content={DEMO}>
          <span tabIndex={0} className="-m-1 inline-flex p-1">
            <Badge size="sm">Demo</Badge>
          </span>
        </Tooltip>
      }
    >
      <div className="space-y-3">
        {notes.length === 0 ? (
          <EmptyState
            compact
            icon={StickyNote}
            title="No note yet"
            description="Notes are for the team: what you tried, what you wait for."
          />
        ) : (
          <ul aria-label="Notes" className="space-y-2">
            {listed.map((n) => (
              <li key={n.id} className="text-sm">
                <p className="break-words">{n.text}</p>
                <p className="text-xs text-(--color-text-secondary)">
                  {n.by}, <RelativeTime value={n.at} now={now} />
                </p>
              </li>
            ))}
          </ul>
        )}
        {notes.length > SHOWN && (
          <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll((v) => !v)}>
            Show all {notes.length}
          </Button>
        )}
        <form onSubmit={add} className="flex items-start gap-2">
          <div className="grow">
            <Input
              label="Add a note for the team"
              value={text}
              error={error}
              ref={field}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
            />
          </div>
          <Button type="submit" className="mt-6">
            Add
          </Button>
        </form>
      </div>
    </Panel>
  );
}
