import { AlertBanner } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { hostFixture } from '../../data/fixtures/hosts';
import { productionOf, productionSteps } from '../../data/production';
import { NextLine } from './NextLine';
import type { RunView } from './useStepRun';

const GOING: RunView = {
  kind: 'back',
  going: true,
  done: false,
  step: 'probe',
  message: 'Back to production: step 2 of 6, Probe now…',
};
const STOPPED: RunView = {
  kind: 'back',
  going: false,
  done: false,
  step: null,
  message: 'Stopped by you after Probe now.',
};
const DONE: RunView = {
  kind: 'back',
  going: false,
  done: true,
  step: null,
  message: 'c017 is back in production',
};

function show(
  name: Parameters<typeof hostFixture>[0],
  view: RunView | null = null,
  handlers: { onStop?: () => void } = {}
) {
  const input = hostFixture(name);
  const element = (v: RunView | null) => (
    <MemoryRouter initialEntries={['/hosts/c017/logs?range=6h']}>
      <h1>{input.detail.host.name}</h1>
      <NextLine
        steps={productionSteps(input)}
        out={productionOf(input).state === 'out'}
        view={v}
        onStop={handlers.onStop ?? (() => {})}
      />
    </MemoryRouter>
  );
  const { rerender, container } = render(element(view));
  return { container, again: (v: RunView | null) => rerender(element(v)) };
}

const line = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-next-line]');

/**
 * The tint Cosmos gives an `AlertBanner` of `intent`, by no colour's name: the classes of its
 * `surface` (the banner) or of its `text` (the body) that a `warning` banner lacks. No run's tone is
 * `warning`, so what is left is the intent's own.
 */
function bannerTint(intent: 'info' | 'success' | 'danger', part: 'surface' | 'text') {
  const classesOf = (of: typeof intent | 'warning') => {
    const { container, unmount } = render(<AlertBanner intent={of}>Body</AlertBanner>);
    const banner = within(container);
    const element = part === 'surface' ? banner.getByRole('alert') : banner.getByText('Body');
    const classes = [...element.classList];
    unmount();
    return classes;
  };
  const warning = new Set(classesOf('warning'));
  const tint = classesOf(intent).filter((name) => !warning.has(name));
  if (tint.length === 0) throw new Error(`Cosmos draws ${intent} and warning alike`);
  return tint.join(' ');
}

describe('NextLine', () => {
  it('reads the number of the next step, and skips a Drain nobody can act on', () => {
    const { container } = show('c017');
    const next = within(line(container)!);
    expect(next.getByText('Step 2:')).toHaveClass('sr-only');
    cleanup();

    // Slurm is stale: Drain is unknown, and the record is next.
    const c017 = hostFixture('c017');
    const input = {
      ...c017,
      sources: { ...c017.sources, slurm: { ...c017.sources.slurm, asOf: 0 } },
    };
    const steps = productionSteps(input);
    expect(steps[0]).toMatchObject({ id: 'drain', state: 'unknown' });
    const { container: stale } = render(
      <MemoryRouter initialEntries={['/hosts/c017/logs']}>
        <NextLine steps={steps} out view={null} onStop={() => {}} />
      </MemoryRouter>
    );
    const staleLine = within(line(stale)!);
    expect(staleLine.getByText('Step 2:')).toBeInTheDocument();
    expect(staleLine.getByText('Repair it, then write down what was done')).toBeInTheDocument();
    expect(staleLine.queryByText('Drain it in Slurm')).toBeNull();
  });

  it('says the next step out of production: its number, its title, the progress and the link', () => {
    const { container } = show('c017');
    const next = within(line(container)!);
    expect(next.getByText('Next')).toBeInTheDocument();
    expect(next.getByText('2')).toBeInTheDocument();
    expect(next.getByText('Repair it, then write down what was done')).toBeInTheDocument();
    expect(next.getByText('2 of 6 done')).toBeInTheDocument();
    expect(next.getByRole('progressbar', { name: 'Steps done' })).toHaveAttribute(
      'aria-valuenow',
      '2'
    );
    // The link keeps the range and lands on the card, from a sub-page.
    expect(next.getByRole('link', { name: 'Back to production on Overview' })).toHaveAttribute(
      'href',
      // The Overview is the host's own URL.
      '/hosts/c017?range=6h#back-to-production'
    );
  });

  it('reads the run in its status region, with Stop, in place of the step, the progress and the link', () => {
    const onStop = vi.fn();
    const { container, again } = show('c017', GOING, { onStop });
    const next = within(line(container)!);
    expect(next.getAllByRole('status')).toHaveLength(1);
    expect(next.getByRole('status')).toHaveTextContent(/^Back to production: step 2 of 6/);
    expect(next.queryByText('Next')).toBeNull();
    expect(next.queryByRole('progressbar')).toBeNull();
    expect(next.queryByRole('link')).toBeNull();
    fireEvent.click(next.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledOnce();

    again(STOPPED);
    expect(next.getByRole('status')).toHaveTextContent(/^Stopped by you after Probe now\.$/);
    expect(next.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('keeps the same live region from the step to the run, so the first message is read', () => {
    const { container, again } = show('c017');
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    again(GOING);
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent(/^Back to production: step 2 of 6/);
    expect(line(container)).toContainElement(status);
  });

  it('takes the tone of the run: info while it goes, success when done, danger when stopped', () => {
    // Without this, the checks below could pass on two intents Cosmos draws alike.
    const surfaces = ['info', 'success', 'danger'] as const;
    expect(new Set(surfaces.map((intent) => bannerTint(intent, 'surface'))).size).toBe(3);
    const { container, again } = show('c017', GOING);
    // The frame has the surface of an AlertBanner of the run's intent.
    expect(line(container)).toHaveClass(bannerTint('info', 'surface'));
    again(DONE);
    expect(line(container)).toHaveClass(bannerTint('success', 'surface'));
    again(STOPPED);
    expect(line(container)).toHaveClass(bannerTint('danger', 'surface'));
  });

  it("shows for a run on a node in production, and hands the focus to the page's h1 when Stop ends it", () => {
    const { container, again } = show('c001', GOING);
    expect(line(container)).not.toBeNull();
    act(() => screen.getByRole('button', { name: 'Stop' }).focus());
    again(STOPPED);
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('shows nothing on a healthy node with no run', () => {
    const { container } = show('c001');
    expect(line(container)).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
