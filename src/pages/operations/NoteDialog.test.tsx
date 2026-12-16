import { toast } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext } from '../../app/role';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { NoteDialog } from './NoteDialog';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

function renderDialog() {
  const addNote = vi.fn(() => 'n-1');
  const onClose = vi.fn();
  const real = createSimulatorSource();
  const source = { ...real, store: { ...real.store, addNote } } as DataSource;
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={{ role: 'operator', setRole: () => {}, canAct: true }}>
        <NoteDialog onClose={onClose} />
      </RoleContext>
    </DataSourceProvider>
  );
  return { addNote, onClose };
}

const nodes = () => screen.getByLabelText('Nodes');
const note = () => screen.getByLabelText(/^Note/);
const confirm = () => screen.getByRole('button', { name: 'Add note' });
const type = (n: string, t: string) => {
  fireEvent.change(nodes(), { target: { value: n } });
  fireEvent.change(note(), { target: { value: t } });
};

describe('NoteDialog', () => {
  it('adds one note on c[001-004] and toasts "Note added to c[001-004]"', () => {
    const { addNote, onClose } = renderDialog();
    type('c[001-004]', ' rack swap ');
    fireEvent.click(confirm());
    expect(addNote).toHaveBeenCalledTimes(1);
    expect(addNote).toHaveBeenCalledWith(['c001', 'c002', 'c003', 'c004'], 'rack swap', 'jdoe');
    expect(toast.success).toHaveBeenCalledWith('Note added to c[001-004]');
    expect(onClose).toHaveBeenCalled();
  });

  it('refuses an unknown node or a set that does not parse, and writes nothing', () => {
    const { addNote } = renderDialog();
    type('zz999', 'hello');
    expect(screen.getByText(/zz999/)).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    fireEvent.click(confirm());
    type('c[001-', 'hello');
    expect(confirm()).toBeDisabled();
    fireEvent.click(confirm());
    expect(addNote).not.toHaveBeenCalled();
  });

  it('refuses a second line and 1001 characters', () => {
    const { addNote } = renderDialog();
    type('c001', 'one\ntwo');
    expect(screen.getByText(/One line only/)).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    type('c001', 'x'.repeat(1001));
    expect(screen.getByText('At most 1000 characters: this note has 1001.')).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    fireEvent.click(confirm());
    expect(addNote).not.toHaveBeenCalled();
  });
});
