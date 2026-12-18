import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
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

/** The line under the page's `h1`, as a page holds it. */
const page = (line: ReactNode) => (
  <>
    <h1>c211</h1>
    {line}
  </>
);

describe('RunLine', () => {
  it('reads the run in a status region, with Stop while it goes', () => {
    const onStop = vi.fn();
    const { rerender } = render(page(<RunLine view={GOING} onStop={onStop} />));
    // One live region: the spinner says nothing of its own.
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      /^Back to production: step 2 of 5, Probe now…$/
    );
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledTimes(1);

    rerender(page(<RunLine view={STOPPED} onStop={onStop} />));
    expect(screen.getByRole('status')).toHaveTextContent(/^Stopped by you after Probe now\.$/);
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('marks how the run ended, a stop in red and a success in green, beside the words', () => {
    const { rerender, container } = render(page(<RunLine view={STOPPED} onStop={() => {}} />));
    // The mark is drawn only: the region says it in words.
    const mark = () => container.querySelector('svg[aria-hidden="true"]');
    expect(mark()?.getAttribute('class')).toMatch(/red/);
    expect(screen.getByRole('status')).toHaveTextContent(/^Stopped by you after Probe now\.$/);
    rerender(page(<RunLine view={DONE} onStop={() => {}} />));
    expect(mark()?.getAttribute('class')).toMatch(/green/);
    expect(screen.getByRole('status')).toHaveTextContent(/^c211 is back in production$/);
    // Nothing before a run.
    rerender(page(<RunLine view={null} onStop={() => {}} />));
    expect(mark()).toBeNull();
  });

  it('keeps its live region on the page, empty, before a run: the first message is read', () => {
    const { rerender } = render(page(<RunLine view={null} onStop={() => {}} />));
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    // It takes no room before a run.
    expect(status.parentElement).toHaveClass('sr-only');
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    rerender(page(<RunLine view={GOING} onStop={() => {}} />));
    // The same region, now with the message.
    expect(screen.getByRole('status')).toBe(status);
    expect(status).toHaveTextContent(/^Back to production: step 2 of 5, Probe now…$/);
    expect(status.parentElement).not.toHaveClass('sr-only');
  });

  it("when the run ends with Stop focused, the focus goes to the page's h1, or where `afterStop` says", () => {
    const { rerender, unmount } = render(page(<RunLine view={GOING} onStop={() => {}} />));
    act(() => screen.getByRole('button', { name: 'Stop' }).focus());
    rerender(page(<RunLine view={STOPPED} onStop={() => {}} />));
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    unmount();

    const afterStop = vi.fn();
    const second = render(page(<RunLine view={GOING} onStop={() => {}} afterStop={afterStop} />));
    act(() => screen.getByRole('button', { name: 'Stop' }).focus());
    second.rerender(page(<RunLine view={STOPPED} onStop={() => {}} afterStop={afterStop} />));
    expect(afterStop).toHaveBeenCalledOnce();
    second.unmount();

    // A run that ends while the focus is elsewhere leaves it there.
    const third = render(
      <>
        <button>Elsewhere</button>
        {page(<RunLine view={GOING} onStop={() => {}} afterStop={afterStop} />)}
      </>
    );
    act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus());
    third.rerender(
      <>
        <button>Elsewhere</button>
        {page(<RunLine view={STOPPED} onStop={() => {}} afterStop={afterStop} />)}
      </>
    );
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
    expect(afterStop).toHaveBeenCalledOnce();
  });

  it('reads in 14 px and the color of how the run goes', () => {
    const line = () => screen.getByRole('status').parentElement!;
    const { rerender } = render(page(<RunLine view={DONE} onStop={() => {}} />));
    expect(line()).toHaveClass('text-sm');
    expect(line().className).toMatch(/text-green-/);
    rerender(page(<RunLine view={STOPPED} onStop={() => {}} />));
    expect(line().className).toMatch(/text-red-/);
    rerender(page(<RunLine view={GOING} onStop={() => {}} />));
    expect(line().className).toMatch(/text-blue-/);
  });
});
