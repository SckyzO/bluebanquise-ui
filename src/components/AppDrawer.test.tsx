import { Button } from '@sckyzo/cosmos-react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { expect, it, vi } from 'vitest';
import { setWindowWidth } from '../test-window';
import { AppDrawer, DrawerSlot } from './AppDrawer';
import type { DrawerWidth } from './drawerWidths';

const drawer = () => screen.getByRole('dialog');
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

/** Two rows that open the drawer of their own, and what the drawer reads while it is there. */
function Page({ reads, hasForm }: { reads?: (row: string) => () => void; hasForm?: boolean }) {
  const [row, setRow] = useState<string | null>(null);
  return (
    <>
      <h1>Page</h1>
      {['One', 'Two'].map((name) => (
        <button key={name} type="button" onClick={() => setRow(name)}>
          {name}
        </button>
      ))}
      <DrawerSlot of={row}>
        {(name) => (
          <AppDrawer
            title={`Row ${name}`}
            subject={name}
            hasForm={hasForm}
            onClose={() => setRow(null)}
          >
            <Content row={name} reads={reads} />
          </AppDrawer>
        )}
      </DrawerSlot>
    </>
  );
}
function Content({ row, reads }: { row: string; reads?: (row: string) => () => void }) {
  useEffect(() => reads?.(row), [row, reads]);
  return <input aria-label="Field" />;
}
const openRow = (name: string) => {
  const row = screen.getByRole('button', { name });
  row.focus();
  fireEvent.click(row);
  return row;
};

it.each<[number, DrawerWidth, string]>([
  [639, 'read', 'w-full'],
  [1280, 'read', 'w-[28rem]'],
  [1920, 'work', 'w-[45rem]'],
  [2399, 'wide', 'w-[64rem]'],
  [2400, 'read', 'w-[32.5rem]'],
  [2400, 'work', 'w-[49rem]'],
  [2560, 'wide', 'w-[80rem]'],
])('in a window of %i px, a drawer to %s is %s', (window, width, wanted) => {
  setWindowWidth(window);
  render(
    <AppDrawer title="Title" width={width} onClose={() => {}}>
      Text
    </AppDrawer>
  );
  expect(drawer()).toHaveClass(wanted);
});

it('veils the page for a form, and on a phone', () => {
  setWindowWidth(1920);
  const { rerender } = render(<Page />);
  openRow('One');
  expect(drawer()).not.toHaveAttribute('aria-modal');
  rerender(<Page hasForm />);
  expect(drawer()).toHaveAttribute('aria-modal', 'true');
  rerender(<Page />);
  setWindowWidth(390);
  rerender(<Page />);
  expect(drawer()).toHaveAttribute('aria-modal', 'true');
});

it('starts at the top when another row takes its place', () => {
  render(<Page />);
  openRow('One');
  const scroller = () => screen.getByLabelText('Field').closest<HTMLElement>('.overflow-y-auto')!;
  scroller().scrollTop = 50;
  openRow('Two');
  expect(scroller().scrollTop).toBe(0);
});

it('has a foot only when there is something to press, its way back first', () => {
  const onReset = vi.fn();
  const { rerender } = render(
    <AppDrawer title="Title" onClose={() => {}}>
      Text
    </AppDrawer>
  );
  const names = () =>
    within(drawer())
      .getAllByRole('button')
      .map((button) => button.textContent || button.getAttribute('aria-label'));
  expect(names()).toEqual(['Close drawer']);
  rerender(
    <AppDrawer
      title="Title"
      onClose={() => {}}
      reset={{ isOn: false, onReset }}
      actions={<Button>Do it</Button>}
    >
      Text
    </AppDrawer>
  );
  expect(names()).toEqual(['Close drawer', 'Reset', 'Do it']);
  expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
});

it('starts on its title, and gives the focus back to the row that opened it last', async () => {
  render(<Page />);
  openRow('One');
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Row One' })).toHaveFocus());
  const two = openRow('Two');
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Row Two' })).toHaveFocus());
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(two).toHaveFocus());
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('reads nothing once it is closed, and opens again on an empty form', () => {
  const stop = vi.fn();
  const reads = vi.fn(() => stop);
  render(<Page reads={reads} />);
  expect(reads).not.toHaveBeenCalled();
  openRow('One');
  const field = () => screen.getByRole('textbox', { name: 'Field' });
  fireEvent.change(field(), { target: { value: 'typed' } });
  press('Close drawer');
  expect(stop).toHaveBeenCalledOnce();
  openRow('One');
  expect(field()).toHaveValue('');
});
