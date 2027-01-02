import { toast } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import { PortraitsContext, type Portraits } from '../../app/portraits';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import { readsAt } from '../../data/fixtures/snapshot';
import { formatWhen } from '../../app/time';
import type { HostClaim } from '../../data/model';
import { DataSourceProvider, type Can, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { heldAnswer } from '../../test-answer';
import { ClaimLine } from './ClaimLine';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

const MIN = 60_000;
const DEMO =
  'Kept in this tab until reload. BBUI keeps assignments in its own database in phase 2, shared by the team.';

/**
 * The line of c017 with `claim`, its store writes spied on. `since` is minutes before the
 * snapshot's time; the times the line writes follow the default preference, the browser's zone.
 */
function renderLine(
  claim: { by: string; minutesAgo: number } | null,
  {
    active = true,
    user = 'jdoe',
    can = CAN_ALL,
    answered = true,
    portraits = new Map(),
  }: {
    active?: boolean;
    user?: string;
    can?: Can;
    answered?: boolean;
    portraits?: Portraits;
  } = {}
) {
  const real = createSimulatorSource();
  const now = real.getSnapshot().now;
  const claimed = vi.fn(() => Promise.resolve(['c017']));
  const store = { ...real.store, claim: claimed, release: vi.fn(() => Promise.resolve()) };
  const snapshot = real.getSnapshot();
  const { board } = readsAt(answered ? now : null);
  const read = { ...snapshot, reads: { ...snapshot.reads, board } };
  const source = { ...real, can, store, getSnapshot: () => read } as DataSource;
  const held: HostClaim | null =
    claim === null ? null : { by: claim.by, since: now - claim.minutesAgo * MIN };
  const onTakeOver = vi.fn();
  render(
    <DataSourceProvider source={source}>
      <DirectorProvider director={real.director}>
        <RoleContext value={roleValue({ user, role: 'operator' }, can, () => {})}>
          <PortraitsContext value={portraits}>
            <ClaimLine host="c017" claim={held} active={active} onTakeOver={onTakeOver} />
          </PortraitsContext>
        </RoleContext>
      </DirectorProvider>
    </DataSourceProvider>
  );
  const since = held === null ? '' : formatWhen(held.since, now, undefined);
  return { store, onTakeOver, since };
}

describe('ClaimLine', () => {
  it(`no claim: 'Assign to me' with its tooltip`, async () => {
    const { store } = renderLine(null);
    const button = screen.getByRole('button', { name: 'Assign to me' });
    expect(button).toHaveAccessibleDescription(
      'Tells the team you handle this host. Kept by BBUI.'
    );
    expect(screen.queryByText(/Assigned to/)).toBeNull();
    fireEvent.click(button);
    expect(store.claim).toHaveBeenCalledWith(['c017'], 'jdoe', true);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('c017 is assigned to you'));
  });

  it('two clicks before the store answers send one claim, and the button keeps the focus', async () => {
    const { store } = renderLine(null);
    const { answer, resolve } = heldAnswer<string[]>();
    store.claim.mockReturnValueOnce(answer);
    const button = screen.getByRole('button', { name: 'Assign to me' });
    act(() => button.focus());
    fireEvent.click(button);
    fireEvent.click(button);
    expect(store.claim).toHaveBeenCalledTimes(1);
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
    await act(async () => resolve(['c017']));
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('c017 is assigned to you');
  });

  it("claims as the session's user, whose claim is yours", async () => {
    const { store } = renderLine(null, { user: 'alice' });
    fireEvent.click(screen.getByRole('button', { name: 'Assign to me' }));
    expect(store.claim).toHaveBeenCalledWith(['c017'], 'alice', true);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    cleanup();

    renderLine({ by: 'alice', minutesAgo: 20 }, { user: 'alice' });
    expect(screen.getByText(/^Assigned to you since/)).toBeInTheDocument();
  });

  it(`your claim: your initials, "Assigned to you since HH:MM", 'Unassign'`, async () => {
    const { store, since } = renderLine({ by: 'jdoe', minutesAgo: 20 });
    // The avatar is for the eye: the sentence says who, so a screen reader hears it once.
    expect(screen.getByText('J')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(`Assigned to you since ${since}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Unassign' }));
    expect(store.release).toHaveBeenCalledWith(['c017'], 'jdoe');
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('c017 is no longer assigned to you')
    );
    expect(store.claim).not.toHaveBeenCalled();
  });

  it(`another's claim: their initials, "Assigned to mlefevre since HH:MM", "Reassign…"`, () => {
    const { store, onTakeOver, since } = renderLine({ by: 'mlefevre', minutesAgo: 20 });
    expect(screen.getByText('M')).toBeInTheDocument();
    // The sentence has an element of its own: its text, as a browser reads or copies it, does
    // not start with the initials.
    expect(screen.getByText(`Assigned to mlefevre since ${since}`).textContent).toBe(
      `Assigned to mlefevre since ${since}`
    );
    // Reassign… asks first: the page's confirmation, not a write.
    fireEvent.click(screen.getByRole('button', { name: 'Reassign…' }));
    expect(onTakeOver).toHaveBeenCalledTimes(1);
    expect(store.claim).not.toHaveBeenCalled();
    expect(store.release).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('shows the portrait of who has one in place of their initials', () => {
    const portraits = new Map([['mlefevre', 'data:image/svg+xml,bear']]);
    renderLine({ by: 'mlefevre', minutesAgo: 20 }, { portraits });
    expect(document.querySelector('img')).toHaveAttribute('src', 'data:image/svg+xml,bear');
    expect(screen.queryByText('M')).toBeNull();
    cleanup();

    renderLine({ by: 'alice', minutesAgo: 20 }, { portraits });
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText('A')).toBeInTheDocument();
  });

  it('carries the Demo badge', async () => {
    renderLine({ by: 'mlefevre', minutesAgo: 20 });
    const badge = screen.getByText('Demo');
    fireEvent.focus(badge.closest('[tabindex="0"]')!);
    expect(await screen.findByText(DEMO)).toBeInTheDocument();
  });

  it('shows nothing while the host has nothing to handle', () => {
    renderLine({ by: 'mlefevre', minutesAgo: 20 }, { active: false });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/Assigned to/)).toBeNull();
    expect(screen.queryByText('Demo')).toBeNull();
  });

  it('shows nothing before the board has said whether someone is on it', () => {
    renderLine(null, { can: CAN_NOTHING, answered: false });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Demo')).toBeNull();
    cleanup();
    renderLine(null, { can: CAN_NOTHING });
    expect(screen.getByRole('button', { name: 'Assign to me' })).toBeInTheDocument();
  });
});
