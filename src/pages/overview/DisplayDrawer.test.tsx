import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../../app/role';
import { keepChoice, OVERVIEW_CHOICE_KEYS } from '../../app/keptChoice';
import type { PresetId } from '../../components/nodeMapStyle';
import { WIDGET_INFO } from '../../components/widgetLines';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { setWindowWidth } from '../../test-window';
import { makeSnapshot } from '../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../operations/fixtures/source';
import { DisplayButton } from './DisplayButton';
import { DisplayDrawer } from './DisplayDrawer';
import { OverviewChoicesProvider, useOverviewChoices } from './overviewChoices';
import { placeOf } from './widgets/registry';

// jsdom has none.
const scrolled = vi.fn<(this: Element, options: ScrollIntoViewOptions) => void>();
Element.prototype.scrollIntoView = scrolled as never;

beforeEach(() => {
  localStorage.clear();
  setWindowWidth(2560);
  scrolled.mockClear();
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
const back = () => press("Back to the site's choice");

/** The button and the drawer as on the page, with the lines that the page has, in text. */
function Page() {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const { widgets, map } = useOverviewChoices();
  return (
    <>
      <DisplayButton ref={ref} isOpen={isOpen} onClick={() => setIsOpen((was) => !was)} />
      <output data-testid="page">
        {[map ? 'map' : 'no map', ...widgets.map((line) => line.join(' '))].join(' | ')}
      </output>
      <p id={placeOf('load')} />
      <p id={placeOf('happened')} />
      <p id={placeOf('queue')} />
      <p id={placeOf('map')} />
      {isOpen && <DisplayDrawer onClose={() => setIsOpen(false)} returnFocus={ref} />}
    </>
  );
}
function open(role: Role = 'operator', preset: PresetId = 'bluebanquise') {
  const config = { ...DEFAULT_CONFIG, nodeMapStyle: { preset, states: {} } };
  const page = render(
    <ConfigContext value={{ config, warning: null }}>
      <OverviewChoicesProvider>
        <Page />
      </OverviewChoicesProvider>
    </ConfigContext>,
    { wrapper: nowWrapper(fakeSource(makeSnapshot()).source, role) }
  );
  button().focus();
  fireEvent.click(button());
  return page;
}
const onPage = () => screen.getByTestId('page').textContent;
const said = () => within(panel()).getByRole('status').textContent;
/** A click with the focus on it, as a mouse or a key does. */
const click = (name: string) => {
  press(name).focus();
  fireEvent.click(press(name));
};
/** The ids that the page has scrolled to. */
const wentTo = () => scrolled.mock.contexts.map((el) => el.id);
const PARTS = [
  ...['What needs someone', 'Cluster map'],
  ...Object.values(WIDGET_INFO).map(({ title }) => title),
];
/** The widgets of each frame of the drawer, by its title. */
const frames = () =>
  within(panel())
    .getAllByRole('region')
    .map((frame) => [
      within(frame).getByRole('heading').textContent,
      ...PARTS.filter((name) => within(frame).queryByText(name)),
    ]);
const FIRST_LINE = ['Line 1, always first', 'What needs someone', 'Cluster map'];
/** What an operator may add to the page at the start: no host here has a rack. */
const OFF = ['Slurm queue', 'Maintenances', 'My nodes', 'Storage'];
/** And a viewer, who takes no node. */
const OFF_VIEWER = OFF.filter((title) => title !== 'My nodes');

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
    open('operator', preset);
    expect(colors()).toHaveAccessibleDescription(words);
    for (const name of LOOKS) {
      const drawing = look(name).closest('label, [role=radio]')!.querySelector('svg')!;
      expect(drawing.innerHTML).toMatch(/--color-blue-500|--tile-gray-fine/);
    }
    // The drawings of the widgets too.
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
    expect(said()).toBe("Back to the site's choice");
  });
});

describe('the drawer', () => {
  it('starts on its title, and gives the focus back to the button', async () => {
    for (const close of [
      () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' }),
      () => click('Done'),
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

  it('has the lines of the page, then what is not on it', () => {
    open();
    expect(frames()).toEqual([
      FIRST_LINE,
      ['Line 2', 'Load and power', 'What happened'],
      ['Not on the page', ...OFF],
    ]);
    expect(within(panel()).getByText('Always here')).toBeVisible();
    expect(press('Move line 2 up')).toBeDisabled();
    expect(press('Move line 2 down')).toBeDisabled();
  });

  it('hides the map, and shows it again', () => {
    open();
    fireEvent.click(toggle('Cluster map'));
    expect(onPage()).toBe('no map | load happened');
    expect(toggle('Cluster map')).not.toBeChecked();
    fireEvent.click(toggle('Cluster map'));
    expect(onPage()).toBe('map | load happened');
    expect(back()).toBeDisabled();
    expect(wentTo()).toEqual(['overview-map', 'overview-map']);
  });

  it('moves a widget, with the focus, the words and the page', () => {
    open();
    click('Move Load and power down');
    expect(onPage()).toBe('map | happened load');
    expect(said()).toBe('Load and power: line 2, place 2 of 2');
    expect(press('Move Load and power down')).toHaveFocus();
    click('Move Load and power down');
    expect(onPage()).toBe('map | happened | load');
    expect(said()).toBe('Load and power: line 3, place 1 of 1');
    // At the end of its way, the other arrow has the focus.
    expect(press('Move Load and power down')).toBeDisabled();
    expect(press('Move Load and power up')).toHaveFocus();
    expect(wentTo()).toEqual(['overview-load', 'overview-load']);
    click('Move Load and power up');
    click('Move Load and power up');
    expect(onPage()).toBe('map | load happened');
    expect(back()).toBeDisabled();
  });

  it('says the same words again as new ones', () => {
    open();
    const words = () => within(panel()).getByRole('status').firstElementChild;
    fireEvent.click(toggle('Cluster map'));
    click("Back to the site's choice");
    const first = words();
    fireEvent.click(toggle('Cluster map'));
    click("Back to the site's choice");
    expect(words()).toHaveTextContent("Back to the site's choice");
    expect(words()).not.toBe(first);
  });

  it('says that Load and power has the CPUs and the GPUs while it is on the page', () => {
    open();
    expect(toggle(CPU_GPU)).toHaveAccessibleDescription('Load and power has both numbers too');
    click('Take Load and power off the page');
    expect(toggle(CPU_GPU)).not.toHaveAccessibleDescription();
  });

  it('moves a whole line', () => {
    keepChoice(
      OVERVIEW_CHOICE_KEYS.widgets,
      '[["load"],["happened"]]',
      JSON.stringify([['load', 'happened']])
    );
    open();
    click('Move line 2 down');
    expect(onPage()).toBe('map | happened | load');
    expect(said()).toBe('Line 2 is now line 3');
    expect(press('Move line 3 up')).toHaveFocus();
    expect(wentTo()).toEqual(['overview-load']);
  });

  it('takes widgets off, and adds them again on an empty page', () => {
    open();
    click('Take Load and power off the page');
    expect(onPage()).toBe('map | happened');
    expect(said()).toBe('Load and power: not on the page');
    expect(press('Add Load and power')).toHaveFocus();
    expect(frames().slice(1)).toEqual([
      ['Line 2', 'What happened'],
      ['Not on the page', 'Load and power', ...OFF],
    ]);
    click('Take What happened off the page');
    expect(onPage()).toBe('map');
    expect(frames().slice(1)).toEqual([
      ['Not on the page', 'Load and power', 'What happened', ...OFF],
    ]);

    // Alone on the page, it has nowhere to go: the focus is on its cross.
    click('Add Load and power');
    expect(onPage()).toBe('map | load');
    expect(press('Take Load and power off the page')).toHaveFocus();
    // Never beside "Load and power", which it would squeeze.
    click('Add What happened');
    expect(onPage()).toBe('map | load | happened');
    expect(said()).toBe('What happened: line 3, place 1 of 1');
    expect(press('Move What happened up')).toHaveFocus();
    expect(wentTo()).toEqual(['overview-happened', 'overview-load', 'overview-happened']);

    click("Back to the site's choice");
    expect(onPage()).toBe('map | load happened');
  });

  it('neither shows nor loses a widget that the role does not have', () => {
    const viewer = open('viewer');
    expect(frames()).toEqual([
      FIRST_LINE,
      ['Line 2', 'Load and power'],
      ['Not on the page', ...OFF_VIEWER],
    ]);
    click('Take Load and power off the page');
    expect(onPage()).toBe('map | happened');
    expect(frames().slice(1)).toEqual([['Not on the page', 'Load and power', ...OFF_VIEWER]]);
    click('Add Load and power');
    expect(onPage()).toBe('map | load | happened');
    viewer.unmount();
    open();
    expect(frames().slice(1)).toEqual([
      ['Line 2', 'Load and power'],
      ['Line 3', 'What happened'],
      ['Not on the page', ...OFF],
    ]);
  });

  it('has nothing more to add once all is on the page', () => {
    open();
    for (const name of OFF) click(`Add ${name}`);
    expect(onPage()).toBe('map | load happened | queue plans mine storage');
    expect(frames().at(-1)).toEqual(['Line 3', ...OFF]);
  });

  it('offers the forms of a widget in the place of its words, once it is on the page', () => {
    open();
    const forms = () =>
      within(panel()).queryByRole('radiogroup', { name: 'Slurm queue, its form' });
    const form = (name: string) => within(forms()!).getByRole('radio', { name });
    expect(within(panel()).getByText('Why jobs wait')).toBeVisible();
    expect(forms()).toBeNull();
    click('Add Slurm queue');
    expect(within(panel()).queryByText('Why jobs wait')).toBeNull();
    expect(
      within(forms()!)
        .getAllByRole('radio')
        .map((one) => one.textContent)
    ).toEqual(['Partitions', 'Reasons']);
    expect(form('Partitions')).toBeChecked();
    scrolled.mockClear();
    fireEvent.click(form('Reasons'));
    expect(form('Reasons')).toBeChecked();
    expect(wentTo()).toEqual(['overview-queue']);

    // It stays when the widget goes, and comes back with it.
    click('Take Slurm queue off the page');
    click('Add Slurm queue');
    expect(form('Reasons')).toBeChecked();
    click("Back to the site's choice");
    click('Add Slurm queue');
    expect(form('Partitions')).toBeChecked();
  });

  it('scrolls at once with reduced motion', () => {
    open();
    fireEvent.click(toggle('Cluster map'));
    expect(scrolled.mock.lastCall![0]).toEqual({ block: 'nearest', behavior: 'smooth' });
    document.documentElement.dataset.motion = 'reduced';
    fireEvent.click(toggle('Cluster map'));
    delete document.documentElement.dataset.motion;
    expect(scrolled.mock.lastCall![0]).toEqual({ block: 'nearest', behavior: 'instant' });
  });
});
