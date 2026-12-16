import { Button, Input, RelativeTime } from '@sckyzo/cosmos-react';
import { useRef, useState, type FormEvent } from 'react';
import { fold } from '../../data/nodeset';
import { USER } from '../../app/role';
import { useStoreWrite } from '../../components/useStoreWrite';
import type { HostNote } from '../../data/model';
import { useSource } from '../../data/source';
import { validateNote } from '../../data/validate';
import { DemoBadge } from '../../components/DemoBadge';
import { SideCard } from './SideCard';

const SHOWN = 5;

/**
 * The notes of a host, from BBUI's store: the newest five, oldest of them first, and a field to
 * add one. A note is one line, checked as a reason is; the error shows under the field. A card of
 * the right column with the Demo badge after its title, as the mockup draws it: a line under each
 * note, and the field with its Add button on one line.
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
    const refused = validateNote(text);
    setError(refused ?? undefined);
    if (refused !== null) return;
    if (storeWrite(`Note added to ${host}`, () => store.addNote([host], text.trim(), USER))) {
      setText('');
      field.current?.focus();
    }
  };

  return (
    <SideCard title="Notes" badge={<DemoBadge what="notes" />}>
      {notes.length === 0 ? (
        <p className="text-sm text-(--color-text-secondary)">
          No note yet. Notes are for the team: what you tried, what you wait for.
        </p>
      ) : (
        <ul aria-label="Notes">
          {listed.map((n) => (
            <li key={n.id} className="border-b border-gray-100 py-2 text-sm dark:border-white/5">
              <p className="break-words">{n.text}</p>
              <p className="text-xs text-(--color-text-secondary)">
                {n.by}
                {n.hosts.length > 1 && ` on ${fold(n.hosts)}`},{' '}
                <RelativeTime value={n.at} now={now} />
              </p>
            </li>
          ))}
        </ul>
      )}
      {notes.length > SHOWN && (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2"
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
        >
          Show all {notes.length}
        </Button>
      )}
      {/* The field is named by its placeholder's words: the mockup has no label above it. */}
      <form onSubmit={add} className="mt-2 flex items-start gap-2">
        <div className="grow">
          <Input
            aria-label="Add a note for the team"
            placeholder="Add a note for the team…"
            value={text}
            error={error}
            ref={field}
            onChange={(e) => {
              setText(e.target.value);
              setError(undefined);
            }}
          />
        </div>
        <Button type="submit" variant="secondary">
          Add
        </Button>
      </form>
    </SideCard>
  );
}
