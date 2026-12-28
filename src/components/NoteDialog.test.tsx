import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef, useState, type ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue } from '../app/role';
import { CAN_ALL } from '../data/fixtures/can';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { heldAnswer } from '../test-answer';
import { NoteDialog } from './NoteDialog';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

/** The dialog, on a store that takes every note, or that answers as `write` does. */
function renderDialog(
  props: Partial<ComponentProps<typeof NoteDialog>> = {},
  user = 'jdoe',
  write: DataSource['store']['addNote'] = () => Promise.resolve('n-1')
) {
  const addNote = vi.fn(write);
  const onClose = vi.fn();
  const real = createSimulatorSource();
  const source = { ...real, store: { ...real.store, addNote } } as DataSource;
  const { unmount } = render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user, role: 'operator' }, CAN_ALL, () => {})}>
        <NoteDialog onClose={onClose} {...props} />
      </RoleContext>
    </DataSourceProvider>
  );
  return { addNote, onClose, unmount };
}

const nodes = () => screen.getByLabelText('Nodes');
const note = () => screen.getByLabelText(/^Note/);
const confirm = () => screen.getByRole('button', { name: 'Add note' });
const type = (n: string, t: string) => {
  fireEvent.change(nodes(), { target: { value: n } });
  fireEvent.change(note(), { target: { value: t } });
};

describe('NoteDialog', () => {
  it('adds one note on c[001-004] and says so in a toast', async () => {
    const { addNote, onClose } = renderDialog();
    type('c[001-004]', ' rack swap ');
    fireEvent.click(confirm());
    expect(addNote).toHaveBeenCalledTimes(1);
    expect(addNote).toHaveBeenCalledWith(['c001', 'c002', 'c003', 'c004'], 'rack swap', 'jdoe');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith('Note added to 4 nodes (c[001-004])');
  });

  it("writes the note as the session's user", async () => {
    const { addNote, onClose } = renderDialog({}, 'alice');
    type('c001', 'rack swap');
    fireEvent.click(confirm());
    expect(addNote).toHaveBeenCalledWith(['c001'], 'rack swap', 'alice');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('stays open with its button disabled until the store has the note, then closes', async () => {
    const { answer, resolve } = heldAnswer<string>();
    const { addNote, onClose } = renderDialog({}, 'jdoe', () => answer);
    type('c001', 'rack swap');
    fireEvent.click(confirm());
    expect(confirm()).toBeDisabled();
    // Enter in a field sends no second note.
    fireEvent.submit(note());
    fireEvent.keyDown(note(), { key: 'Enter' });
    expect(addNote).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    await act(async () => resolve('n-1'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Note added to c001');
  });

  it('keeps the text when the store refuses it, and the focus the disabled button lost', async () => {
    const { answer, reject } = heldAnswer<string>();
    const { onClose } = renderDialog({}, 'jdoe', () => answer);
    type('c001', 'rack swap');
    act(() => confirm().focus());
    fireEvent.click(confirm());
    // As a browser does with a disabled button; jsdom leaves it the focus.
    act(() => confirm().blur());
    expect(document.body).toHaveFocus();
    await act(async () => reject(new Error('Unknown host c001.')));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not saved', {
      description: 'Unknown host c001.',
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(note()).toHaveValue('rack swap');
    expect(confirm()).toBeEnabled();
    expect(confirm()).toHaveFocus();
  });

  it('leaves the focus where the user went while the store was refusing', async () => {
    const { answer, reject } = heldAnswer<string>();
    renderDialog({}, 'jdoe', () => answer);
    type('c001', 'rack swap');
    fireEvent.click(confirm());
    act(() => nodes().focus());
    await act(async () => reject(new Error('Unknown host c001.')));
    expect(nodes()).toHaveFocus();
  });

  it('holds its fields while it sends, and gives them back with their text on a refusal', async () => {
    const { answer, reject } = heldAnswer<string>();
    renderDialog({}, 'jdoe', () => answer);
    type('c001', 'rack swap');
    act(() => nodes().focus());
    // Enter in the field.
    fireEvent.submit(nodes());
    for (const held of [nodes(), note()]) {
      expect(held).toHaveAttribute('readonly');
      // Not disabled: a browser would take the focus from it.
      expect(held).toBeEnabled();
    }
    expect(nodes()).toHaveFocus();
    expect(nodes()).toHaveValue('c001');
    expect(note()).toHaveValue('rack swap');
    await act(async () => reject(new Error('Unknown host c001.')));
    expect(nodes()).not.toHaveAttribute('readonly');
    expect(note()).not.toHaveAttribute('readonly');
    expect(nodes()).toHaveFocus();
    expect(nodes()).toHaveValue('c001');
    expect(note()).toHaveValue('rack swap');
  });

  it('Cancel closes it at once while the store has not answered, and the toast still comes', async () => {
    const { answer, resolve } = heldAnswer<string>();
    const { onClose, unmount } = renderDialog({}, 'jdoe', () => answer);
    type('c001', 'rack swap');
    fireEvent.click(confirm());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    // As its opener does on onClose.
    unmount();
    await act(async () => resolve('n-1'));
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Note added to c001');
    expect(onClose).toHaveBeenCalledTimes(1);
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

  it('Enter sends the note and its lines, Shift+Enter adds a line', async () => {
    const { addNote, onClose } = renderDialog();
    type('c001', 'one\ntwo');
    // Not prevented: the browser adds the line.
    expect(fireEvent.keyDown(note(), { key: 'Enter', shiftKey: true })).toBe(true);
    // The Enter that ends an input method's word, as Chromium and as Safari send it.
    expect(fireEvent.keyDown(note(), { key: 'Enter', isComposing: true })).toBe(true);
    expect(fireEvent.keyDown(note(), { key: 'Enter', keyCode: 229 })).toBe(true);
    expect(addNote).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(note(), { key: 'Enter' })).toBe(false);
    expect(addNote).toHaveBeenCalledExactlyOnceWith(['c001'], 'one\ntwo', 'jdoe');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('on a touch screen, Enter adds a line, and the button or Ctrl+Enter sends', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    try {
      const { addNote, onClose } = renderDialog();
      type('c001', 'one');
      expect(fireEvent.keyDown(note(), { key: 'Enter' })).toBe(true);
      expect(addNote).not.toHaveBeenCalled();
      fireEvent.keyDown(note(), { key: 'Enter', ctrlKey: true });
      expect(addNote).toHaveBeenCalledOnce();
      await waitFor(() => expect(onClose).toHaveBeenCalled());
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('refuses a tab and 1001 characters, and Enter sends neither', () => {
    const { addNote } = renderDialog();
    type('c001', 'one\ttwo');
    expect(screen.getByText('No control character (tab, escape…) in a note.')).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    fireEvent.keyDown(note(), { key: 'Enter' });
    type('c001', 'x'.repeat(1001));
    expect(screen.getByText('At most 1000 characters: this note has 1001.')).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    fireEvent.click(confirm());
    fireEvent.keyDown(note(), { key: 'Enter' });
    // A set that is no node set, with a note that is fine.
    type('zz999', 'fan swapped');
    fireEvent.keyDown(note(), { key: 'Enter' });
    expect(addNote).not.toHaveBeenCalled();
  });

  it('on fixed nodes, asks the note alone, with the focus in it, and adds it there', async () => {
    const { addNote, onClose } = renderDialog({ hosts: ['c301', 'c302'] });
    expect(screen.getByRole('dialog', { name: 'Add a note to 2 nodes' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Nodes' })).toHaveTextContent(/^c\[301-302\]$/);
    expect(screen.queryByRole('textbox', { name: 'Nodes' })).not.toBeInTheDocument();
    expect(note()).toHaveFocus();
    expect(confirm()).toBeDisabled();
    fireEvent.change(note(), { target: { value: 'fan swap' } });
    fireEvent.click(confirm());
    expect(addNote).toHaveBeenCalledExactlyOnceWith(['c301', 'c302'], 'fan swap', 'jdoe');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith('Note added to 2 nodes (c[301-302])');
  });

  it('on one fixed node, names it in the title and nowhere else', () => {
    renderDialog({ hosts: ['c301'] });
    expect(screen.getByRole('dialog', { name: 'Add a note to c301' })).toBeInTheDocument();
    expect(screen.getAllByText(/c301/)).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Nodes' })).not.toBeInTheDocument();
  });

  it('gives the focus back where it is told', () => {
    function Opener() {
      const [open, setOpen] = useState(true);
      const back = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button ref={back}>Actions</button>
          {open && (
            <NoteDialog hosts={['c301']} returnFocus={back} onClose={() => setOpen(false)} />
          )}
        </>
      );
    }
    render(
      <DataSourceProvider source={createSimulatorSource()}>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
          <Opener />
        </RoleContext>
      </DataSourceProvider>
    );
    expect(note()).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions' })).toHaveFocus();
  });
});
