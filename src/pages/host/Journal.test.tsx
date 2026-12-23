import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import type { JournalLine } from '../../data/hostJournal';
import { DataSourceProvider, type Can } from '../../data/source';
import { createSimulatorSource } from '../../sim';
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
  it('writes a note, then clears and focuses the field', () => {
    const { source } = renderAdd();
    fireEvent.change(noteField(), { target: { value: 'swapped the fan' } });
    fireEvent.click(addButton());
    expect(source.hostDetail('c017')!.store.notes[0]).toMatchObject({ text: 'swapped the fan' });
    expect(noteField()).toHaveValue('');
    expect(noteField()).toHaveFocus();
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
    },
    {
      id: 'logbook:1',
      source: 'logbook',
      text: 'PSU replaced',
      by: 'mlefevre',
      at: NOW - 2 * HOUR,
      set: null,
      entry: { part: 'PSU', serial: null, ticket: 'RMA-1' },
    },
    {
      id: 'event:1',
      source: 'alertmanager',
      text: 'Error: Failed: ssh_check_dmesg_errors',
      by: null,
      at: NOW - 3 * HOUR,
      set: null,
    },
  ];

  it('draws each line', () => {
    render(<JournalLines host="c017" lines={lines} now={NOW} />);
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
