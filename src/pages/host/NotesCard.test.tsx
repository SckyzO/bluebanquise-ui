import { toast } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext } from '../../app/role';
import type { HostNote } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { NotesCard } from './NotesCard';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
const HOUR = 3_600_000;

// Newest first, as the store gives them: note 1 is the newest.
const notes = (n: number): HostNote[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `n-${n - i}`,
    text: `note ${n - i}`,
    by: i % 2 === 0 ? 'jdoe' : 'mlefevre',
    at: NOW - (i + 1) * HOUR,
  }));

function renderCard(list: HostNote[], addNote = vi.fn(() => 'n-99')) {
  const real = createSimulatorSource();
  const source = { ...real, store: { ...real.store, addNote } } as DataSource;
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
        <NotesCard host="c017" notes={list} now={NOW} />
      </RoleContext>
    </DataSourceProvider>
  );
  return { addNote };
}

const field = () => screen.getByRole('textbox', { name: /Add a note for the team/ });

describe('NotesCard', () => {
  it('shows the newest five, oldest of them first, each with its author and time', () => {
    renderCard(notes(8));
    const items = within(screen.getByRole('list', { name: 'Notes' })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining('note 4'),
      expect.stringContaining('note 5'),
      expect.stringContaining('note 6'),
      expect.stringContaining('note 7'),
      expect.stringContaining('note 8'),
    ]);
    expect(items[4]).toHaveTextContent('jdoe, 1 hour ago');
    expect(items[3]).toHaveTextContent('mlefevre, 2 hours ago');
  });

  it('Show all 12 lists the rest in place', () => {
    renderCard(notes(12));
    const button = screen.getByRole('button', { name: 'Show all 12' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    expect(
      within(screen.getByRole('list', { name: 'Notes' })).getAllByRole('listitem')
    ).toHaveLength(12);
    expect(screen.getByRole('button', { name: 'Show all 12' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('has no Show all button for five notes or fewer', () => {
    renderCard(notes(5));
    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument();
  });

  it('adds on Enter and on Add, clears the field, keeps the focus in it, and toasts "Note added to c017"', () => {
    const { addNote } = renderCard([]);
    field().focus();
    fireEvent.change(field(), { target: { value: ' first ' } });
    fireEvent.submit(field().closest('form')!);
    expect(addNote).toHaveBeenLastCalledWith('c017', 'first', 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Note added to c017');
    expect(field()).toHaveValue('');
    expect(field()).toHaveFocus();
    fireEvent.change(field(), { target: { value: 'second' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(addNote).toHaveBeenLastCalledWith('c017', 'second', 'jdoe');
    expect(addNote).toHaveBeenCalledTimes(2);
    expect(field()).toHaveFocus();
  });

  it('shows a refused note under the field and sends nothing', () => {
    const { addNote } = renderCard([]);
    fireEvent.change(field(), { target: { value: 'x'.repeat(1001) } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('At most 1000 characters: this note has 1001.')).toBeInTheDocument();
    expect(addNote).not.toHaveBeenCalled();
    expect(field()).toHaveValue('x'.repeat(1001));
  });

  it('sends nothing for a blank field and shows no error', () => {
    const { addNote } = renderCard([]);
    fireEvent.change(field(), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(addNote).not.toHaveBeenCalled();
    expect(screen.queryByText(/reason is required/i)).not.toBeInTheDocument();
  });

  it('says "No note yet" with its sentence', () => {
    renderCard([]);
    expect(screen.getByText('No note yet')).toBeInTheDocument();
    // A compact empty state, like the Actions and Alerts cards, above the form.
    const empty = screen.getByText('No note yet').closest('[class*="py-"]')!;
    const form = field().closest('form')!;
    expect(empty.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      screen.getByText('Notes are for the team: what you tried, what you wait for.')
    ).toBeInTheDocument();
  });

  it('the Demo badge says where the notes live', async () => {
    renderCard([]);
    const badge = screen.getByText('Demo');
    fireEvent.focus(badge.closest('[tabindex="0"]')!);
    expect(
      await screen.findByText(
        'Kept in this tab until reload. BBUI keeps notes in its own database in phase 2, shared by the team.'
      )
    ).toBeInTheDocument();
  });
});
