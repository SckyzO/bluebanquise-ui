import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { wholeDetail } from '../../data/fixtures/hosts';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { heldAnswer } from '../../test-answer';
import { LogbookDialog } from './LogbookDialog';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

/** The dialog for c017, the store's logbook write spied on, or replaced by `write`. */
function renderDialog(
  write?: DataSource['store']['addLogbookEntry'],
  extra: { initialText?: string; onAdded?: () => void } = {}
) {
  const real = createSimulatorSource();
  const addLogbookEntry = vi.fn(write ?? real.store.addLogbookEntry);
  const source = { ...real, store: { ...real.store, addLogbookEntry } } as DataSource;
  const onClose = vi.fn();
  const { unmount } = render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
        <LogbookDialog host="c017" onClose={onClose} {...extra} />
      </RoleContext>
    </DataSourceProvider>
  );
  const dialog = within(screen.getByRole('dialog', { name: 'Add a logbook entry for c017' }));
  const field = (name: RegExp) => dialog.getByRole('textbox', { name });
  const type = (name: RegExp, value: string) =>
    fireEvent.change(field(name), { target: { value } });
  const add = () => dialog.getByRole('button', { name: 'Add entry' });
  return { source: real, addLogbookEntry, onClose, dialog, field, type, add, unmount };
}

describe('LogbookDialog', () => {
  it('requires What was done, takes the three optional fields, and toasts "Logbook entry added to c017"', async () => {
    const { source, addLogbookEntry, onClose, field, type, add } = renderDialog();
    // It opens on the field it requires.
    expect(field(/^What was done/)).toHaveFocus();
    expect(field(/^What was done/)).toBeRequired();
    for (const optional of [/^Part/, /^Serial/, /^Ticket or RMA/]) {
      expect(field(optional)).not.toBeRequired();
    }
    expect(add()).toBeDisabled();
    // The optional fields alone are not an entry; an empty field shows no error yet.
    type(/^Part/, '32 GB DDR5 RDIMM');
    expect(add()).toBeDisabled();
    expect(screen.queryByText(/required/)).toBeNull();

    type(/^What was done/, '  DIMM B2 replaced  ');
    type(/^Serial/, 'S2B2C211');
    type(/^Ticket or RMA/, '   ');
    expect(add()).toBeEnabled();
    fireEvent.click(add());

    expect(addLogbookEntry).toHaveBeenCalledExactlyOnceWith(
      'c017',
      { text: 'DIMM B2 replaced', part: '32 GB DDR5 RDIMM', serial: 'S2B2C211', ticket: null },
      'jdoe'
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith('Logbook entry added to c017');
    expect(wholeDetail(source.hostDetail('c017')).store.logbook[0]).toMatchObject({
      text: 'DIMM B2 replaced',
      part: '32 GB DDR5 RDIMM',
      serial: 'S2B2C211',
      ticket: null,
      by: 'jdoe',
    });
  });

  it('takes a long text on several lines, which Enter sends and a paste keeps on one', async () => {
    const { addLogbookEntry, field, type } = renderDialog();
    const text = field(/^What was done/);
    expect(text.tagName).toBe('TEXTAREA');
    type(/^What was done/, 'DIMM B2 replaced\nmemtest clean');
    expect(text).toHaveValue('DIMM B2 replaced memtest clean');
    fireEvent.keyDown(text, { key: 'Enter', isComposing: true });
    expect(addLogbookEntry).not.toHaveBeenCalled();
    fireEvent.keyDown(text, { key: 'Enter' });
    await waitFor(() => expect(addLogbookEntry).toHaveBeenCalledOnce());
    expect(addLogbookEntry.mock.calls[0]![1].text).toBe('DIMM B2 replaced memtest clean');
  });

  it('Enter in an empty entry sends nothing', () => {
    const { addLogbookEntry, field, type } = renderDialog();
    // The browser would say it in a bubble of its own, and take the focus from Part.
    const refused = vi.fn();
    field(/^What was done/).addEventListener('invalid', refused);
    type(/^Part/, 'PSU');
    fireEvent.keyDown(field(/^Part/), { key: 'Enter' });
    expect(refused).not.toHaveBeenCalled();
    expect(addLogbookEntry).not.toHaveBeenCalled();
  });

  it('shows a refused field in the dialog and sends nothing', () => {
    const { addLogbookEntry, onClose, field, type, add } = renderDialog();
    type(/^What was done/, 'DIMM B2 replaced');
    type(/^Part/, 'x'.repeat(101));
    // The message names its field, under it, and the field says so to a screen reader.
    expect(field(/^Part/)).toHaveAccessibleDescription(
      'At most 100 characters: this part has 101.'
    );
    expect(add()).toBeDisabled();
    fireEvent.click(add());
    expect(addLogbookEntry).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Each field names itself.
    type(/^Part/, '');
    type(/^Serial/, 'a\u0009b');
    expect(field(/^Serial/)).toHaveAccessibleDescription(
      'No control character (tab, escape…) in a serial.'
    );
    type(/^Serial/, '');
    type(/^Ticket or RMA/, 'x'.repeat(101));
    expect(field(/^Ticket or RMA/)).toHaveAccessibleDescription(
      'At most 100 characters: this ticket has 101.'
    );
    type(/^Ticket or RMA/, '');
    type(/^What was done/, 'x'.repeat(1001));
    expect(field(/^What was done/)).toHaveAccessibleDescription(
      'At most 1000 characters: this entry has 1001.'
    );
    expect(add()).toBeDisabled();
    expect(addLogbookEntry).not.toHaveBeenCalled();
  });

  it('counts the characters of each field against its limit', () => {
    const { dialog, type } = renderDialog();
    expect(dialog.getByText('0/1000')).toBeInTheDocument();
    expect(dialog.getAllByText('0/100')).toHaveLength(3);
    type(/^Serial/, '  S2B2C211 ');
    expect(dialog.getByText('8/100')).toBeInTheDocument();
  });

  it('stays open with its button disabled until the store has the entry, then closes', async () => {
    const { answer, resolve } = heldAnswer<string>();
    const { addLogbookEntry, onClose, type, add } = renderDialog(() => answer);
    type(/^What was done/, 'DIMM B2 replaced');
    fireEvent.click(add());
    expect(add()).toBeDisabled();
    expect(addLogbookEntry).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => resolve('l-1'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open with its text when the store refuses the entry: the toast says why', async () => {
    const onAdded = vi.fn();
    const { answer, reject } = heldAnswer<string>();
    const { onClose, field, type, add } = renderDialog(() => answer, { onAdded });
    type(/^What was done/, 'DIMM B2 replaced');
    act(() => add().focus());
    fireEvent.click(add());
    // As a browser does with a disabled button; jsdom leaves it the focus.
    act(() => add().blur());
    await act(async () => reject(new Error('Unknown host c017.')));
    expect(toast.error).toHaveBeenCalledWith('Not saved', { description: 'Unknown host c017.' });
    expect(onClose).not.toHaveBeenCalled();
    expect(onAdded).not.toHaveBeenCalled();
    expect(field(/^What was done/)).toHaveValue('DIMM B2 replaced');
    expect(add()).toBeEnabled();
    expect(add()).toHaveFocus();
  });

  it('holds its fields while it sends, and gives them back with their text on a refusal', async () => {
    const { answer, reject } = heldAnswer<string>();
    const { field, type } = renderDialog(() => answer);
    const typed = [
      [/^What was done/, 'DIMM B2 replaced'],
      [/^Part/, '32 GB DDR5 RDIMM'],
      [/^Serial/, 'S2B2C211'],
      [/^Ticket or RMA/, 'RMA-7'],
    ] as const;
    for (const [name, value] of typed) type(name, value);
    act(() => field(/^Serial/).focus());
    // Enter in the field.
    fireEvent.submit(field(/^Serial/));
    for (const [name, value] of typed) {
      expect(field(name)).toHaveAttribute('readonly');
      // Not disabled: a browser would take the focus from it.
      expect(field(name)).toBeEnabled();
      expect(field(name)).toHaveValue(value);
    }
    expect(field(/^Serial/)).toHaveFocus();
    await act(async () => reject(new Error('Unknown host c017.')));
    for (const [name, value] of typed) {
      expect(field(name)).not.toHaveAttribute('readonly');
      expect(field(name)).toHaveValue(value);
    }
    expect(field(/^Serial/)).toHaveFocus();
  });

  it('Cancel closes it at once while the store has not answered, and the toast still comes', async () => {
    const onAdded = vi.fn();
    const { answer, resolve } = heldAnswer<string>();
    const { onClose, dialog, type, add, unmount } = renderDialog(() => answer, { onAdded });
    type(/^What was done/, 'DIMM B2 replaced');
    fireEvent.click(add());
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    // As its opener does on onClose.
    unmount();
    await act(async () => resolve('l-1'));
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Logbook entry added to c017');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('Cancel closes it and sends nothing', () => {
    const { addLogbookEntry, onClose, dialog, type } = renderDialog();
    type(/^What was done/, 'DIMM B2 replaced');
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(addLogbookEntry).not.toHaveBeenCalled();
  });

  it('fills What was done with initialText', () => {
    const { field, add } = renderDialog(undefined, { initialText: 'PSU swapped' });
    expect(field(/^What was done/)).toHaveValue('PSU swapped');
    expect(add()).toBeEnabled();
  });

  it('puts the first focus on Part when What was done is already filled in', () => {
    const { field } = renderDialog(undefined, { initialText: 'PSU swapped' });
    expect(field(/^Part/)).toHaveFocus();
  });

  it('calls onAdded on Add, and not on Cancel', async () => {
    const onAdded = vi.fn();
    const first = renderDialog(undefined, { initialText: 'PSU swapped', onAdded });
    fireEvent.click(first.dialog.getByRole('button', { name: 'Cancel' }));
    expect(onAdded).not.toHaveBeenCalled();
    fireEvent.click(first.add());
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
  });

  it('calls onAdded once the store has the entry, then onClose', async () => {
    const onAdded = vi.fn();
    // Called only once the dialog is rendered, when `source` below is set.
    const newest = () => wholeDetail(source.hostDetail('c017')).store.logbook[0]?.text;
    const { source, onClose, add } = renderDialog(undefined, {
      initialText: 'PSU swapped',
      onAdded: () => onAdded(newest()),
    });
    expect(newest()).not.toBe('PSU swapped');
    fireEvent.click(add());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onAdded).toHaveBeenCalledExactlyOnceWith('PSU swapped');
    expect(onAdded).toHaveBeenCalledBefore(onClose);
  });
});
