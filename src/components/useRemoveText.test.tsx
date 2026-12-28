import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../app/role';
import { formatWhen } from '../app/time';
import { CAN_ALL } from '../data/fixtures/can';
import { DataSourceProvider, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { StoreError, Unconfirmed } from '../store/errors';
import { heldAnswer } from '../test-answer';
import { RemovedText } from './RemovedText';
import { useRemoveText, type RemovableEntry } from './useRemoveText';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

const MINUTE = 60_000;
type RemoveText = DataSource['store']['removeText'];

/** A list of two entries, each with its "…", under a heading that takes the focus or not. */
function List({ initial, withFallback }: { initial: RemovableEntry[]; withFallback: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [entries, setEntries] = useState(initial);
  const { menuOf, dialog } = useRemoveText(withFallback ? heading : undefined);
  return (
    <main>
      <h1>The page</h1>
      <h2 ref={heading}>The list</h2>
      <button onClick={() => setEntries((all) => all.slice(1))}>Next page</button>
      <ul>
        {entries.map((entry) => (
          <li key={entry.id}>
            {entry.text} {menuOf(entry)}
          </li>
        ))}
      </ul>
      {dialog}
    </main>
  );
}

function show({
  role = 'admin',
  write = () => Promise.resolve(),
  withFallback = true,
}: { role?: Role; write?: RemoveText; withFallback?: boolean } = {}) {
  const real = createSimulatorSource();
  const now = real.getSnapshot().now;
  const removeText = vi.fn(write);
  const source: DataSource = { ...real, store: { ...real.store, removeText } };
  const entries: RemovableEntry[] = [
    {
      id: 'n-1',
      kind: 'note',
      text: 'BMC reset,\nits password is Winter26!',
      hosts: ['c017', 'c018'],
      by: 'mlefevre',
      at: now - 20 * MINUTE,
    },
    {
      id: 'l-2',
      kind: 'logbook',
      text: 'Fan replaced',
      hosts: ['c017'],
      by: 'alice',
      at: now - 60 * MINUTE,
    },
  ];
  const tree = (as: Role) => (
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role: as }, CAN_ALL, () => {})}>
        <List initial={entries} withFallback={withFallback} />
      </RoleContext>
    </DataSourceProvider>
  );
  const { rerender } = render(tree(role));
  return {
    removeText,
    become: (as: Role) => rerender(tree(as)),
    /** The time of an entry, as its button's name gives it. */
    time: (i: number) => formatWhen(entries[i]!.at, now, undefined),
  };
}

const more = (name: RegExp) => screen.getByRole('button', { name });
const NOTE = /^More on the note by mlefevre/;
const LOGBOOK = /^More on the logbook entry by alice/;
const openOn = async (name: RegExp) => {
  act(() => more(name).focus());
  fireEvent.click(more(name));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove text…' }));
  return screen.findByRole('dialog');
};
const reason = () => screen.getByRole('textbox', { name: /^Reason/ });
const confirm = () => screen.getByRole('button', { name: 'Remove text' });
const say = (value: string) => fireEvent.change(reason(), { target: { value } });
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

describe('useRemoveText', () => {
  it.each(['viewer', 'operator'] as const)('gives a %s no button', (role) => {
    show({ role });
    expect(screen.queryByRole('button', { name: /^More on/ })).toBeNull();
  });

  it('gives an admin a button named after the entry, with Remove text… alone', async () => {
    const { time } = show();
    expect(more(NOTE)).toHaveAccessibleName(`More on the note by mlefevre, ${time(0)}`);
    expect(more(LOGBOOK)).toHaveAccessibleName(`More on the logbook entry by alice, ${time(1)}`);
    fireEvent.click(more(NOTE));
    await screen.findByRole('menu');
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Remove text…',
    ]);
  });

  it('asks the reason under the text, its author, its whole set and its age', async () => {
    show();
    const dialog = await openOn(NOTE);
    expect(dialog).toHaveAccessibleName('Remove the text of this note');
    const text = within(dialog).getByText(/^BMC reset,/);
    expect(text.textContent).toBe('BMC reset,\nits password is Winter26!');
    expect(text).toHaveClass('whitespace-pre-line');
    expect(dialog).toHaveTextContent('mlefevre on c[017-018], 20 minutes ago');
    expect(reason()).toHaveFocus();
    expect(reason()).toBeRequired();
    expect(reason()).toHaveAccessibleDescription(
      'Operators read it in the journal: do not write the secret again.'
    );
    expect(dialog).toHaveTextContent(
      'The note stays, with its author and its time. You cannot undo this. The backups, the copies made before an upgrade, and an action whose reason repeats it still hold the text: if it is a password, change it.'
    );
  });

  it('names a logbook entry', async () => {
    show();
    const dialog = await openOn(LOGBOOK);
    expect(dialog).toHaveAccessibleName('Remove the text of this logbook entry');
    expect(dialog).toHaveTextContent('The entry stays, with its author and its time.');
  });

  it('takes a reason of one line, 1000 characters at most', async () => {
    const { removeText } = show();
    await openOn(NOTE);
    expect(confirm()).toBeDisabled();
    say('   ');
    expect(confirm()).toBeDisabled();
    // A tab is a control character: a paste can bring one, and no line break in a field of one line.
    say('it held\ta password');
    expect(confirm()).toBeDisabled();
    say('x'.repeat(1001));
    expect(confirm()).toBeDisabled();
    expect(screen.getByText('1001/1000')).toBeInTheDocument();
    fireEvent.submit(reason());
    expect(removeText).not.toHaveBeenCalled();
    say('x'.repeat(1000));
    expect(confirm()).toBeEnabled();
  });

  it('removes the text, says so, closes, and gives the focus to the heading of the list', async () => {
    const { removeText } = show();
    await openOn(NOTE);
    say(' it held a password ');
    fireEvent.click(confirm());
    await closed();
    expect(removeText.mock.calls).toEqual([['n-1', 'it held a password', 'jdoe']]);
    expect(toast.success).toHaveBeenCalledWith('Text removed');
    // Not the "…", still there until the next read, which would take the focus away with it.
    expect(screen.getByRole('heading', { name: 'The list' })).toHaveFocus();
  });

  it("gives the focus to the page's heading when the list names none", async () => {
    show({ withFallback: false });
    await openOn(NOTE);
    say('it held a password');
    fireEvent.click(confirm());
    await closed();
    expect(screen.getByRole('heading', { name: 'The page' })).toHaveFocus();
  });

  it('Cancel gives the focus back to the "…" it was opened on', async () => {
    const { removeText } = show();
    await openOn(LOGBOOK);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await closed();
    expect(more(LOGBOOK)).toHaveFocus();
    expect(removeText).not.toHaveBeenCalled();
  });

  it('stays open with its reason when the store refuses it', async () => {
    show({ write: () => Promise.reject(new StoreError('invalid', 'No.')) });
    await openOn(NOTE);
    say('it held a password');
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Not saved', { description: 'No.' })
    );
    expect(reason()).toHaveValue('it held a password');
    expect(confirm()).toBeEnabled();
  });

  it('closes when someone was faster, and says who', async () => {
    show({ write: () => Promise.reject(new StoreError('conflict', 'Already removed by alice')) });
    await openOn(NOTE);
    say('it held a password');
    fireEvent.click(confirm());
    await closed();
    expect(toast.error).toHaveBeenCalledWith('Not saved', {
      description: 'Already removed by alice',
    });
    expect(screen.getByRole('heading', { name: 'The list' })).toHaveFocus();
  });

  it('takes a removal already made by the user as its own', async () => {
    show({ write: () => Promise.reject(new StoreError('conflict', 'Already removed by jdoe')) });
    await openOn(NOTE);
    say('it held a password');
    fireEvent.click(confirm());
    await closed();
    expect(toast.success).toHaveBeenCalledWith('Text removed');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('stays open on a removal with no clear answer', async () => {
    show({ write: () => Promise.reject(new Unconfirmed(new Error('gone'))) });
    await openOn(NOTE);
    say('it held a password');
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith('Not confirmed', expect.anything())
    );
    expect(reason()).toHaveValue('it held a password');
  });

  it('is read only while it sends, and sends once', async () => {
    const { answer, resolve } = heldAnswer<void>();
    const { removeText } = show({ write: () => answer });
    await openOn(NOTE);
    say('it held a password');
    fireEvent.click(confirm());
    expect(reason()).toHaveAttribute('readonly');
    expect(confirm()).toBeDisabled();
    fireEvent.submit(reason());
    expect(removeText).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
    await closed();
  });

  it('closes, sending nothing, when the user is no longer an admin', async () => {
    const { removeText, become } = show();
    await openOn(NOTE);
    say('it held a password');
    become('operator');
    await closed();
    expect(removeText).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'The list' })).toHaveFocus();
    // Admin again, it does not open by itself.
    become('admin');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the focus when the "…" leaves after a dialog closed while it sent', async () => {
    const { answer, resolve } = heldAnswer<void>();
    show({ write: () => answer });
    await openOn(NOTE);
    say('it held a password');
    fireEvent.click(confirm());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await closed();
    expect(more(NOTE)).toHaveFocus();
    // The next read has the removal.
    fireEvent.click(screen.getByText('Next page'));
    expect(screen.getByRole('heading', { name: 'The list' })).toHaveFocus();
    await act(async () => resolve());
    expect(screen.getByRole('heading', { name: 'The list' })).toHaveFocus();
  });

  it('keeps the focus when someone else removes the text under an open menu', async () => {
    show();
    act(() => more(NOTE).focus());
    fireEvent.click(more(NOTE));
    await screen.findByRole('menuitem', { name: 'Remove text…' });
    fireEvent.click(screen.getByText('Next page'));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(screen.getByRole('heading', { name: 'The list' })).toHaveFocus();
  });

  it('leaves the focus where it is when a "…" that does not have it goes', () => {
    show();
    act(() => more(LOGBOOK).focus());
    fireEvent.click(screen.getByText('Next page'));
    expect(more(LOGBOOK)).toHaveFocus();
  });

  it('keeps the entry it was opened on when the list turns a page', async () => {
    const { removeText } = show();
    const dialog = await openOn(NOTE);
    fireEvent.click(screen.getByText('Next page'));
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(dialog).toHaveTextContent('its password is Winter26!');
    say('it held a password');
    fireEvent.click(confirm());
    await closed();
    expect(removeText).toHaveBeenCalledWith('n-1', 'it held a password', 'jdoe');
  });
});

describe('RemovedText', () => {
  it('says who, when and why, and no reason to a viewer', () => {
    const removed = { by: 'jdoe', at: 1, reason: 'it held a password' };
    const { container, rerender } = render(<RemovedText removed={removed} when="08:59" />);
    expect(container).toHaveTextContent(/^Text removed by jdoe, 08:59: it held a password$/);
    rerender(<RemovedText removed={{ ...removed, reason: null }} when="08:59" />);
    expect(container).toHaveTextContent(/^Text removed by jdoe, 08:59$/);
  });
});
