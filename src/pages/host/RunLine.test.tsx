import { Link } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { AttentionRow } from './attention';
import { NeedsAttention } from './NeedsAttention';
import { RunLine } from './RunLine';
import type { RunView } from './useStepRun';

const GOING: RunView = {
  kind: 'back',
  going: true,
  done: false,
  step: 'probe',
  message: 'Back to production: step 2 of 5, Probe now…',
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
  message: 'c211 is back in production',
};

/**
 * The band of a healthy node with a run in it: no row, the status alone. `rows` gives it one, with
 * the page's `h1` above it.
 */
const band = (status: ReactNode, rows: AttentionRow[] = []) => (
  <MemoryRouter>
    <h1>c211</h1>
    <NeedsAttention rows={rows} now={0} onAction={() => {}} status={status} />
  </MemoryRouter>
);

describe('RunLine', () => {
  it('reads the run in a status region, with Stop while it goes', () => {
    const onStop = vi.fn();
    const { rerender } = render(band(<RunLine view={GOING} onStop={onStop} />));
    // The band shows for the run alone, at the end of its heading line.
    const region = within(screen.getByRole('region', { name: 'Needs attention' }));
    expect(region.queryByRole('list')).toBeNull();
    // One live region: the spinner says nothing of its own.
    expect(region.getAllByRole('status')).toHaveLength(1);
    expect(region.getByRole('status')).toHaveTextContent(
      /^Back to production: step 2 of 5, Probe now…$/
    );
    fireEvent.click(region.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledTimes(1);

    rerender(band(<RunLine view={STOPPED} onStop={onStop} />));
    expect(region.getByRole('status')).toHaveTextContent(/^Stopped by you after Probe now\.$/);
    expect(region.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('marks how the run ended, a stop in red and a success in green, beside the words', () => {
    const { rerender, container } = render(band(<RunLine view={STOPPED} onStop={() => {}} />));
    // The mark is drawn only: the region says it in words.
    const mark = () => container.querySelector('[data-band-status] svg[aria-hidden="true"]');
    expect(mark()?.getAttribute('class')).toMatch(/red/);
    expect(screen.getByRole('status')).toHaveTextContent(/^Stopped by you after Probe now\.$/);
    rerender(band(<RunLine view={DONE} onStop={() => {}} />));
    expect(mark()?.getAttribute('class')).toMatch(/green/);
    expect(screen.getByRole('status')).toHaveTextContent(/^c211 is back in production$/);
    // Nothing before a run.
    rerender(band(<RunLine view={null} onStop={() => {}} />));
    expect(mark()).toBeNull();
  });

  it('keeps its live region on the page, empty, before a run: the first message is read', () => {
    const { rerender } = render(band(<RunLine view={null} onStop={() => {}} />));
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    rerender(band(<RunLine view={GOING} onStop={() => {}} />));
    // The same region, now with the message.
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent(/^Back to production: step 2 of 5, Probe now…$/);
  });

  it("when the run ends with Stop focused, the focus goes to the band's link, else its heading", () => {
    const rows: AttentionRow[] = [{ kind: 'bmc' }];
    const { rerender, unmount } = render(band(<RunLine view={GOING} onStop={() => {}} />, rows));
    act(() => screen.getByRole('button', { name: 'Stop' }).focus());
    rerender(band(<RunLine view={STOPPED} onStop={() => {}} />, rows));
    expect(screen.getByRole('heading', { name: 'Needs attention' })).toHaveFocus();
    unmount();

    // With the band's link in the status, the link takes it.
    const withLink = (view: RunView) =>
      band(
        <>
          <RunLine view={view} onStop={() => {}} />
          <Link href="?tab=overview">5 steps to production</Link>
        </>
      );
    const second = render(withLink(GOING));
    act(() => screen.getByRole('button', { name: 'Stop' }).focus());
    second.rerender(withLink(STOPPED));
    expect(screen.getByRole('link', { name: '5 steps to production' })).toHaveFocus();
    second.unmount();

    // A run that ends while the focus is elsewhere leaves it there.
    const third = render(
      <>
        <button>Elsewhere</button>
        {band(<RunLine view={GOING} onStop={() => {}} />)}
      </>
    );
    act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus());
    third.rerender(
      <>
        <button>Elsewhere</button>
        {band(<RunLine view={STOPPED} onStop={() => {}} />)}
      </>
    );
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
  });

  it('reads in 14 px and the color of its end when the band is that line alone', () => {
    const line = () => screen.getByRole('status').parentElement!;
    const { rerender } = render(band(<RunLine view={DONE} onStop={() => {}} alone />));
    expect(line()).toHaveClass('text-sm');
    expect(line().className).toMatch(/text-green-/);
    rerender(band(<RunLine view={STOPPED} onStop={() => {}} alone />));
    expect(line().className).toMatch(/text-red-/);
    rerender(band(<RunLine view={GOING} onStop={() => {}} alone />));
    expect(line().className).toMatch(/text-blue-/);
    // Beside the rows, it keeps the look of the link whose place it takes.
    rerender(band(<RunLine view={DONE} onStop={() => {}} />, [{ kind: 'bmc' }]));
    expect(line()).toHaveClass('text-xs', 'text-(--color-text-secondary)');
  });

  it("with the band alone, a run that ends with Stop focused gives the focus to the page's h1", () => {
    // The band's heading is for a screen reader only then: focused, it would show no ring.
    const { rerender } = render(band(<RunLine view={GOING} onStop={() => {}} />));
    act(() => screen.getByRole('button', { name: 'Stop' }).focus());
    rerender(band(<RunLine view={STOPPED} onStop={() => {}} />));
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });
});
