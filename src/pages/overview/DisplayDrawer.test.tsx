import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SlidersHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { keepChoice, OVERVIEW_CHOICE_KEYS } from '../../app/keptChoice';
import type { PresetId } from '../../components/nodeMapStyle';
import type { WidgetLines } from '../../components/widgetLines';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { setWindowWidth } from '../../test-window';
import { makeSnapshot } from '../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../operations/fixtures/source';
import { DisplayDrawer } from './DisplayDrawer';
import { DrawerButton } from './DrawerButton';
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
const press = (name: string) => within(panel()).getByRole('button', { name });
const back = () => press("Back to the site's look");

/** The button and the drawer as on the page. */
function Page() {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <DrawerButton
        ref={ref}
        icon={SlidersHorizontal}
        isOpen={isOpen}
        onClick={() => setIsOpen((was) => !was)}
      >
        Display
      </DrawerButton>
      {isOpen && <DisplayDrawer onClose={() => setIsOpen(false)} returnFocus={ref} />}
    </>
  );
}
function open({
  preset = 'bluebanquise',
  widgets = DEFAULT_CONFIG.overview.widgets,
}: { preset?: PresetId; widgets?: WidgetLines } = {}) {
  const config = {
    ...DEFAULT_CONFIG,
    nodeMapStyle: { preset, states: {} },
    overview: { ...DEFAULT_CONFIG.overview, widgets },
  };
  const page = render(
    <ConfigContext value={{ config, warning: null }}>
      <OverviewChoicesProvider>
        <Page />
      </OverviewChoicesProvider>
    </ConfigContext>,
    { wrapper: nowWrapper(fakeSource(makeSnapshot()).source) }
  );
  button().focus();
  fireEvent.click(button());
  return page;
}
const said = () => within(panel()).getByRole('status').textContent;

const LOOKS = ['Bars', 'Rings', 'Mixed', 'Bars compact', 'Rings compact'];
const WORDS = [
  ...['Under the number', 'Beside the number', 'One per question'],
  ...['Lower, no CPU, GPU', 'Lower, no CPU, GPU'],
];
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

describe('the look of the page', () => {
  it.each([
    ['colorblind', 'Orange, yellow or blue, by their state'],
    ['contrast', 'Red or orange, by their state'],
    ['shapes', 'A shape, by their state'],
  ] as const)('says how the tiles tell their state with %s', (preset, words) => {
    open({ preset });
    expect(colors()).toHaveAccessibleDescription(words);
    for (const name of LOOKS) {
      const drawing = look(name).closest('label, [role=radio]')!.querySelector('svg')!;
      expect(drawing.innerHTML).toMatch(/--color-blue-500|--tile-gray-fine/);
    }
    expect(panel().innerHTML).not.toContain('--color-green-');
  });

  it('offers the looks, the arrow keys in the order of the cards', () => {
    open();
    expect(look('Bars')).toBeChecked();
    for (const name of [...LOOKS.slice(1), 'Bars']) {
      expect(next()).toHaveAccessibleName(name);
      expect(look(name)).toHaveFocus();
    }
    for (const [i, name] of LOOKS.entries()) {
      expect(look(name)).toHaveAccessibleDescription(WORDS[i]);
    }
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

  it('starts with what the site has', () => {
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
    expect(panel()).toHaveAccessibleDescription(
      'The page changes as you choose. Kept in this browser, for you alone.'
    );
    expect(back()).toBeDisabled();
  });

  it('keeps each choice, and gives them back to the site with the focus on the title', () => {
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
    expect(within(panel()).getByRole('heading', { name: 'Display' })).toHaveFocus();
    expect(said()).toBe("Back to the site's look");
  });
});

describe('the drawer', () => {
  it('starts on its title, and gives the focus back to the button', async () => {
    for (const close of [
      () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' }),
      () => fireEvent.click(press('Done')),
    ]) {
      const { unmount } = open();
      expect(button()).toHaveAttribute('aria-expanded', 'true');
      expect(within(panel()).getByRole('heading', { name: 'Display' })).toHaveFocus();
      // The page behind stays in use.
      expect(panel()).not.toHaveAttribute('aria-modal');
      close();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(button()).toHaveFocus();
      expect(button()).toHaveAttribute('aria-expanded', 'false');
      unmount();
    }
  });

  it('covers the page of a phone', () => {
    setWindowWidth(390);
    open();
    expect(panel()).toHaveAttribute('aria-modal', 'true');
  });

  it.each([
    [[['load']], 'Load and power has both numbers too'],
    [[['happened', 'allocated']], 'Load has both numbers too'],
    [[['allocated'], ['load']], 'Load and power has both numbers too'],
    [[['power']], ''],
  ] as const)('says which widget has the CPUs and the GPUs too: %j', (widgets, words) => {
    open({ widgets });
    expect(toggle(CPU_GPU)).toHaveAccessibleDescription(words);
  });

  it('leaves the widgets kept as they are, which have a drawer of their own', () => {
    const { widgets } = DEFAULT_CONFIG.overview;
    keepChoice(OVERVIEW_CHOICE_KEYS.widgets, '[["happened"]]', JSON.stringify(widgets));
    open();
    expect(within(panel()).queryByText('What happened')).toBeNull();
    expect(back()).toBeDisabled();
    fireEvent.click(rows('5'));
    fireEvent.click(back());
    expect(localStorage.getItem(OVERVIEW_CHOICE_KEYS.widgets)).toContain('happened');
  });
});
