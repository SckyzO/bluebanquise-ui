import { toast } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL, CAN_NOTHING, CAN_STORE } from '../../data/fixtures/can';
import type { ReadFailure } from '../../data/model';
import { DataSourceProvider, type Can, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { Unconfirmed } from '../../store/errors';
import { heldAnswer } from '../../test-answer';
import { HandoverBand } from './HandoverBand';
import { storeSource } from './fixtures/source';
import type { Handover } from './handover';
import type { Missing } from './missing';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

afterEach(() => vi.clearAllMocks());

function renderBand(
  handover: Handover,
  canRead = true,
  can: Can = CAN_ALL,
  {
    answered = true,
    failure = null,
    missing = null,
  }: { answered?: boolean; failure?: ReadFailure | null; missing?: Missing | null } = {}
) {
  const simulator = createSimulatorSource();
  const { now } = simulator.getSnapshot();
  const real = storeSource(simulator, { asOf: answered ? now : null, failure }, can);
  const markRead = vi.fn(() => Promise.resolve(0));
  const source = { ...real, can, store: { ...real.store, markRead } } as DataSource;
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, can, () => {})}>
        <MemoryRouter>
          <HandoverBand handover={handover} canRead={canRead} missing={missing} />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
  return { markRead };
}

const VISIT = Date.parse('2026-12-14T18:04:00Z');
const base: Handover = {
  since: VISIT,
  fromVisit: true,
  newIssues: 4,
  returned: 2,
  notes: 3,
  maintenances: 1,
};
const hrefOf = (name: RegExp | string) => screen.getByRole('link', { name }).getAttribute('href');

describe('HandoverBand', () => {
  it('counts, links and Mark as read', () => {
    const { markRead } = renderBand(base);
    expect(screen.getByText(/Since your visit/)).toBeInTheDocument();
    expect(hrefOf('4 new issues')).toBe('/operations?since=visit');
    expect(hrefOf('2 returned to production')).toBe('/operations?since=visit&stage=back');
    // The Journal from the visit + 1 ms: since_last_visit counts what comes strictly after it.
    const since = encodeURIComponent(new Date(VISIT + 1).toISOString());
    expect(hrefOf('3 notes')).toBe(`/operations?tab=journal&kind=notes&since=${since}`);
    expect(hrefOf('1 maintenance started')).toBe(
      `/operations?tab=journal&kind=maintenances&since=${since}`
    );
    expect(hrefOf('See what changed')).toBe('/operations?since=visit');
    // Commas between the counts, no " · ".
    const band = screen.getByRole('region', { name: 'Since your visit' });
    expect(band).toHaveTextContent(
      '4 new issues, 2 returned to production, 3 notes, 1 maintenance started'
    );
    // Each number in bold, inside its link; the arrow is drawn, not read.
    expect(
      ['4 new issues', '2 returned to production', '3 notes', '1 maintenance started'].map(
        (name) => screen.getByRole('link', { name }).querySelector('strong')?.textContent
      )
    ).toEqual(['4', '2', '3', '1']);
    expect(screen.getByRole('link', { name: 'See what changed' })).toHaveTextContent(
      'See what changed →'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    expect(markRead).toHaveBeenCalledExactlyOnceWith('jdoe');
  });

  it('says why when Mark as read fails, and marks again on the next click', async () => {
    const { markRead } = renderBand(base);
    markRead.mockRejectedValueOnce(new Error('The store does not answer'));
    const button = screen.getByRole('button', { name: 'Mark as read' });
    await act(async () => void fireEvent.click(button));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not marked as read', {
      description: 'The store does not answer',
    });
    await act(async () => void fireEvent.click(button));
    expect(markRead).toHaveBeenCalledTimes(2);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('does not say "Not marked as read" of a mark that got no clear answer', async () => {
    const { markRead } = renderBand(base);
    const lost = new Unconfirmed(new Error('Failed to fetch'));
    markRead.mockRejectedValueOnce(lost);
    await act(
      async () => void fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }))
    );
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Not confirmed', {
      description: lost.message,
    });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('asks once while the store has not answered', async () => {
    const { answer, resolve } = heldAnswer<number>();
    const { markRead } = renderBand(base);
    markRead.mockReturnValueOnce(answer);
    const button = screen.getByRole('button', { name: 'Mark as read' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(markRead).toHaveBeenCalledTimes(1);
    await act(async () => resolve(VISIT));
    fireEvent.click(button);
    expect(markRead).toHaveBeenCalledTimes(2);
  });

  it('has no Mark as read on a source without a store, which keeps no visit', () => {
    renderBand(base, true, CAN_NOTHING);
    expect(screen.getByRole('link', { name: '3 notes' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('on a source with a store alone, counts the issues and the notes, and marks as read', () => {
    const { markRead } = renderBand(base, true, CAN_STORE);
    const band = screen.getByRole('region', { name: 'Since your visit' });
    expect(band).toHaveTextContent('4 new issues, 3 notes');
    expect(band).not.toHaveTextContent(/returned|maintenance/);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    expect(markRead).toHaveBeenCalledExactlyOnceWith('jdoe');
  });

  it.each([
    [true, 'No new issue or note since your visit'],
    [false, 'No new issue or note in the last 24 hours'],
  ])('with a store alone and no news, does not say "Nothing new" (a visit: %s)', (visit, said) => {
    renderBand({ ...base, fromVisit: visit, newIssues: 0, notes: 0 }, true, CAN_STORE);
    expect(screen.getByText(said)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing new|returned|maintenance/)).toBeNull();
  });

  it('is not there before the board has said when the last visit was', () => {
    renderBand(base, true, CAN_STORE, { answered: false });
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark as read' })).toBeNull();
  });

  it.each([CAN_ALL, CAN_STORE])('names a source that is stale instead of saying no news', (can) => {
    const missing = { read: { asOf: null, failure: null }, source: 'Slurm', since: null };
    const none = { ...base, newIssues: 0, returned: 0, notes: 0, maintenances: 0 };
    renderBand(none, true, can, { missing });
    const band = screen.getByRole('region', { name: 'Since your visit' });
    expect(band).toHaveTextContent('No data yet from Slurm');
    expect(band).not.toHaveTextContent(/Nothing new|No new issue/);
    cleanup();
    renderBand({ ...none, newIssues: 4 }, true, can, { missing });
    expect(screen.getByRole('link', { name: '4 new issues' })).toBeInTheDocument();
    expect(screen.queryByText('No data yet from Slurm')).toBeNull();
  });

  describe('over a store that answered, then failed', () => {
    const none = { ...base, newIssues: 0, returned: 0, notes: 0, maintenances: 0 };
    const down = (over: Partial<ReadFailure> = {}): ReadFailure => ({
      kind: 'down',
      message: 'BBUI does not answer.',
      since: 1,
      count: 2,
      refusedLogin: false,
      ...over,
    });

    it.each([CAN_ALL, CAN_STORE])('does not say that nothing is new once it is silent', (can) => {
      renderBand(none, true, can, { failure: down() });
      const band = screen.getByRole('region', { name: 'Since your visit' });
      expect(band).toHaveTextContent(/^BBUI's store has no fresh data since /);
      cleanup();
      // Its last counts are still news.
      renderBand({ ...none, notes: 3 }, true, can, { failure: down() });
      expect(screen.getByRole('link', { name: '3 notes' })).toBeInTheDocument();
      expect(screen.queryByText(/no fresh data/)).toBeNull();
    });

    it('does not say that nothing is new once it refuses the read, from the first time', () => {
      renderBand(none, true, CAN_STORE, { failure: down({ kind: 'refused', count: 1 }) });
      const band = screen.getByRole('region', { name: 'Since your visit' });
      expect(band).toHaveTextContent(/^BBUI's store has no fresh data since /);
    });

    it('names what the issues miss first, and does not count one failure', () => {
      const missing = { read: { asOf: null, failure: null }, source: 'Slurm', since: null };
      renderBand(none, true, CAN_STORE, { failure: down(), missing });
      expect(screen.getByText('No data yet from Slurm')).toBeInTheDocument();
      cleanup();
      renderBand(none, true, CAN_STORE, { failure: down({ count: 1 }) });
      expect(screen.getByText('No new issue or note since your visit')).toBeInTheDocument();
    });
  });

  it('a viewer gets plain text for notes and maintenances, and can mark as read', () => {
    const { markRead } = renderBand(base, false);
    expect(screen.getByRole('region', { name: 'Since your visit' })).toHaveTextContent(
      '4 new issues, 2 returned to production, 3 notes, 1 maintenance started'
    );
    expect(screen.queryByRole('link', { name: '3 notes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '1 maintenance started' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '4 new issues' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark as read' }));
    expect(markRead).toHaveBeenCalledExactlyOnceWith('jdoe');
  });

  it('says "Nothing new since your visit" and leaves out the 0 counts', () => {
    renderBand({ ...base, newIssues: 0, returned: 0, notes: 0, maintenances: 0 });
    expect(screen.getByText('Nothing new since your visit')).toBeInTheDocument();
    expect(screen.queryByText(/new issues|returned|notes/)).not.toBeInTheDocument();
    renderBand({ ...base, newIssues: 1, returned: 0, notes: 0, maintenances: 2 });
    expect(screen.getByRole('link', { name: '1 new issue' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2 maintenances started' })).toBeInTheDocument();
    expect(screen.queryByText(/returned/)).not.toBeInTheDocument();
  });

  it('reads "In the last 24 hours" with no record', () => {
    renderBand({ ...base, fromVisit: false });
    expect(screen.getByText(/In the last 24 hours/)).toBeInTheDocument();
    expect(screen.queryByText(/Since your visit/)).not.toBeInTheDocument();
    // The region says the same window as its text.
    expect(screen.getByRole('region', { name: 'In the last 24 hours' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Since your visit' })).not.toBeInTheDocument();
  });

  it('with no record, the Journal links open its last 24 hours, not a "since your visit"', () => {
    renderBand({ ...base, since: VISIT, fromVisit: false });
    // The Journal tags a `?since` "Since your visit": with no visit, its own period says the window.
    expect(hrefOf('3 notes')).toBe('/operations?tab=journal&kind=notes&period=24h');
    expect(hrefOf('1 maintenance started')).toBe(
      '/operations?tab=journal&kind=maintenances&period=24h'
    );
  });
});
