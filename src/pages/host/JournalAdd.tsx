import { Button, Input, Select } from '@sckyzo/cosmos-react';
import { useRef, useState, type FormEvent } from 'react';
import { useRole } from '../../app/role';
import { useStoreWrite } from '../../components/useStoreWrite';
import { useSource } from '../../data/source';
import { validateNote } from '../../data/validate';
import type { OpenLogbook } from './HostActionDialogs';

type Kind = 'note' | 'logbook';

const KINDS: { value: Kind; label: string }[] = [
  { value: 'note', label: 'Note' },
  { value: 'logbook', label: 'Logbook entry' },
];

const FIELD: Record<Kind, { name: string; placeholder: string }> = {
  note: { name: 'Add a note for the team', placeholder: 'Add a note for the team…' },
  logbook: { name: 'What was done', placeholder: 'What was done…' },
};

/**
 * The Journal's add field: a kind, a line of text and Add. A note is written here, checked as a
 * reason is. A logbook entry opens its dialog with the text, which the field keeps until the
 * store has the entry: Cancel leaves it as it was. Nothing without a store.
 */
export function JournalAdd({ host, onLogbook }: { host: string; onLogbook: OpenLogbook }) {
  const { store, can } = useSource();
  const storeWrite = useStoreWrite();
  const { user } = useRole();
  const [kind, setKind] = useState<Kind>('note');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const field = useRef<HTMLInputElement>(null);

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() === '') return;
    if (kind === 'logbook') {
      onLogbook(text.trim(), () => setText(''), field);
      return;
    }
    const refused = validateNote(text);
    setError(refused ?? undefined);
    if (refused !== null) return;
    if (storeWrite(`Note added to ${host}`, () => store.addNote([host], text.trim(), user))) {
      setText('');
      field.current?.focus();
    }
  };

  if (!can.store) return null;
  return (
    <form onSubmit={add} className="flex items-start gap-2">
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
        <Input
          size="sm"
          aria-label={FIELD[kind].name}
          placeholder={FIELD[kind].placeholder}
          value={text}
          error={error}
          ref={field}
          onChange={(e) => {
            setText(e.target.value);
            setError(undefined);
          }}
        />
      </div>
      <Button type="submit" variant="secondary" size="sm">
        Add
      </Button>
    </form>
  );
}
