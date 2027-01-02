import { Modal, SegmentedControl, toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect, useRef, useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSimulatorSource } from '../sim';
import type { Director as DirectorModel, DirectorState } from '../sim/director';
import { DirectorBadge } from './DirectorBadge';
import { DirectorHost } from './DirectorHost';
import { useDirectorState } from './directorContext';
import { focusIfLost } from './focus';
import { useDirectorShown } from './useDirectorShown';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function Layers({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState('a');
  return (
    <SegmentedControl
      aria-label="Layer"
      options={[
        { value: 'a', label: 'Alpha' },
        { value: 'b', label: 'Beta' },
      ]}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

/** The host with the badge, which share one state, as in the Shell. */
function Host({ director }: { director: DirectorModel }) {
  const [shown, toggle] = useDirectorShown();
  const badge = useRef<HTMLButtonElement>(null);
  const [bar, setBar] = useState(0);
  return (
    <>
      <button onClick={() => setBar((n) => n + 1)}>Draw the top bar again</button>
      <DirectorBadge key={bar} ref={badge} shown={shown} onToggle={toggle} />
      <DirectorHost director={director} shown={shown} onToggle={toggle} badge={badge} />
    </>
  );
}

function show(path = '/', onLayer: (value: string) => void = () => {}) {
  const source = createSimulatorSource();
  const next = vi.spyOn(source.director, 'next');
  render(
    <MemoryRouter initialEntries={[path]}>
      <Host director={source.director} />
      <input aria-label="Field" />
      <button onKeyDown={(e) => e.preventDefault()}>Cell</button>
      <Layers onChange={onLayer} />
      <Where />
    </MemoryRouter>
  );
  return { source, next };
}

const panel = () => screen.queryByRole('region', { name: 'Director' });
const press = (key: string, init: KeyboardEventInit = {}, target: Element = document.body) =>
  fireEvent.keyDown(target, { key, ...init });

describe('the Director', () => {
  it('is hidden until Shift + D, and Shift + D hides it again', () => {
    show();
    expect(panel()).toBeNull();
    press('D', { shiftKey: true });
    expect(panel()).toBeInTheDocument();
    press('D', { shiftKey: true });
    expect(panel()).toBeNull();
  });

  it('opens and closes from the badge, which says whether it is open', () => {
    show('/hosts/c017');
    const badge = screen.getByRole('button', { name: /Simulated cluster$/ });
    expect(badge).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(badge);
    expect(panel()).toBeInTheDocument();
    expect(badge).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(badge);
    expect(panel()).toBeNull();
    expect(badge).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/hosts\/c017$/);
  });

  it('shares one state between the badge, Shift + D, ?director=1 and its close button', () => {
    show('/?director=1');
    const badge = screen.getByRole('button', { name: /Simulated cluster$/ });
    expect(badge).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(badge);
    expect(panel()).toBeNull();
    press('D', { shiftKey: true });
    expect(panel()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(badge).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(badge);
    expect(panel()).toBeInTheDocument();
  });

  it.each([
    ['its close button', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', () => press('Escape', {}, document.activeElement!)],
  ])('gives the focus back when %s closes it', (_, close) => {
    show('/?director=1');
    const focusClose = () => act(() => screen.getByRole('button', { name: 'Close' }).focus());
    // Open from the start: nothing had the focus before, so the badge takes it.
    focusClose();
    close();
    expect(panel()).toBeNull();
    const badge = screen.getByRole('button', { name: /Simulated cluster$/ });
    expect(badge).toHaveFocus();
    // Shift + D from elsewhere: the focus goes back there.
    const cell = screen.getByRole('button', { name: 'Cell' });
    act(() => cell.focus());
    press('D', { shiftKey: true });
    focusClose();
    close();
    expect(cell).toHaveFocus();
  });

  it('gives the focus to the badge when what had it can no longer take it', () => {
    show();
    const cell = screen.getByRole<HTMLButtonElement>('button', { name: 'Cell' });
    act(() => cell.focus());
    press('D', { shiftKey: true });
    act(() => screen.getByRole('button', { name: 'Close' }).focus());
    cell.disabled = true;
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('button', { name: /Simulated cluster$/ })).toHaveFocus();
  });

  it('gives the focus to the badge of now when the top bar was drawn again', () => {
    show('/?director=1');
    act(() => screen.getByRole('button', { name: 'Close' }).focus());
    fireEvent.click(screen.getByRole('button', { name: 'Draw the top bar again' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('button', { name: /Simulated cluster$/ })).toHaveFocus();
  });

  it('shows the tooltip of the badge for a mouse or the keyboard, not for a tap', () => {
    show();
    const badge = screen.getByRole('button', { name: /Simulated cluster$/ });
    // Looked up each time: it is another element once open.
    const tooltip = () => document.getElementById(badge.getAttribute('aria-describedby')!);
    // What a tap sends. Firefox and Safari then leave the pointer over the badge.
    fireEvent.pointerDown(badge, { pointerType: 'touch' });
    fireEvent.mouseOver(badge);
    act(() => badge.focus());
    fireEvent.click(badge);
    expect(panel()).toBeInTheDocument();
    expect(tooltip()).not.toHaveClass('opacity-100');
    fireEvent.mouseOut(badge);
    act(() => badge.blur());
    fireEvent.mouseOver(badge);
    expect(tooltip()).toHaveClass('opacity-100');
    fireEvent.mouseOut(badge);
    expect(tooltip()).not.toHaveClass('opacity-100');
    act(() => badge.focus());
    expect(tooltip()).toHaveClass('opacity-100');
  });

  it('leaves the focus alone when Shift + D hides it from the page', () => {
    show('/?director=1');
    press('D', { shiftKey: true });
    expect(panel()).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it('keeps the step of the scenario that runs when the badge hides it and shows it again', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const { scenario, step } = source.director.getState();
    const where = screen.getByTestId('where').textContent;
    const badge = screen.getByRole('button', { name: /Simulated cluster$/ });
    fireEvent.click(badge);
    fireEvent.click(badge);
    expect(panel()).toBeInTheDocument();
    expect(source.director.getState()).toMatchObject({ scenario, step });
    expect(screen.getByTestId('where')).toHaveTextContent(where!);
  });

  it('stops Prometheus, and starts it again', () => {
    const { source } = show('/?director=1');
    const stop = screen.getByRole('button', { name: 'Stop Prometheus' });
    expect(stop).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(stop);
    expect(source.director.getState().prometheusDown).toBe(true);
    const start = screen.getByRole('button', { name: 'Start Prometheus' });
    expect(start).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(start);
    expect(source.director.getState().prometheusDown).toBe(false);
    expect(stop).toHaveAccessibleName('Stop Prometheus');
  });

  it('opens at load with ?director=1', () => {
    show('/?director=1');
    expect(panel()).toBeInTheDocument();
  });

  it('does not open while the user types a D in a field', () => {
    show();
    press('D', { shiftKey: true }, screen.getByLabelText('Field'));
    expect(panel()).toBeNull();
  });

  it('runs the next step on the arrow and Page Down, but not while typing in a field', () => {
    const { source, next } = show('/?director=1');
    press('ArrowRight');
    expect(next).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    press('ArrowRight', {}, screen.getByLabelText('Field'));
    press('PageDown', {}, screen.getByLabelText('Field'));
    expect(next).not.toHaveBeenCalled();
    press('ArrowRight');
    press('PageDown');
    expect(next).toHaveBeenCalledTimes(2);
    expect(source.director.getState().step).toBe(1);
  });

  it('goes back to the previous step on the left arrow and Page Up, but not before the first step', () => {
    const { source } = show('/?director=1');
    const previous = vi.spyOn(source.director, 'previous');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    // Page Up scrolls the page as usual: nothing prevents its default.
    expect(press('PageUp')).toBe(true);
    expect(press('ArrowLeft')).toBe(true);
    expect(previous).not.toHaveBeenCalled();
    press('PageDown');
    press('PageDown');
    press('ArrowLeft', {}, screen.getByLabelText('Field'));
    expect(source.director.getState().step).toBe(1);
    expect(press('ArrowLeft')).toBe(false);
    expect(source.director.getState().step).toBe(0);
    expect(press('PageUp')).toBe(false);
    expect(source.director.getState().step).toBe(-1);
    expect(previous).toHaveBeenCalledTimes(2);
  });

  it('has a Previous step button that says what is lost, disabled before the first step', () => {
    const { source } = show('/?director=1');
    const previous = () => screen.getByRole('button', { name: 'Previous step' });
    expect(previous()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    expect(previous()).toBeDisabled();
    expect(previous()).toHaveAccessibleDescription(/what you did by hand is lost/);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/alerts');
    fireEvent.click(previous());
    expect(source.director.getState().step).toBe(0);
    // Follow goes back to the page of that step.
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/);
  });

  it('stops autoplay when it goes back', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    fireEvent.click(screen.getByRole('button', { name: 'Autoplay' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous step' }));
    expect(source.director.getState()).toMatchObject({ step: -1, auto: false });
    expect(screen.getByRole('button', { name: 'Autoplay' })).toBeEnabled();
  });

  it('moves the focus to Start when going back disables Previous step, in the card and the pill', () => {
    show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const previous = screen.getByRole('button', { name: 'Previous step' });
    act(() => previous.focus());
    fireEvent.click(previous);
    expect(screen.getByRole('button', { name: 'Start' })).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.click(screen.getByRole('button', { name: 'Collapse the Director' }));
    const pill = screen.getByRole('button', { name: /^Previous step: .*by hand is lost$/ });
    act(() => pill.focus());
    fireEvent.click(pill);
    expect(pill).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Step 0/5: Next step' })).toHaveFocus();
  });

  describe('the size of the cluster', () => {
    const size = (name: string) =>
      within(screen.getByRole('group', { name: 'Cluster' })).getByRole('button', { name });
    const becomes = (name: string) =>
      waitFor(() => expect(size(name)).toHaveAttribute('aria-pressed', 'true'));

    it('offers three, says what each costs, and starts on Medium', () => {
      show('/?director=1');
      expect(size('Medium')).toHaveAttribute('aria-pressed', 'true');
      expect(size('Small')).toHaveAttribute('aria-pressed', 'false');
      expect(size('Large')).toHaveAttribute('aria-pressed', 'false');
      expect(size('Large')).toHaveAccessibleDescription(
        'Small has 20 hosts, Medium 488, Large 10,000. Large stops the page for about 2 seconds. What you did by hand is lost.'
      );
    });

    it('says that it makes the cluster before it does, and keeps the focus', async () => {
      const { source } = show('/?director=1');
      const setSize = vi.spyOn(source.director, 'setSize');
      const status = within(panel()!).getByRole('status');
      expect(status).toBeEmptyDOMElement();
      size('Small').focus();
      fireEvent.click(size('Small'));
      expect(status).toHaveTextContent('Making the cluster…');
      expect(setSize).not.toHaveBeenCalled();
      expect(size('Small')).toHaveAttribute('aria-pressed', 'false');
      expect(size('Small')).toBeEnabled();
      // A press meanwhile does nothing.
      fireEvent.click(size('Large'));
      await becomes('Small');
      expect(status).toBeEmptyDOMElement();
      expect(size('Small')).toHaveFocus();
      expect(setSize.mock.calls).toEqual([['small']]);
      expect(source.getSnapshot().hosts).toHaveLength(20);
    });

    it('disables the scenarios out of Medium, and says why', async () => {
      show('/?director=1');
      const scenario = screen.getByRole('button', { name: 'GPU failure on g042' });
      const why = 'The scenarios play on the medium cluster.';
      fireEvent.click(scenario);
      press('PageDown');
      expect(screen.queryByText(why)).not.toBeInTheDocument();
      fireEvent.click(size('Small'));
      await becomes('Small');
      expect(screen.getByText(why)).toBeInTheDocument();
      expect(screen.queryByRole('list', { name: 'Steps' })).not.toBeInTheDocument();
      for (const name of ['GPU failure on g042', 'Previous step', 'Start', 'Autoplay']) {
        expect(screen.getByRole('button', { name })).toBeDisabled();
      }
      fireEvent.click(size('Medium'));
      await becomes('Medium');
      expect(scenario).toBeEnabled();
      expect(screen.queryByText(why)).not.toBeInTheDocument();
    });
  });

  it('leaves a key a widget handled and prevented, like an arrow on a map cell', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    press('ArrowRight', {}, screen.getByRole('button', { name: 'Cell' }));
    press('PageDown', {}, screen.getByRole('button', { name: 'Cell' }));
    expect(source.director.getState().step).toBe(-1);
  });

  it('keeps the keys while the card is hidden', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    press('D', { shiftKey: true });
    expect(panel()).toBeNull();
    press('PageDown');
    expect(source.director.getState().step).toBe(0);
  });

  it('shrinks to a pill that shows the step and runs the next one', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    fireEvent.click(screen.getByRole('button', { name: 'Collapse the Director' }));
    expect(panel()).toBeNull();
    const pill = screen.getByRole('button', { name: /Next step/ });
    expect(pill).toHaveTextContent('Step 0/5: Next');
    fireEvent.click(pill);
    expect(source.director.getState().step).toBe(0);
    expect(screen.getByRole('button', { name: /Next step/ })).toHaveTextContent('Step 1/5: Next');
    fireEvent.click(screen.getByRole('button', { name: 'Expand the Director' }));
    expect(panel()).toBeInTheDocument();
  });

  it('keeps the focus on its own buttons when it shrinks and when it opens again', () => {
    show('/?director=1');
    const collapse = () => screen.getByRole('button', { name: 'Collapse the Director' });
    const expand = () => screen.getByRole('button', { name: 'Expand the Director' });
    collapse().focus();
    fireEvent.click(collapse());
    expect(expand()).toHaveFocus();
    fireEvent.click(expand());
    expect(collapse()).toHaveFocus();
  });

  it('leaves the focus where it is when it opens, and when something else has it', () => {
    show('/?director=1');
    expect(document.body).toHaveFocus();
    const field = screen.getByLabelText('Field');
    field.focus();
    // A click sent by script does not take the focus, as a press of Safari's does not.
    fireEvent.click(screen.getByRole('button', { name: 'Collapse the Director' }));
    expect(field).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Expand the Director' }));
    expect(field).toHaveFocus();
  });

  it('names each button of the pill with the words it shows, for voice control', () => {
    show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    fireEvent.click(screen.getByRole('button', { name: 'Collapse the Director' }));
    const buttons = within(screen.getByRole('group', { name: 'Director controls' })).getAllByRole(
      'button'
    );
    expect(buttons.map((b) => b.textContent)).toEqual(['', 'Step 0/5: Next', '']);
    for (const b of buttons) {
      expect(b).toHaveAccessibleName(expect.stringContaining(b.textContent ?? ''));
    }
    // An icon alone: the name starts with the words of the button of the card.
    expect(buttons[0]).toHaveAccessibleName(/^Previous step/);
    fireEvent.pointerEnter(buttons[0]!, { pointerType: 'mouse' });
    fireEvent.mouseEnter(buttons[0]!);
    expect(screen.getByText(/^Previous step/, { selector: '[role="tooltip"]' })).toBeVisible();
  });

  it('says each time that a step is refused, for the same reason too', () => {
    const error = vi.spyOn(toast, 'error');
    const { source } = show('/?director=1');
    vi.spyOn(source.director.scenarios[0].steps[0], 'run').mockImplementation(() => {
      throw new Error('Not now.');
    });
    fireEvent.click(screen.getByRole('button', { name: 'GPU failure on g042' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(error).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenLastCalledWith('Step refused', { description: 'Not now.' });
  });

  it('gives Start the focus before a page that loses a part with the step back can', () => {
    const source = createSimulatorSource();
    /** As the banner of a missed plan: it gives the focus to the page's heading as it goes. */
    function Banner() {
      useEffect(() => focusIfLost, []);
      return <p>Banner</p>;
    }
    function Page() {
      const { step } = useDirectorState(source.director);
      return (
        <main>
          <h1>Page</h1>
          {step >= 0 && <Banner />}
        </main>
      );
    }
    render(
      <MemoryRouter initialEntries={['/?director=1']}>
        <Page />
        <Host director={source.director} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const previous = screen.getByRole('button', { name: 'Previous step' });
    previous.focus();
    fireEvent.click(previous);
    expect(screen.queryByText('Banner')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start' })).toHaveFocus();
  });

  it('leaves the arrows to a widget that uses them', () => {
    const onLayer = vi.fn();
    const { source } = show('/?director=1', onLayer);
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    const option = screen.getByRole('radio', { name: 'Alpha' });
    option.focus();
    press('ArrowRight', {}, option);
    expect(source.director.getState().step).toBe(-1);
    expect(onLayer).toHaveBeenCalledWith('b');
  });

  it('stays silent under a modal dialog', () => {
    const { source, next } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    render(
      <Modal open onClose={() => {}} ariaLabel="Detail">
        <button>Close</button>
      </Modal>
    );
    press('ArrowRight');
    press('PageDown');
    press('D', { shiftKey: true });
    expect(next).not.toHaveBeenCalled();
    expect(source.director.getState().step).toBe(-1);
    expect(panel()).toBeInTheDocument();
  });

  it('follows the view of each step, until Follow is off', () => {
    show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Rack r05 power loss' }));
    press('PageDown');
    press('PageDown');
    expect(screen.getByTestId('where')).toHaveTextContent('/alerts');
    fireEvent.click(screen.getByRole('switch', { name: /Follow/ }));
    press('PageDown');
    expect(screen.getByTestId('where')).toHaveTextContent('/alerts');
  });

  it('stays on the page of a step it is already on, its parameters kept', () => {
    show('/hosts/g042/inventory?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'GPU failure on g042' }));
    // Steps 1 and 2 show g042: the page keeps its section.
    press('PageDown');
    press('PageDown');
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/hosts\/g042\/inventory\?director=1$/);
    // Step 3 shows the Overview, step 4 g042 again: both go there, as a bare path.
    press('PageDown');
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/);
    press('PageDown');
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/hosts\/g042$/);
  });

  it('follows a step to the page already open when the step names other parameters', () => {
    show('/operations?director=1');
    fireEvent.click(screen.getByRole('button', { name: 'Planned maintenance on c[065-068]' }));
    // Each step of the plan is a view of Operations: a tab, then a stage.
    press('PageDown');
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/operations\?tab=planned$/);
    press('PageDown');
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/operations\?stage=maintenance$/);
  });

  it('stays on a view whose parameters the URL holds in another order', () => {
    // A step on a view of two parameters, which no scenario has yet: the Director's state, held.
    const source = createSimulatorSource();
    const state: DirectorState = {
      size: 'medium',
      scenario: {
        id: 'plan',
        title: 'Two parameters',
        desc: '',
        steps: [
          {
            label: 'The next week of Planned',
            view: '/operations?tab=planned&week=2026-12-14',
            expect: { text: 'The next week of Planned shows.' },
          },
        ],
      },
      step: 0,
      auto: false,
      follow: true,
      frozen: false,
      prometheusDown: false,
      error: null,
      refusals: 0,
    };
    const director = { ...source.director, subscribe: () => () => {}, getState: () => state };
    render(
      <MemoryRouter initialEntries={['/operations?week=2026-12-14&tab=planned']}>
        <Host director={director} />
        <Where />
      </MemoryRouter>
    );
    expect(screen.getByTestId('where')).toHaveTextContent(
      /^\/operations\?week=2026-12-14&tab=planned$/
    );
  });

  it('moves the focus to Reset cluster when the last step disables Next step', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: source.director.scenarios[0].title }));
    const steps = source.director.scenarios[0].steps.length;
    const nextStep = () => screen.getByRole('button', { name: /^(Start|Next step)$/ });
    for (let i = 0; i < steps - 1; i++) fireEvent.click(nextStep());
    act(() => nextStep().focus());
    fireEvent.click(nextStep());
    expect(nextStep()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset cluster' })).toHaveFocus();
  });

  it('moves the focus to Reset cluster when autoplay reaches the end', () => {
    const { source } = show('/?director=1');
    const { scenarios, next } = source.director;
    fireEvent.click(screen.getByRole('button', { name: scenarios[0].title }));
    const autoplay = screen.getByRole('button', { name: 'Autoplay' });
    act(() => autoplay.focus());
    fireEvent.click(autoplay);
    // Autoplay stays on while it takes the steps, and goes off one beat after the last: the
    // timer that does it is the step past the end.
    for (let i = 1; i < scenarios[0].steps.length; i++) act(() => next());
    expect(source.director.getState().auto).toBe(true);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled();
    act(() => next());
    expect(source.director.getState().auto).toBe(false);
    expect(screen.getByRole('button', { name: 'Autoplay' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset cluster' })).toHaveFocus();
  });

  it('moves the focus to the Expand button when the pill takes the last step', () => {
    const { source } = show('/?director=1');
    fireEvent.click(screen.getByRole('button', { name: source.director.scenarios[0].title }));
    const steps = source.director.scenarios[0].steps.length;
    for (let i = 0; i < steps - 1; i++) {
      fireEvent.click(screen.getByRole('button', { name: /^(Start|Next step)$/ }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Collapse the Director' }));
    const pill = screen.getByRole('button', { name: /Next step/ });
    act(() => pill.focus());
    fireEvent.click(pill);
    expect(screen.getByRole('button', { name: /Next step/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Expand the Director' })).toHaveFocus();
  });
});
