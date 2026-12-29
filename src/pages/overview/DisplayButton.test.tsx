import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { setWindowWidth } from '../../test-window';
import { DisplayButton } from './DisplayButton';
import { OverviewChoicesProvider } from './overviewChoices';

beforeEach(() => {
  localStorage.clear();
  setWindowWidth(2560);
});

const button = () => screen.getByRole('button', { name: 'Display' });
const panel = () => screen.getByRole('dialog', { name: 'Display' });
const toggle = (name: string) => within(panel()).getByRole('switch', { name });
const rows = (n: '5' | '10') =>
  within(within(panel()).getByRole('radiogroup', { name: 'Rows in What needs someone' })).getByRole(
    'radio',
    { name: n }
  );
const back = () => within(panel()).getByRole('button', { name: "Back to the site's choice" });

function open() {
  const page = render(
    <OverviewChoicesProvider>
      <DisplayButton />
    </OverviewChoicesProvider>
  );
  button().focus();
  fireEvent.click(button());
  return page;
}

const RED = 'Color the Firing alerts tile';
const CPU_GPU = 'CPU and GPU tile';

describe('DisplayButton', () => {
  it('opens a dialog with what the site starts with', () => {
    open();
    expect(toggle(RED)).not.toBeChecked();
    expect(toggle(RED)).toHaveAccessibleDescription('Red when a critical alert fires');
    expect(toggle(CPU_GPU)).toBeChecked();
    expect(toggle(CPU_GPU)).toHaveAccessibleDescription('Load and power has both numbers too');
    expect(rows('10')).toBeChecked();
    expect(
      within(panel()).getByRole('radiogroup', { name: 'Rows in What needs someone' })
    ).toHaveAccessibleDescription('5 brings the map and the charts up');
    expect(panel()).toHaveTextContent('Kept in this browser, for you alone');
    expect(back()).toBeDisabled();
  });

  it('keeps each choice, and gives them back to the site with the focus still in the panel', () => {
    const first = open();
    fireEvent.click(toggle(RED));
    fireEvent.click(toggle(CPU_GPU));
    fireEvent.click(rows('5'));
    first.unmount();
    open();
    expect(toggle(RED)).toBeChecked();
    expect(toggle(CPU_GPU)).not.toBeChecked();
    expect(rows('5')).toBeChecked();
    back().focus();
    fireEvent.click(back());
    expect(toggle(RED)).not.toBeChecked();
    expect(toggle(CPU_GPU)).toBeChecked();
    expect(rows('10')).toBeChecked();
    expect(back()).toBeDisabled();
    expect(panel()).toHaveFocus();
  });

  it('closes on Escape, with the focus on the button', async () => {
    open();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(button()).toHaveFocus();
  });
});
