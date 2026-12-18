import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useRouteFocus } from './routeFocus';

function Frame() {
  useRouteFocus();
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => void navigate('/hosts')}>Go to Hosts</button>
      <button onClick={() => void navigate('/hosts?state=down')}>Filter</button>
      <button onClick={() => void navigate('/bare')}>Go to bare</button>
      <button onClick={() => void navigate('#top')}>Jump to the hash</button>
      <button onClick={() => void navigate('/anchored#target')}>Go to the anchor</button>
      <button onClick={() => void navigate(-1)}>Back</button>
      <button onClick={() => void navigate(1)}>Forward</button>
      <dialog open role="dialog" aria-label="Open dialog">
        <button>Inside</button>
      </dialog>
      <div data-keep-focus>
        <button>Kept</button>
      </div>
      <main data-testid="main">
        <Routes>
          <Route path="/" element={<h1>Overview</h1>} />
          <Route path="/hosts" element={<h1>Hosts</h1>} />
          <Route path="/bare" element={<p>No heading</p>} />
          <Route path="/anchored" element={<Anchored />} />
        </Routes>
      </main>
      <Where />
    </>
  );
}
// A page that takes the focus to the element its hash names, as the host page does for its card.
function Anchored() {
  const { hash } = useLocation();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (hash === '#target') heading.current?.focus();
  }, [hash]);
  return (
    <>
      <h1>Anchored</h1>
      <section id="target">
        <h2 ref={heading} tabIndex={-1}>
          Target
        </h2>
      </section>
    </>
  );
}
const Where = () => {
  const { pathname, search, hash } = useLocation();
  return <p data-testid="where">{pathname + search + hash}</p>;
};

const setup = (initial = '/') =>
  render(
    <MemoryRouter initialEntries={[initial]}>
      <Frame />
    </MemoryRouter>
  );
const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));

describe('useRouteFocus', () => {
  it("moves the focus to the new page's h1 and scrolls to the top", async () => {
    setup();
    screen.getByTestId('main').scrollTop = 300;
    const go = screen.getByRole('button', { name: 'Go to Hosts' });
    go.focus();
    fireEvent.click(go);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Hosts' })).toHaveFocus());
    expect(screen.getByTestId('main').scrollTop).toBe(0);
  });

  it('moves nothing on a change of search on the same page (?state=, ?tab=, ?alert=)', async () => {
    setup('/hosts');
    const filter = screen.getByRole('button', { name: 'Filter' });
    filter.focus();
    fireEvent.click(filter);
    await frame();
    await frame();
    expect(screen.getByTestId('where')).toHaveTextContent('/hosts?state=down');
    expect(filter).toHaveFocus();
  });

  it('moves nothing on a change of hash only', async () => {
    setup('/hosts');
    const jump = screen.getByRole('button', { name: 'Jump to the hash' });
    jump.focus();
    fireEvent.click(jump);
    await frame();
    await frame();
    expect(screen.getByTestId('where')).toHaveTextContent('/hosts#top');
    expect(jump).toHaveFocus();
  });

  it('moves the focus to the heading on Back and Forward to another pathname', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Go to Hosts' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Hosts' })).toHaveFocus());
    const back = screen.getByRole('button', { name: 'Back' });
    back.focus();
    fireEvent.click(back);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Overview' })).toHaveFocus());
    const forward = screen.getByRole('button', { name: 'Forward' });
    forward.focus();
    fireEvent.click(forward);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Hosts' })).toHaveFocus());
  });

  it('leaves the focus in an open dialog and in the Director', async () => {
    setup();
    const inside = screen.getByRole('button', { name: 'Inside' });
    inside.focus();
    fireEvent.click(screen.getByRole('button', { name: 'Go to Hosts' }));
    await frame();
    await frame();
    expect(screen.getByTestId('where')).toHaveTextContent('/hosts');
    expect(inside).toHaveFocus();

    const kept = screen.getByRole('button', { name: 'Kept' });
    kept.focus();
    fireEvent.click(screen.getByRole('button', { name: 'Go to bare' }));
    await frame();
    await frame();
    expect(kept).toHaveFocus();
  });

  it('leaves the focus where the page put it, in the element the hash names, and the scroll too', async () => {
    setup();
    screen.getByTestId('main').scrollTop = 300;
    const go = screen.getByRole('button', { name: 'Go to the anchor' });
    go.focus();
    fireEvent.click(go);
    await frame();
    await frame();
    expect(screen.getByRole('heading', { name: 'Target' })).toHaveFocus();
    expect(screen.getByTestId('main').scrollTop).toBe(300);
  });

  it('does nothing on the first render', async () => {
    setup();
    await frame();
    await frame();
    expect(document.body).toHaveFocus();
  });

  it('focuses main on a page without an h1', async () => {
    setup();
    const go = screen.getByRole('button', { name: 'Go to bare' });
    go.focus();
    fireEvent.click(go);
    await waitFor(() => expect(screen.getByTestId('main')).toHaveFocus());
  });
});
