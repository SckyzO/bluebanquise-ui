import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { wholeDetail } from '../../data/fixtures/hosts';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import type { JournalLine } from '../../data/hostJournal';
import { DataSourceProvider, type Can } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { heldAnswer } from '../../test-answer';
import { JournalAdd } from './JournalAdd';
import { JournalLines } from './JournalLines';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
const HOUR = 3_600_000;

function renderAdd(can: Can = CAN_ALL) {
  const source = { ...createSimulatorSource(), can };
  const addNote = vi.spyOn(source.store, 'addNote');
  const onLogbook = vi.fn();
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, can, () => {})}>
        <JournalAdd host="c017" onLogbook={onLogbook} />
      </RoleContext>
    </DataSourceProvider>
  );
  return { source, addNote, onLogbook };
}

const noteField = () => screen.getByRole('textbox', { name: 'Add a note for the team' });
const logbookField = () => screen.getByRole('textbox', { name: 'What was done' });
const addButton = () => screen.getByRole('button', { name: 'Add' });
const chooseLogbook = () =>
  fireEvent.change(screen.getByRole('combobox', { name: 'Kind of line' }), {
    target: { value: 'logbook' },
  });

describe('JournalAdd', () => {
  it('writes a note, then clears and focuses the field', async () => {
    const { source } = renderAdd();
    fireEvent.change(noteField(), { target: { value: 'swapped the fan' } });
    act(() => addButton().focus());
    await act(async () => void fireEvent.click(addButton()));
    expect(wholeDetail(source.hostDetail('c017')).store.notes[0]).toMatchObject({
      text: 'swapped the fan',
    });
    expect(noteField()).toHaveValue('');
    expect(noteField()).toHaveFocus();
  });

  /** A note sent with Add, which has the focus, to a store that has not answered. */
  const sendHeld = () => {
    const { answer, resolve, reject } = heldAnswer<string>();
    const { addNote } = renderAdd();
    addNote.mockReturnValueOnce(answer);
    fireEvent.change(noteField(), { target: { value: 'swapped the fan' } });
    act(() => addButton().focus());
    fireEvent.click(addButton());
    return { addNote, resolve, reject };
  };

  it('Add is disabled until the store has the note, and the field keeps its text', async () => {
    const { addNote, resolve } = sendHeld();
    expect(addButton()).toBeDisabled();
    expect(addNote).toHaveBeenCalledTimes(1);
    expect(noteField()).toHaveValue('swapped the fan');
    await act(async () => resolve('n-1'));
    expect(addButton()).toBeEnabled();
    expect(noteField()).toHaveValue('');
    expect(noteField()).toHaveFocus();
  });

  it('keeps what was typed while the store was answering', async () => {
    const { resolve } = sendHeld();
    fireEvent.change(noteField(), { target: { value: 'and the PSU' } });
    await act(async () => resolve('n-1'));
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Note added to c017');
    expect(noteField()).toHaveValue('and the PSU');
  });

  it('keeps the text of a note the store refuses, and gives Add the focus it lost', async () => {
    const { reject } = sendHeld();
    // As a browser does with a disabled button; jsdom leaves it the focus.
    act(() => addButton().blur());
    await act(async () => reject(new Error('Unknown host c017.')));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not saved', {
      description: 'Unknown host c017.',
    });
    expect(noteField()).toHaveValue('swapped the fan');
    expect(addButton()).toBeEnabled();
    expect(addButton()).toHaveFocus();
  });

  it('focuses the field once the note is in, when the disabled button lost the focus', async () => {
    const { resolve } = sendHeld();
    act(() => addButton().blur());
    await act(async () => resolve('n-1'));
    expect(noteField()).toHaveFocus();
  });

  it('takes no focus from where the user went while the store was answering', async () => {
    const elsewhere = document.body.appendChild(document.createElement('button'));
    const { resolve } = sendHeld();
    act(() => elsewhere.focus());
    await act(async () => resolve('n-1'));
    expect(noteField()).toHaveValue('');
    expect(elsewhere).toHaveFocus();
    elsewhere.remove();
  });

  it('has no field on a source without a store', () => {
    renderAdd(CAN_NOTHING);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('refuses a note validateNote refuses', () => {
    const { addNote } = renderAdd();
    fireEvent.change(noteField(), { target: { value: 'x'.repeat(1001) } });
    fireEvent.click(addButton());
    expect(screen.getByText('At most 1000 characters: this note has 1001.')).toBeInTheDocument();
    expect(addNote).not.toHaveBeenCalled();
  });

  it('hands the text to the logbook dialog in Logbook entry mode', () => {
    const { onLogbook, addNote } = renderAdd();
    chooseLogbook();
    expect(logbookField()).toHaveAttribute('placeholder', 'What was done…');
    fireEvent.change(logbookField(), { target: { value: ' PSU swapped ' } });
    fireEvent.click(addButton());
    expect(onLogbook).toHaveBeenCalledExactlyOnceWith(
      'PSU swapped',
      expect.any(Function),
      expect.anything()
    );
    expect(addNote).not.toHaveBeenCalled();
  });

  it('keeps the text until the entry is written', () => {
    const { onLogbook } = renderAdd();
    chooseLogbook();
    fireEvent.change(logbookField(), { target: { value: 'PSU swapped' } });
    fireEvent.click(addButton());
    expect(logbookField()).toHaveValue('PSU swapped');
    const onAdded = onLogbook.mock.calls[0]![1] as () => void;
    act(() => onAdded());
    expect(logbookField()).toHaveValue('');
  });

  it('keeps what was typed since the logbook dialog opened', () => {
    const { onLogbook } = renderAdd();
    chooseLogbook();
    fireEvent.change(logbookField(), { target: { value: 'PSU swapped' } });
    fireEvent.click(addButton());
    fireEvent.change(logbookField(), { target: { value: 'fan swapped' } });
    const onAdded = onLogbook.mock.calls[0]![1] as () => void;
    act(() => onAdded());
    expect(logbookField()).toHaveValue('fan swapped');
  });

  it('keeps the text and clears the error when the kind changes', () => {
    renderAdd();
    fireEvent.change(noteField(), { target: { value: 'x'.repeat(1001) } });
    fireEvent.click(addButton());
    chooseLogbook();
    expect(screen.queryByText(/At most 1000/)).not.toBeInTheDocument();
    expect(logbookField()).toHaveValue('x'.repeat(1001));
  });

  it('does nothing on an empty field', () => {
    const { addNote, onLogbook } = renderAdd();
    fireEvent.change(noteField(), { target: { value: '  ' } });
    fireEvent.click(addButton());
    chooseLogbook();
    fireEvent.click(addButton());
    expect(addNote).not.toHaveBeenCalled();
    expect(onLogbook).not.toHaveBeenCalled();
  });
});

describe('JournalLines', () => {
  const lines: JournalLine[] = [
    {
      id: 'note:1',
      source: 'note',
      text: 'rack swap',
      by: 'jdoe',
      at: NOW - HOUR,
      set: 'c[017-018]',
      stored: { id: '1', hosts: ['c017', 'c018'], removed: null },
    },
    {
      id: 'logbook:1',
      source: 'logbook',
      text: 'PSU replaced',
      by: 'mlefevre',
      at: NOW - 2 * HOUR,
      set: null,
      stored: { id: '1', hosts: ['c017'], removed: null },
      entry: { part: 'PSU', serial: null, ticket: 'RMA-1' },
    },
    {
      id: 'event:1',
      source: 'alertmanager',
      text: 'Error: Failed: ssh_check_dmesg_errors',
      by: null,
      at: NOW - 3 * HOUR,
      set: null,
      stored: null,
    },
  ];

  function show(role: Role, shown = lines) {
    render(
      <DataSourceProvider source={createSimulatorSource()}>
        <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, () => {})}>
          <JournalLines label="Journal of c017" lines={shown} now={NOW} />
        </RoleContext>
      </DataSourceProvider>
    );
    return within(screen.getByRole('list', { name: 'Journal of c017' })).getAllByRole('listitem');
  }

  /** The note and the logbook entry, their text removed. */
  const removedLines = (reason: string | null) =>
    lines.map((line) =>
      line.stored === null
        ? line
        : {
            ...line,
            text: '',
            stored: { ...line.stored, removed: { by: 'alice', at: NOW - 60_000, reason } },
          }
    );

  it('gives an admin a "…" on each note and logbook line, and none on an event', () => {
    const items = show('admin');
    expect(
      within(items[0]!).getByRole('button', { name: /^More on the note by jdoe, / })
    ).toBeEnabled();
    expect(
      within(items[1]!).getByRole('button', { name: /^More on the logbook entry by mlef/ })
    ).toBeEnabled();
    expect(within(items[2]!).queryByRole('button')).toBeNull();
  });

  it('gives an operator none', () => {
    show('operator');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says who removed a text, and keeps the author, the nodes and the fields', () => {
    const items = show('admin', removedLines('it held a password'));
    const words = 'Text removed by alice, 1 minute ago: it held a password';
    expect(items[0]).toHaveTextContent(words);
    expect(within(items[0]!).getByText('jdoe on c[017-018]')).toBeInTheDocument();
    expect(items[1]).toHaveTextContent(words);
    expect(within(items[1]!).getByText('mlefevre · part PSU · ticket RMA-1')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says no reason to a viewer', () => {
    const items = show('viewer', removedLines(null));
    expect(within(items[0]!).getByText(/^Text removed by alice/)).toHaveTextContent(
      /^Text removed by alice, 1 minute ago$/
    );
  });

  it('removes the text of the line, of every node of the note', async () => {
    const items = show('admin');
    fireEvent.click(within(items[0]!).getByRole('button'));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove text…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove the text of this note' });
    expect(dialog).toHaveTextContent('rack swap');
    expect(dialog).toHaveTextContent('jdoe on c[017-018]');
  });

  it('draws each line', () => {
    show('operator');
    const items = within(screen.getByRole('list', { name: 'Journal of c017' })).getAllByRole(
      'listitem'
    );
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('NOTE');
    expect(items[0]).toHaveTextContent('rack swap');
    // The author, then ` on <set>`, under the text; the time apart from both.
    expect(within(items[0]!).getByText('jdoe on c[017-018]')).toBeInTheDocument();
    expect(within(items[0]!).getByText('1 hour ago')).toBeInTheDocument();
    expect(items[1]).toHaveTextContent('LOGBOOK');
    expect(within(items[1]!).getByText('mlefevre · part PSU · ticket RMA-1')).toBeInTheDocument();
    expect(items[1]).not.toHaveTextContent('serial');
    expect(items[2]).toHaveTextContent('ALERTS');
    expect(
      within(items[2]!).getByText('Error: Failed: ssh_check_dmesg_errors')
    ).toBeInTheDocument();
    expect(within(items[2]!).getByText('3 hours ago')).toBeInTheDocument();
    expect(items[2]).not.toHaveTextContent(' on ');
  });
});
