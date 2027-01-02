import { Button, Select } from '@sckyzo/cosmos-react';
import type { LucideIcon } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { focusIsLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { LineField } from '../../components/LineField';
import { useFormWrite } from '../../components/useStoreWrite';
import { useSource } from '../../data/source';
import { validateNote } from '../../data/validate';
import type { OpenLogbook } from './HostActionDialogs';

type Kind = 'note' | 'logbook';

const KINDS: { value: Kind; label: string; icon: LucideIcon }[] = [
  { value: 'note', label: 'Note', icon: ACTION_ICONS.note },
  { value: 'logbook', label: 'Logbook entry', icon: ACTION_ICONS.logbook },
];

const FIELD: Record<Kind, { name: string; placeholder: string }> = {
  note: { name: 'Add a note for the team', placeholder: 'Add a note for the team…' },
  logbook: { name: 'What was done', placeholder: 'What was done…' },
};

/**
 * The Journal's add field: a kind, a text and Add. The field grows with its text, which stays one
 * line, for a note too: a logbook entry has one line, and a note of several is written in the dialog
 * of Add note… (`NoteDialog`). A note is written here, checked as the store does. A logbook entry
 * opens its dialog with the text. The field keeps the text until the store has the note or the
 * entry, so Cancel or a refusal leaves it as it was, and then empties unless something else was
 * typed meanwhile.
 */
export function JournalAdd({ host, onLogbook }: { host: string; onLogbook: OpenLogbook }) {
  const { store } = useSource();
  const { user } = useRole();
  const [kind, setKind] = useState<Kind>('note');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const { sending, storeWrite } = useFormWrite(addButton);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() === '') return;
    // Empties the field once the store has `text`, unless it holds something else by then.
    const written = () => setText((now) => (now === text ? '' : now));
    if (kind === 'logbook') {
      onLogbook(text.trim(), written, field);
      return;
    }
    const refused = validateNote(text);
    setError(refused ?? undefined);
    if (refused !== null) return;
    const done = `Note added to ${host}`;
    if (!(await storeWrite(done, () => store.addNote([host], text.trim(), user)))) return;
    written();
    // Back to the field for the next line, not from where the user went.
    if (focusIsLost() || form.current?.contains(document.activeElement)) field.current?.focus();
  };

  return (
    <form ref={form} onSubmit={add} className="flex items-start gap-2">
      <Select
        size="sm"
        aria-label="Kind of line"
        fullWidth={false}
        options={KINDS}
        value={kind}
        onChange={(e) => {
          setKind(e.target.value as Kind);
          setError(undefined);
        }}
      />
      <div className="grow">
        <LineField
          size="sm"
          aria-label={FIELD[kind].name}
          placeholder={FIELD[kind].placeholder}
          value={text}
          error={error}
          ref={field}
          onChange={(value) => {
            setText(value);
            setError(undefined);
          }}
        />
      </div>
      <Button
        ref={addButton}
        type="submit"
        variant="secondary"
        size="sm"
        icon={ACTION_ICONS[kind]}
        disabled={sending}
      >
        Add
      </Button>
    </form>
  );
}
