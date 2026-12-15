import { Link } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { NeedsAttention } from './NeedsAttention';
import { RunLine } from './RunLine';
import type { RunView } from './useStepRun';

const GOING: RunView = {
  kind: 'back',
  going: true,
  step: 'probe',
  number: 2,
  total: 5,
  message: 'Back to production: step 2 of 5, Probe now…',
};
const STOPPED: RunView = {
  kind: 'back',
  going: false,
  step: null,
  number: 2,
  total: 5,
  message: 'Stopped by you after Probe now.',
};

/** The band of a healthy node with a run in it: no row, the status alone. */
const band = (status: ReactNode) => (
  <MemoryRouter>
    <NeedsAttention rows={[]} now={0} onAction={() => {}} status={status} />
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
    const { rerender, unmount } = render(band(<RunLine view={GOING} onStop={() => {}} />));
    act(() => screen.getByRole('button', { name: 'Stop' }).focus());
    rerender(band(<RunLine view={STOPPED} onStop={() => {}} />));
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
});
