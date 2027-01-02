import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Plus, SlidersHorizontal } from 'lucide-react';
import { useRef, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { keepChoice, OVERVIEW_CHOICE_KEYS } from '../../app/keptChoice';
import type { Role } from '../../app/role';
import type { PresetId } from '../../components/nodeMapStyle';
import { WIDGET_INFO } from '../../components/widgetLines';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { setWindowWidth } from '../../test-window';
import { makeSnapshot, NOW } from '../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../operations/fixtures/source';
import { DisplayDrawer } from './DisplayDrawer';
import { DrawerButton } from './DrawerButton';
import { OverviewChoicesProvider, useOverviewChoices } from './overviewChoices';
import { placeOf } from './widgets/registry';
import { WidgetsDrawer } from './WidgetsDrawer';

// jsdom has none.
const scrolled = vi.fn<(this: Element, options: ScrollIntoViewOptions) => void>();
Element.prototype.scrollIntoView = scrolled as never;

beforeEach(() => {
  localStorage.clear();
  setWindowWidth(2560);
  scrolled.mockClear();
});

const button = () => screen.getByRole('button', { name: 'Add widget' });
const panel = () => screen.getByRole('dialog', { name: 'Widgets' });
const press = (name: string) => within(panel()).getByRole('button', { name });
const RESET = 'Reset';
/** What the drawer says once it is pressed. */
const IS_RESET = "Back to the site's widgets";
const mapToggle = () => within(panel()).getByRole('switch', { name: 'Cluster map' });

/** The buttons and the drawers as on the page, with the lines that the page has, in text. */
function Page() {
  const [opened, setOpened] = useState<'widgets' | 'display' | null>(null);
  const adds = useRef<HTMLButtonElement>(null);
  const displays = useRef<HTMLButtonElement>(null);
  const { widgets, map } = useOverviewChoices();
  const buttonOf = (drawer: 'widgets' | 'display') => ({
    isOpen: opened === drawer,
    onClick: () => setOpened((was) => (was === drawer ? null : drawer)),
  });
  const close = () => setOpened(null);
  return (
    <>
      <DrawerButton ref={adds} icon={Plus} {...buttonOf('widgets')}>
        Add widget
      </DrawerButton>
      <DrawerButton ref={displays} icon={SlidersHorizontal} {...buttonOf('display')}>
        Display
      </DrawerButton>
      <output data-testid="page">
        {[map ? 'map' : 'no map', ...widgets.map((line) => line.join(' '))].join(' | ')}
      </output>
      {(['allocated', 'power', 'load', 'happened', 'queue', 'map'] as const).map((part) => (
        <p key={part} id={placeOf(part)} />
      ))}
      {opened === 'widgets' && <WidgetsDrawer onClose={close} returnFocus={adds} />}
      {opened === 'display' && <DisplayDrawer onClose={close} returnFocus={displays} />}
    </>
  );
}

/** A cluster whose Slurm pack is not there. */
function withoutSlurm() {
  const { sources } = makeSnapshot();
  const failure = {
    kind: 'absent',
    message: 'HTTP 404',
    since: NOW,
    count: 2,
    refusedLogin: false,
  } as const;
  return makeSnapshot({
    sources: { ...sources, slurm: { ...sources.slurm, asOf: 0, failure } },
  });
}

function open({
  role = 'operator',
  preset = 'bluebanquise',
  hasSlurm = true,
}: { role?: Role; preset?: PresetId; hasSlurm?: boolean } = {}) {
  const config = { ...DEFAULT_CONFIG, nodeMapStyle: { preset, states: {} } };
  const snapshot = hasSlurm ? makeSnapshot() : withoutSlurm();
  const page = render(
    <ConfigContext value={{ config, warning: null }}>
      <OverviewChoicesProvider>
        <Page />
      </OverviewChoicesProvider>
    </ConfigContext>,
    { wrapper: nowWrapper(fakeSource(snapshot).source, role) }
  );
  button().focus();
  fireEvent.click(button());
  return page;
}
/** The page starts with these lines, chosen in this browser. */
const startWith = (...lines: string[][]) =>
  keepChoice(
    OVERVIEW_CHOICE_KEYS.widgets,
    JSON.stringify(lines),
    JSON.stringify(DEFAULT_CONFIG.overview.widgets)
  );

const onPage = () => screen.getByTestId('page').textContent;
const said = () => within(panel()).getByRole('status').textContent;
/** A click with the focus on it, as a mouse or a key does. */
const click = (name: string) => {
  press(name).focus();
  fireEvent.click(press(name));
};
/** The parts that the page has scrolled to. */
const wentTo = () => scrolled.mock.contexts.map((el) => el.id).filter((id) => id !== '');

const PARTS = [
  ...['What needs someone', 'Cluster map'],
  ...Object.values(WIDGET_INFO).map(({ title }) => title),
];
/** The widgets of each line of the drawer, by its title. */
const frames = () =>
  within(panel())
    .getAllByRole('region')
    .map((frame) => [
      within(frame).getByRole('heading').textContent,
      ...PARTS.filter((name) => within(frame).queryByText(name)),
    ]);
const FIRST_LINE = ['Line 1, always first', 'What needs someone', 'Cluster map'];

/** What can be added, each with its words, then where it is or its button. */
const listed = (name = 'Add') =>
  within(within(panel()).getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((item) => {
      const [title, words] = [...item.querySelectorAll('p')].map((p) => p.textContent);
      const isThere = within(item).queryByRole('button', { name: `Add ${title}` }) === null;
      return [title, words, isThere ? item.lastElementChild!.textContent : 'Add'];
    });
const titles = (name?: string) => listed(name).map(([title]) => title);
const ALL = ['Load', 'Power', 'Load and power', 'What happened'];
/** No host here has a rack. */
const MORE = ['Slurm queue', 'Maintenances', 'My nodes', 'Storage'];

const openMenu = (title: string) => click(`Where to add ${title}`);
const choices = () => screen.getAllByRole('menuitem').map((item) => item.textContent);
const choose = (name: RegExp) => fireEvent.click(screen.getByRole('menuitem', { name }));

describe('the drawer of the widgets', () => {
  it('starts on its title, and gives the focus back to the button', async () => {
    for (const close of [
      () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' }),
      () => click('Close drawer'),
    ]) {
      const { unmount } = open();
      expect(button()).toHaveAttribute('aria-expanded', 'true');
      expect(within(panel()).getByRole('heading', { name: 'Widgets' })).toHaveFocus();
      // The page behind stays in use.
      expect(panel()).not.toHaveAttribute('aria-modal');
      close();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(button()).toHaveFocus();
      expect(button()).toHaveAttribute('aria-expanded', 'false');
      unmount();
    }
  });

  it('gives its place to the other drawer, which has the focus', async () => {
    open();
    const display = screen.getByRole('button', { name: 'Display' });
    display.focus();
    fireEvent.click(display);
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
    const other = screen.getByRole('dialog', { name: 'Display' });
    await waitFor(() =>
      expect(within(other).getByRole('heading', { name: 'Display' })).toHaveFocus()
    );
    fireEvent.click(within(other).getByRole('button', { name: 'Close drawer' }));
    await waitFor(() => expect(display).toHaveFocus());
  });

  it('has the list beside the lines of the page, each with the places it has left', () => {
    open();
    expect(listed().map(([title, , at]) => [title, at])).toEqual([
      ['Load', 'Add'],
      ['Power', 'Add'],
      ['Load and power', 'Line 2'],
      ['What happened', 'Line 2'],
      ...MORE.map((title) => [title, 'Add']),
    ]);
    expect(frames()).toEqual([
      FIRST_LINE,
      ['Line 2, 1 place left', 'Load and power', 'What happened'],
    ]);
    expect(within(panel()).getByText('Always here')).toBeVisible();
    expect(press('Move line 2 up')).toBeDisabled();
    expect(press('Move line 2 down')).toBeDisabled();
    expect(press(RESET)).toBeDisabled();
  });

  it.each(['colorblind', 'contrast', 'shapes'] as const)(
    'draws the widgets without green with %s',
    (preset) => {
      open({ preset });
      expect(panel().innerHTML).not.toContain('--color-green-');
    }
  );

  it('warns of the halves of Load and power, and lets both stay', () => {
    open();
    const wordsOf = (title: string) => listed().find(([one]) => one === title)![1];
    expect(wordsOf('Load')).toBe('Also in Load and power');
    expect(wordsOf('Power')).toBe('Also in Load and power');
    click('Add Load');
    expect(onPage()).toBe('map | load happened allocated');
    click('Take Load and power off the page');
    expect(wordsOf('Load')).toBe('CPU and GPU, in %');
    expect(wordsOf('Load and power')).toBe('The two in one');
    click('Add Power');
    expect(wordsOf('Load and power')).toBe('Load and Power are there');
  });

  it('hides the map, and shows it again', () => {
    open();
    fireEvent.click(mapToggle());
    expect(onPage()).toBe('no map | load happened');
    expect(mapToggle()).not.toBeChecked();
    fireEvent.click(mapToggle());
    expect(onPage()).toBe('map | load happened');
    expect(press(RESET)).toBeDisabled();
    expect(wentTo()).toEqual(['overview-map', 'overview-map']);
  });

  it('scrolls at once with reduced motion', () => {
    open();
    fireEvent.click(mapToggle());
    expect(scrolled.mock.lastCall![0]).toEqual({ block: 'nearest', behavior: 'smooth' });
    document.documentElement.dataset.motion = 'reduced';
    fireEvent.click(mapToggle());
    delete document.documentElement.dataset.motion;
    expect(scrolled.mock.lastCall![0]).toEqual({ block: 'nearest', behavior: 'instant' });
  });

  it('neither shows nor loses a widget that the role does not have', () => {
    const viewer = open({ role: 'viewer' });
    expect(frames()).toEqual([FIRST_LINE, ['Line 2, 2 places left', 'Load and power']]);
    expect(titles()).toEqual([
      ...ALL.slice(0, 3),
      // Nobody takes a node as a viewer.
      ...MORE.filter((title) => title !== 'My nodes'),
    ]);
    click('Take Load and power off the page');
    expect(onPage()).toBe('map | happened');
    expect(frames()).toEqual([FIRST_LINE]);
    click('Add Load and power');
    expect(onPage()).toBe('map | load | happened');
    viewer.unmount();
    open();
    expect(frames().slice(1)).toEqual([
      ['Line 2, 2 places left', 'Load and power'],
      ['Line 3, 3 places left', 'What happened'],
    ]);
  });

  it('gives the widgets back to the site, and not the look', () => {
    keepChoice(OVERVIEW_CHOICE_KEYS.look, 'rings', 'bars');
    startWith(['storage']);
    open();
    fireEvent.click(mapToggle());
    click(RESET);
    expect(onPage()).toBe('map | load happened');
    expect(press(RESET)).toBeDisabled();
    expect(within(panel()).getByRole('heading', { name: 'Widgets' })).toHaveFocus();
    expect(said()).toBe(IS_RESET);
    expect(localStorage.getItem(OVERVIEW_CHOICE_KEYS.look)).toContain('rings');
  });

  it('says the same words again as new ones', () => {
    open();
    const words = () => within(panel()).getByRole('status').firstElementChild;
    fireEvent.click(mapToggle());
    click(RESET);
    const first = words();
    fireEvent.click(mapToggle());
    click(RESET);
    expect(words()).toHaveTextContent(IS_RESET);
    expect(words()).not.toBe(first);
  });
});

describe('adding a widget', () => {
  it('puts it after the others, beside Load and power when a place is free', () => {
    open();
    click('Add Slurm queue');
    expect(onPage()).toBe('map | load happened queue');
    expect(said()).toBe('Slurm queue: line 2, place 3 of 3');
    expect(frames().at(-1)![0]).toBe('Line 2, full');
    expect(press('Move Slurm queue up')).toHaveFocus();
    expect(wentTo()).toEqual(['overview-queue']);
    click('Add Storage');
    expect(onPage()).toBe('map | load happened queue | storage');
    expect(said()).toBe('Storage: line 3, place 1 of 1');
  });

  it('asks where with the arrow: at the end of the last line', () => {
    open();
    openMenu('Slurm queue');
    expect(choices()).toEqual([
      'At the end of line 2After What happened',
      'On a new lineLine 3, at the bottom of the page',
    ]);
    choose(/At the end of line 2/);
    expect(onPage()).toBe('map | load happened queue');
    expect(press('Move Slurm queue up')).toHaveFocus();
  });

  it('asks where with the arrow: on a new line', async () => {
    open();
    openMenu('Slurm queue');
    choose(/On a new line/);
    expect(onPage()).toBe('map | load happened | queue');
    expect(said()).toBe('Slurm queue: line 3, place 1 of 1');
    expect(screen.queryByRole('menu')).toBeNull();
    // The button of the menu is gone: a late focus on it would leave none.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(press('Move Slurm queue up')).toHaveFocus();
  });

  it('has no place at the end of a line that is full', () => {
    startWith(['load', 'happened', 'queue']);
    open();
    openMenu('Storage');
    const full = screen.getByRole('menuitem', { name: /At the end of line 2/ });
    expect(full).toBeDisabled();
    expect(full).toHaveTextContent('Line 2 has no room left');
    fireEvent.click(full);
    expect(onPage()).toBe('map | load happened queue');
  });

  it('has a new line alone to offer on a page without a widget', () => {
    startWith();
    open();
    openMenu('Load');
    expect(choices()).toEqual(['On a new lineLine 2, at the bottom of the page']);
    choose(/On a new line/);
    expect(onPage()).toBe('map | allocated');
    // Alone on the page, it has nowhere to go: the focus is on its cross.
    expect(press('Take Load off the page')).toHaveFocus();
  });

  it('has nothing more to add once all is on the page', () => {
    open();
    for (const name of ['Load', 'Power', ...MORE]) click(`Add ${name}`);
    expect(onPage()).toBe('map | load happened allocated | power queue plans mine | storage');
    expect(listed().every(([, , at]) => /^Line \d$/.test(at!))).toBe(true);
    expect(within(panel()).queryByRole('button', { name: /^Add|^Where/ })).toBeNull();
  });

  it('offers the forms of a widget once it is on the page', () => {
    open();
    const forms = () =>
      within(panel()).queryByRole('radiogroup', { name: 'Slurm queue, its form' });
    const form = (name: string) => within(forms()!).getByRole('radio', { name });
    expect(forms()).toBeNull();
    click('Add Slurm queue');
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
    click(RESET);
    click('Add Slurm queue');
    expect(form('Partitions')).toBeChecked();
  });
});

describe('moving a widget', () => {
  it('moves it with the focus, the words and the page', () => {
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
    expect(press(RESET)).toBeDisabled();
  });

  it('moves a whole line', () => {
    startWith(['load'], ['happened']);
    open();
    click('Move line 2 down');
    expect(onPage()).toBe('map | happened | load');
    expect(said()).toBe('Line 2 is now line 3');
    expect(press('Move line 3 up')).toHaveFocus();
    expect(wentTo()).toEqual(['overview-load']);
  });

  it('takes it off, with the focus on its button in the list', () => {
    open();
    click('Take Load and power off the page');
    expect(onPage()).toBe('map | happened');
    expect(said()).toBe('Load and power: not on the page');
    expect(press('Add Load and power')).toHaveFocus();
    expect(wentTo()).toEqual(['overview-happened']);
    click('Take What happened off the page');
    expect(onPage()).toBe('map');
    expect(frames()).toEqual([FIRST_LINE]);
  });
});

describe('in a window too narrow for two columns', () => {
  it.each([
    [390, 'true'],
    [700, null],
  ])('is one list, then what is not on the page, at %i px', (px, modal) => {
    setWindowWidth(px);
    open();
    // A phone has no room for the page beside it.
    expect(panel().getAttribute('aria-modal')).toBe(modal);
    expect(within(panel()).queryByRole('region')).toBeNull();
    expect(titles('Not on the page')).toEqual(['Load', 'Power', ...MORE]);
    expect(within(panel()).queryByRole('button', { name: /^Where|line \d/ })).toBeNull();
    click('Add Slurm queue');
    expect(said()).toBe('Slurm queue: place 3 of 3');
    expect(onPage()).toBe('map | load happened queue');
  });

  it('changes place with the widget beside it, whatever their lines', () => {
    setWindowWidth(390);
    startWith(['load', 'happened'], ['storage']);
    open();
    click('Move Storage up');
    expect(onPage()).toBe('map | load storage | happened');
    expect(said()).toBe('Storage: place 2 of 3');
    expect(press('Move Storage up')).toHaveFocus();
    click('Move Storage up');
    expect(onPage()).toBe('map | storage load | happened');
    expect(press('Move Storage up')).toBeDisabled();
    expect(press('Move Storage down')).toHaveFocus();
  });

  it('keeps the focus on the same button when the window becomes so, and wide again', () => {
    open();
    press('Move Load and power down').focus();
    for (const px of [700, 2560]) {
      act(() => setWindowWidth(px));
      expect(press('Move Load and power down')).toHaveFocus();
    }
    // The arrow of "Add" is not there in a narrow one.
    press('Where to add Storage').focus();
    act(() => setWindowWidth(700));
    expect(within(panel()).getByRole('heading', { name: 'Widgets' })).toHaveFocus();
  });

  it('has no list any more once all is on the page', () => {
    setWindowWidth(390);
    open();
    for (const name of ['Load', 'Power', ...MORE]) click(`Add ${name}`);
    expect(within(panel()).queryByText('Not on the page')).toBeNull();
  });
});

describe('on a site without Slurm', () => {
  it('has Load and power for the power alone, while it is on the page', () => {
    open({ hasSlurm: false });
    expect(titles()).toEqual([
      ...['Power', 'Load and power', 'What happened'],
      ...['Maintenances', 'My nodes', 'Storage'],
    ]);
    expect(within(panel()).getAllByText('The power alone, without Slurm')).not.toHaveLength(0);
    // Once off it is not offered again: Power is the same card, and the focus is on the title.
    click('Take Load and power off the page');
    expect(titles()).not.toContain('Load and power');
    expect(said()).toBe('Load and power: not on the page');
    expect(within(panel()).getByRole('heading', { name: 'Widgets' })).toHaveFocus();
  });
});
