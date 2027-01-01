import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { keepChoice, OVERVIEW_CHOICE_KEYS } from '../../app/keptChoice';
import { setWindowWidth } from '../../test-window';
import type { PresetId } from '../../components/nodeMapStyle';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { DisplayButton } from './DisplayButton';
import { OverviewChoicesProvider } from './overviewChoices';

beforeEach(() => {
  localStorage.clear();
  setWindowWidth(2560);
});

const button = () => screen.getByRole('button', { name: 'Display' });
const panel = () => screen.getByRole('dialog', { name: 'Display' });
const toggle = (name: string) => within(panel()).getByRole('switch', { name });
const rows = (n: 'Auto' | '5' | '10') =>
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

const LOOKS = ['Bars', 'Rings', 'Mixed', 'Bars compact', 'Rings compact'];
const WORDS =
  'Bars: Under the number. Rings: Beside the number. Mixed: One per question. Bars compact: Lower, no CPU, GPU. Rings compact: Lower, no CPU, GPU.';
const colors = () => within(panel()).getByRole('radiogroup', { name: 'Colored tiles' });
const color = (name: string) => within(colors()).getByRole('radio', { name });
const CPU_GPU = 'CPU and GPU tile';

const picker = () => within(panel()).queryByRole('radiogroup', { name: 'Charts in the tiles' });
const look = (name: string) => within(picker()!).getByRole('radio', { name });
/** What the arrow keys move from: the look that is on. */
const next = () => {
  const from = within(picker()!).getByRole('radio', { checked: true });
  from.focus();
  fireEvent.keyDown(from, { key: 'ArrowRight' });
  return within(picker()!).getByRole('radio', { checked: true });
};

describe('DisplayButton', () => {
  it.each([
    ['colorblind', 'Orange, yellow or blue, by their state'],
    ['contrast', 'Red or orange, by their state'],
    ['shapes', 'A shape, by their state'],
  ] as const)('says how the tiles tell their state with %s', (preset: PresetId, words) => {
    const config = { ...DEFAULT_CONFIG, nodeMapStyle: { preset, states: {} } };
    render(
      <ConfigContext value={{ config, warning: null }}>
        <OverviewChoicesProvider>
          <DisplayButton />
        </OverviewChoicesProvider>
      </ConfigContext>
    );
    fireEvent.click(button());
    expect(colors()).toHaveAccessibleDescription(words);
    for (const name of LOOKS) {
      const drawing = look(name).closest('label, [role=radio]')!.querySelector('svg')!;
      expect(drawing.innerHTML).toMatch(/--color-blue-500|--tile-gray-fine/);
      expect(drawing.innerHTML).not.toContain('--color-green-');
    }
  });

  it('offers the looks, the arrow keys in the order of the cards', () => {
    open();
    expect(look('Bars')).toBeChecked();
    for (const name of [...LOOKS.slice(1), 'Bars']) {
      expect(next()).toHaveAccessibleName(name);
      expect(look(name)).toHaveFocus();
    }
    expect(picker()).toHaveAccessibleDescription(WORDS);
  });

  it('has no CPU and GPU tile in a compact look, and gives its choice back after', () => {
    open();
    for (const isOn of [true, false]) {
      fireEvent.click(look('Rings compact'));
      expect(toggle(CPU_GPU)).toBeDisabled();
      expect(toggle(CPU_GPU)).not.toBeChecked();
      expect(toggle(CPU_GPU)).toHaveAccessibleDescription('Not in a compact look');
      fireEvent.click(look('Bars'));
      expect(toggle(CPU_GPU)).toBeEnabled();
      expect(toggle(CPU_GPU)).toHaveAttribute('aria-checked', `${isOn}`);
      if (isOn) fireEvent.click(toggle(CPU_GPU));
    }
  });

  it('has no looks on a phone, where a compact one takes nothing away', () => {
    setWindowWidth(390);
    keepChoice(OVERVIEW_CHOICE_KEYS.look, 'bars-compact', 'bars');
    open();
    expect(picker()).toBeNull();
    expect(toggle(CPU_GPU)).toBeEnabled();
    expect(toggle(CPU_GPU)).toBeChecked();
  });

  it('opens a dialog with what the site starts with', () => {
    open();
    expect(
      within(colors())
        .getAllByRole('radio')
        .map((r) => r.textContent)
    ).toEqual(['None', 'Alerts', 'All']);
    expect(color('All')).toBeChecked();
    expect(colors()).toHaveAccessibleDescription('Red, orange or green, by their state');
    expect(toggle(CPU_GPU)).toBeChecked();
    expect(toggle(CPU_GPU)).toHaveAccessibleDescription('Load and power has both numbers too');
    expect(rows('Auto')).toBeChecked();
    expect(rows('5')).not.toBeChecked();
    expect(rows('10')).not.toBeChecked();
    expect(
      within(panel()).getByRole('radiogroup', { name: 'Rows in What needs someone' })
    ).toHaveAccessibleDescription('Auto: as many as the window holds, 5 to 10');
    expect(panel()).toHaveTextContent('Kept in this browser, for you alone');
    expect(back()).toBeDisabled();
  });

  it('keeps each choice, and gives them back to the site with the focus still in the panel', () => {
    const first = open();
    fireEvent.click(color('Alerts'));
    fireEvent.click(toggle(CPU_GPU));
    fireEvent.click(rows('5'));
    first.unmount();
    open();
    expect(color('Alerts')).toBeChecked();
    expect(toggle(CPU_GPU)).not.toBeChecked();
    expect(rows('5')).toBeChecked();
    back().focus();
    fireEvent.click(back());
    expect(color('All')).toBeChecked();
    expect(toggle(CPU_GPU)).toBeChecked();
    expect(rows('Auto')).toBeChecked();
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
