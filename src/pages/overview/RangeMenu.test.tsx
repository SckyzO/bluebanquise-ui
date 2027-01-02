import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { PreferencesProvider } from '../../app/PreferencesProvider';
import { RANGES } from '../../app/timeRange';
import { TimeRangeProvider } from '../../app/TimeRangeProvider';
import { RangeInUrl, RangeMenu } from './RangeMenu';

/** Two cards that follow the range, and the URL of the page. */
function Page() {
  const navigate = useNavigate();
  return (
    <>
      <RangeMenu />
      <RangeMenu />
      <RangeInUrl />
      <button onClick={() => void navigate('/')}>again</button>
      <output data-testid="url">{useLocation().search}</output>
    </>
  );
}
const mount = (url = '/') =>
  render(
    <PreferencesProvider>
      <TimeRangeProvider>
        <MemoryRouter initialEntries={[url]}>
          <Page />
        </MemoryRouter>
      </TimeRangeProvider>
    </PreferencesProvider>
  );
const triggers = () => screen.getAllByRole('button', { name: /^Time range: / });
const shown = () => triggers().map((one) => one.textContent);
const open = () => fireEvent.click(triggers()[0]!);
const pick = (label: string) => {
  open();
  fireEvent.click(screen.getByRole('menuitemradio', { name: label }));
};
const makeDefault = () => screen.getByRole('menuitem', { name: /^Make it my default/ });
const url = () => screen.getByTestId('url').textContent;

beforeEach(() => localStorage.clear());

describe('the menu of the range', () => {
  it('offers every range, and says which pages follow it', () => {
    mount();
    open();
    expect(screen.getByRole('group', { name: 'Overview, Host and Logs show' })).toBeVisible();
    expect(screen.getAllByRole('menuitemradio').map((one) => one.textContent)).toEqual(
      RANGES.map(({ label }) => label)
    );
    expect(screen.getByRole('menuitemradio', { checked: true })).toHaveTextContent(
      'Last 30 minutes'
    );
  });

  it('changes every card, and the URL', () => {
    mount('/?look=1');
    expect(url()).toBe('?look=1');
    pick('Last 6 hours');
    expect(shown()).toEqual(['Last 6 hours', 'Last 6 hours']);
    expect(url()).toBe('?look=1&range=6h');
  });

  it('has the range of the session in the URL of a page opened without one', () => {
    mount('/?range=6h');
    fireEvent.click(screen.getByText('again'));
    expect(url()).toBe('?range=6h');
  });

  it('makes a range the default, and not one that is', () => {
    mount();
    open();
    expect(makeDefault()).toBeDisabled();
    expect(makeDefault()).toHaveTextContent('They already open at this range');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    pick('Last 6 hours');
    open();
    expect(makeDefault()).toHaveTextContent('They open at it, not at the last 30 minutes');
    fireEvent.click(makeDefault());
    open();
    expect(makeDefault()).toBeDisabled();
    // The next session starts with it.
    cleanup();
    mount();
    expect(shown()).toEqual(['Last 6 hours', 'Last 6 hours']);
  });
});
