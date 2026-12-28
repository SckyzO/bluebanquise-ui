import { toast } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { BatchRunner } from '../../components/actions/BatchRunner';
import { CAN_ALL, CAN_NOTHING, CAN_STORE } from '../../data/fixtures/can';
import type { ReadState } from '../../data/model';
import type { Can, DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { heldAnswer } from '../../test-answer';
import { setWindowWidth } from '../../test-window';
import { Operations } from '../Operations';
import {
  MINUTE,
  NOW,
  errorEvent,
  makeAlert,
  makeBoard,
  makeHost,
  HOUR,
  makeSnapshot,
} from './fixtures/ops';
import { BOARD_UNREAD, fakeSource, nowWrapper, storeSource } from './fixtures/source';
import { maintenanceNode, makeClaim } from './fixtures/stages';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

// The seeded world at NOW, held there: only Date is faked, so the source's timers run, find no
// tick due, and the waits of the tests still time out.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

function Where() {
  return <output aria-label="where">{useLocation().search}</output>;
}

const seededSource = () => createSimulatorSource(createWorld(NOW));

/** The Operations page at `url`, which opens Now unless it names another tab. */
function renderNow(
  url = '/operations',
  { role = 'operator', source = seededSource() }: { role?: Role; source?: DataSource } = {},
  page: ReactNode = <Operations />
) {
  render(
    <>
      {page}
      <Where />
    </>,
    { wrapper: nowWrapper(source, role, url) }
  );
  return source;
}

const where = () => screen.getByLabelText('where').textContent;
// A who choice by its label and its count, which jsdom names with no space between them.
const who = (label: string, count: number) =>
  screen.getByRole('radio', { name: new RegExp(`^${label}\\s?${count}$`) });
// The table, not the cards DataTable draws for a phone beside it.
const table = () => screen.getByRole('table', { name: 'Items' });
/** The node sets of the rows, in order, as the Nodes column writes them. */
const shown = () =>
  within(table())
    .queryAllByText(/./, { selector: '.font-mono' })
    .map((n) => n.textContent);
const rowOf = (nodes: string) =>
  within(table()).getByText(nodes, { selector: '.font-mono' }).closest('tr') as HTMLElement;

/** A click, and what the store's answer to it changes. */
const click = (button: HTMLElement) => act(async () => void fireEvent.click(button));

describe('NowTab', () => {
  it('?stage=taken filters, and a filter change keeps the other parameters', () => {
    renderNow('/operations?stage=taken&groupby=person');
    expect(shown()).toEqual(['c017', 'io11', 'c098']);
    // The who counts are those of the stage picked.
    expect(who('All', 3)).toBeChecked();
    expect(who('Unclaimed', 0)).toBeInTheDocument();

    fireEvent.click(who('Mine', 1));
    expect(where()).toBe('?stage=taken&groupby=person&who=mine');
    expect(shown()).toEqual(['io11']);

    fireEvent.change(screen.getByLabelText('Filter nodes, causes, people'), {
      target: { value: 'io' },
    });
    expect(where()).toBe('?stage=taken&groupby=person&who=mine&q=io');

    fireEvent.click(screen.getByRole('button', { name: 'Show all stages' }));
    expect(where()).toBe('?groupby=person&who=mine&q=io');

    // Group by is one menu at every width; back on Cause, its default, it leaves the URL.
    expect(screen.queryByRole('radiogroup', { name: 'Group by' })).not.toBeInTheDocument();
    const group = screen.getByRole('combobox', { name: 'Group by' });
    fireEvent.change(group, { target: { value: 'rack' } });
    expect(where()).toBe('?groupby=rack&who=mine&q=io');
    expect(group).toHaveDisplayValue('Group by rack');
    fireEvent.change(group, { target: { value: 'cause' } });
    expect(where()).toBe('?who=mine&q=io');
  });

  it('?who=mine shows io11 and c[211-212]', () => {
    renderNow('/operations?who=mine');
    expect(shown()).toEqual(['io11', 'c[211-212]']);
    expect(who('Mine', 2)).toBeChecked();
    expect(who('All', 12)).not.toBeChecked();
    expect(who('Unclaimed', 5)).not.toBeChecked();
    // The menu a phone shows says the same.
    const menu = screen.getByRole('combobox', { name: 'Who' });
    expect(menu).toHaveValue('mine');
    fireEvent.change(menu, { target: { value: 'all' } });
    expect(where()).toBe('');
  });

  it('?since=visit marks the new items "New" and counts "Returned since your visit"', () => {
    renderNow('/operations?since=visit');
    const news = shown().filter((nodes) => within(rowOf(nodes!)).queryByText('New') !== null);
    // c098 started before the visit, the maintenances and the returns are no issue.
    expect(news).toEqual(['c330', 'io07', 'c145', 'svc4', 'login3', 'c017', 'io11']);
    expect(screen.getByRole('button', { name: /^Returned since your visit/ })).toHaveTextContent(
      /^Returned since your visit2/
    );
    // A counter counts the rows it filters to; its line says how many are new. The band's 7 new
    // issues are Detected's 5 and Taken's 2: c098 was Taken before the visit.
    expect(screen.getByRole('link', { name: '7 new issues' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Detected/ })).toHaveTextContent(
      /^Detected55 new since your visit$/
    );
    const taken = screen.getByRole('button', { name: /^Taken/ });
    expect(taken).toHaveTextContent(/^Taken32 new since your visit$/);
    // Picking Taken shows as many rows as it says.
    fireEvent.click(taken);
    expect(shown()).toEqual(['c017', 'io11', 'c098']);
    fireEvent.click(screen.getByRole('button', { name: 'Show all stages' }));

    // Its tag takes it away: the day again.
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Since your visit, 10 Dec 17:00 UTC' })
    );
    expect(where()).toBe('');
    expect(screen.getByRole('button', { name: /^Back today/ })).toBeInTheDocument();
    expect(within(table()).queryByText('New')).not.toBeInTheDocument();
  });

  it('?since=visit with no visit reads "In the last 24 hours"', () => {
    const world = createWorld(NOW);
    world.bbui.lastVisit.delete('jdoe');
    renderNow('/operations?since=visit', { source: createSimulatorSource(world) });
    expect(screen.getByRole('button', { name: 'Remove In the last 24 hours' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^In the last 24 hours/ })).toBeInTheDocument();
    // The issue counters name the same window: c098 started more than 24 hours ago.
    expect(screen.getByRole('button', { name: /^Detected/ })).toHaveTextContent(
      /^Detected55 new in the last 24 hours$/
    );
    expect(screen.getByRole('button', { name: /^Taken/ })).toHaveTextContent(
      /^Taken32 new in the last 24 hours$/
    );
  });

  it('Take it on c145 claims it and toasts "You are on c145"', async () => {
    const source = seededSource();
    const claim = vi.spyOn(source.store, 'claim');
    renderNow('/operations', { source });
    await click(within(rowOf('c145')).getByRole('button', { name: 'Take it c145' }));
    expect(claim).toHaveBeenCalledExactlyOnceWith(['c145'], 'jdoe', false);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('You are on c145');
    // Taken now, and mine.
    expect(within(rowOf('c145')).getByText('Taken')).toBeInTheDocument();
    expect(rowOf('c145')).toHaveTextContent(/, yours/);
  });

  it('after Take it, the focus goes to the row that holds the node, as the button goes with it', async () => {
    renderNow();
    const button = within(rowOf('c145')).getByRole('button', { name: 'Take it c145' });
    button.focus();
    await click(button);
    expect(screen.queryByRole('button', { name: 'Take it c145' })).not.toBeInTheDocument();
    expect(rowOf('c145')).toHaveFocus();
  });

  it('after Take over…, the focus goes to the row too', async () => {
    renderNow();
    const button = within(rowOf('c017')).getByRole('button', { name: 'Take over… c017' });
    button.focus();
    fireEvent.click(button);
    await click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Take over' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(rowOf('c017')).toHaveFocus();
  });

  describe('while the store has not answered the claim', () => {
    /** Take it on c145, or Take over… on c017 and its answer, from a button that has the focus. */
    const claimHeld = async (node: 'c145' | 'c017') => {
      const { answer, resolve } = heldAnswer<string[]>();
      const source = seededSource();
      const claim = vi.spyOn(source.store, 'claim').mockReturnValueOnce(answer);
      // With the Shell's batches, which the issue panel reads.
      const page = (
        <BatchRunner>
          <Operations />
        </BatchRunner>
      );
      renderNow('/operations', { source }, page);
      const button = within(rowOf(node)).getByRole('button', { name: /^Take / });
      act(() => button.focus());
      await click(button);
      if (node === 'c017') {
        await click(
          within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Take over' })
        );
      }
      expect(claim).toHaveBeenCalledTimes(1);
      expect(toast.success).not.toHaveBeenCalled();
      expect(rowOf(node)).not.toHaveFocus();
      return { button, answered: () => act(async () => resolve([node])) };
    };

    it.each(['c145', 'c017'] as const)(
      'the row of %s takes the focus once it has, from the button left there',
      async (node) => {
        const { button, answered } = await claimHeld(node);
        expect(button).toHaveFocus();
        await answered();
        expect(toast.success).toHaveBeenCalledExactlyOnceWith(`You are on ${node}`);
        expect(rowOf(node)).toHaveFocus();
      }
    );

    /** Take it on `nodes`, one after the other, on a store that has answered none of them. */
    const takeAll = async (...nodes: string[]) => {
      const answers = nodes.map(() => heldAnswer<string[]>());
      const source = seededSource();
      const claim = vi.spyOn(source.store, 'claim');
      for (const { answer } of answers) claim.mockReturnValueOnce(answer);
      renderNow('/operations', { source });
      for (const node of nodes) {
        const button = within(rowOf(node)).getByRole('button', { name: `Take it ${node}` });
        act(() => button.focus());
        await click(button);
      }
      return { claim, answers };
    };

    it('Take it on another row goes once the first has answered, and its row takes the focus', async () => {
      const { claim, answers } = await takeAll('c145', 'c330');
      expect(claim).toHaveBeenCalledExactlyOnceWith(['c145'], 'jdoe', false);
      await act(async () => answers[0]!.resolve(['c145']));
      expect(claim).toHaveBeenCalledTimes(2);
      expect(claim).toHaveBeenLastCalledWith(['c330'], 'jdoe', false);
      expect(toast.success).toHaveBeenCalledExactlyOnceWith('You are on c145');
      expect(rowOf('c145')).not.toHaveFocus();
      await act(async () => answers[1]!.resolve(['c330']));
      expect(toast.success).toHaveBeenLastCalledWith('You are on c330');
      expect(rowOf('c330')).toHaveFocus();
    });

    it('a claim the store refuses does not stop the next one', async () => {
      const { claim, answers } = await takeAll('c145', 'c330');
      await act(async () => answers[0]!.reject(new Error('The store does not answer')));
      expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not saved', {
        description: 'The store does not answer',
      });
      expect(claim).toHaveBeenLastCalledWith(['c330'], 'jdoe', false);
      await act(async () => answers[1]!.resolve(['c330']));
      expect(toast.success).toHaveBeenCalledExactlyOnceWith('You are on c330');
    });

    it('a second click on a button sends one claim, under way or waiting', async () => {
      const { claim, answers } = await takeAll('c145', 'c145', 'c330', 'c330');
      await act(async () => answers[0]!.resolve(['c145']));
      await act(async () => answers[1]!.resolve(['c330']));
      expect(claim.mock.calls.map(([hosts]) => hosts)).toEqual([['c145'], ['c330']]);
    });

    it('a field, the panel or a dialog the user went to keeps the focus', async () => {
      const { answered } = await claimHeld('c145');
      const search = screen.getByLabelText('Filter nodes, causes, people');
      act(() => search.focus());
      await answered();
      expect(search).toHaveFocus();
      cleanup();
      vi.clearAllMocks();

      const other = await claimHeld('c017');
      fireEvent.click(rowOf('c330'));
      const heading = within(screen.getByRole('dialog')).getByRole('heading', { level: 2 });
      expect(heading).toHaveFocus();
      await other.answered();
      expect(heading).toHaveFocus();
      cleanup();
      vi.clearAllMocks();

      const last = await claimHeld('c145');
      fireEvent.click(screen.getByRole('button', { name: 'Add a note' }));
      const nodes = within(screen.getByRole('dialog')).getByLabelText('Nodes');
      expect(nodes).toHaveFocus();
      await last.answered();
      expect(nodes).toHaveFocus();
    });
  });

  it('after Take it, a row the filters no longer show leaves the focus to the page heading', async () => {
    renderNow('/operations?stage=detected');
    const button = within(rowOf('c145')).getByRole('button', { name: 'Take it c145' });
    button.focus();
    await click(button);
    // Taken now: out of Detected.
    expect(shown()).not.toContain('c145');
    expect(screen.getByRole('heading', { level: 1, name: 'Operations' })).toHaveFocus();
  });

  it('Take it on the part of an item nobody holds takes those nodes and names them', async () => {
    // c001 and c002 fail the same check at the same time: one item; alice is on c001.
    const hosts = ['c001', 'c002'].map((name) =>
      makeHost(name, {
        packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
        failed: ['ssh_check_dmesg_errors'],
      })
    );
    const fake = fakeSource(
      makeSnapshot({
        hosts,
        events: hosts.map((h) => errorEvent(h.name, NOW - 10 * MINUTE, ['ssh_check_dmesg_errors'])),
        board: makeBoard({ claims: [makeClaim('c-1', ['c001'], 'alice')] }),
      })
    );
    const claim = vi.fn((taken: string[]) => Promise.resolve(taken));
    const source = { ...fake.source, store: { ...fake.source.store, claim } } as DataSource;
    renderNow('/operations?groupby=person', { source });
    expect(shown()).toEqual(['c001', 'c002']);
    await click(within(rowOf('c002')).getByRole('button', { name: 'Take it c002' }));
    expect(claim).toHaveBeenCalledExactlyOnceWith(['c002'], 'jdoe', false);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('You are on c002');
  });

  it('Take it toasts the nodes the store took: a race left one to someone else', async () => {
    const hosts = ['c001', 'c002'].map((name) =>
      makeHost(name, {
        packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
        failed: ['ssh_check_dmesg_errors'],
      })
    );
    const fake = fakeSource(
      makeSnapshot({
        hosts,
        events: hosts.map((h) => errorEvent(h.name, NOW - 10 * MINUTE, ['ssh_check_dmesg_errors'])),
      })
    );
    // The board says both are free; alice took c001 before the write reached the store.
    const claim = vi.fn(() => Promise.resolve(['c002']));
    const source = { ...fake.source, store: { ...fake.source.store, claim } } as DataSource;
    renderNow('/operations', { source });
    await click(within(rowOf('c[001-002]')).getByRole('button', { name: 'Take it c[001-002]' }));
    expect(claim).toHaveBeenCalledExactlyOnceWith(['c001', 'c002'], 'jdoe', false);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('You are on c002');

    // Nothing left to take: the toast does not say "You are on", and it warns, it does not succeed.
    claim.mockResolvedValueOnce([]);
    await click(within(rowOf('c[001-002]')).getByRole('button', { name: 'Take it c[001-002]' }));
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith('Already taken: c[001-002]');
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('Take over… asks first, then takes every node', async () => {
    const source = seededSource();
    const claim = vi.spyOn(source.store, 'claim');
    renderNow('/operations', { source });
    fireEvent.click(within(rowOf('c017')).getByRole('button', { name: 'Take over… c017' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('mlefevre is on c017 since 08:40 UTC. Take over?');
    expect(claim).not.toHaveBeenCalled();

    await click(within(dialog).getByRole('button', { name: 'Take over' }));
    expect(claim).toHaveBeenCalledExactlyOnceWith(['c017'], 'jdoe', true);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('You are on c017');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(rowOf('c017')).toHaveTextContent(/, yours/);
  });

  it('Take over… names every holder, and Cancel sends nothing', async () => {
    const source = seededSource();
    source.store.claim(['c211'], 'alice', true);
    source.store.claim(['c212'], 'mlefevre', true);
    const claim = vi.spyOn(source.store, 'claim');
    renderNow('/operations', { source });
    fireEvent.click(
      within(rowOf('c[211-212]')).getByRole('button', { name: 'Take over… c[211-212]' })
    );
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('alice and mlefevre are on these nodes. Take over?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(claim).not.toHaveBeenCalled();
  });

  it('a role change closes Take over… and sends nothing', async () => {
    const source = seededSource();
    const claim = vi.spyOn(source.store, 'claim');
    function Harness() {
      const [role, set] = useState<Role>('operator');
      return (
        <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, set)}>
          <Operations />
          <button onClick={() => set('viewer')}>Be a viewer</button>
          <button onClick={() => set('operator')}>Be an operator</button>
        </RoleContext>
      );
    }
    renderNow('/operations', { source }, <Harness />);
    fireEvent.click(within(rowOf('c017')).getByRole('button', { name: 'Take over… c017' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Be a viewer'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByText('Be an operator'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(claim).not.toHaveBeenCalled();
  });

  it('a viewer reads no free text, and their Take it is disabled', () => {
    renderNow('/operations', { role: 'viewer' });
    expect(rowOf('c098')).toHaveTextContent('Slurm: drained');
    expect(rowOf('c098')).not.toHaveTextContent(/IB link flapping/);
    expect(within(rowOf('c145')).getByRole('button', { name: 'Take it c145' })).toBeDisabled();
    // A search for the hidden reason finds nothing.
    fireEvent.change(screen.getByLabelText('Filter nodes, causes, people'), {
      target: { value: 'flapping' },
    });
    expect(shown()).toEqual([]);
  });

  it('on a source without a store, an operator reads the reasons and has no Action column', () => {
    renderNow('/operations', { source: { ...seededSource(), can: CAN_NOTHING } });
    expect(rowOf('c098')).toHaveTextContent(/IB link flapping/);
    expect(within(table()).queryByRole('columnheader', { name: 'Action' })).toBeNull();
    expect(within(table()).queryByRole('button', { name: /^Take / })).toBeNull();
  });

  it.each(['', '?stage=back'])(
    'on a source with a store alone, "%s" shows three stages and no return',
    (query) => {
      renderNow(`/operations${query}`, { source: { ...seededSource(), can: CAN_STORE } });
      const stages = within(screen.getByRole('group', { name: 'Stages' })).getAllByRole('button');
      expect(stages.map((stage) => stage.textContent)).toEqual([
        expect.stringMatching(/^Detected5/),
        expect.stringMatching(/^Taken3/),
        expect.stringMatching(/^In maintenance2/),
      ]);
      // No stage is picked, and no row is of a stage that has no counter.
      expect(screen.queryByRole('button', { name: 'Show all stages' })).toBeNull();
      expect(who('All', 10)).toBeChecked();
      expect(shown()).toHaveLength(10);
      expect(within(table()).queryByText('Back today')).toBeNull();
    }
  );

  describe('on a source with a store', () => {
    const whoCell = (nodes: string) => within(rowOf(nodes)).getAllByRole('cell')[4]!;
    const updateCell = (nodes: string) => within(rowOf(nodes)).getAllByRole('cell')[5]!;
    const noTake = () =>
      expect(within(table()).queryByRole('button', { name: /^Take / })).toBeNull();

    it('before its board has answered, says of no row that nobody is on it', () => {
      renderNow('/operations', { source: storeSource(seededSource()) });
      expect(shown()).toHaveLength(10);
      expect(whoCell('c330')).toHaveTextContent('—unknown');
      expect(updateCell('c330')).toHaveTextContent('—unknown');
      // Who started a maintenance comes from Supervision.
      expect(whoCell('g013')).toHaveTextContent(/started by/);
      expect(within(table()).queryByText('nobody')).toBeNull();
      noTake();
      // No band over the tab, whose news it would count from no visit.
      expect(screen.queryByRole('region', { name: /^(Since|In the last)/ })).toBeNull();
      // Writing waits for nothing.
      expect(screen.getByRole('button', { name: 'Add a note' })).toBeEnabled();
    });

    it('counts no row as mine or unclaimed then, and says what it waits for', () => {
      renderNow('/operations?stage=maintenance&who=unclaimed', {
        source: storeSource(seededSource()),
      });
      expect(shown()).toEqual([]);
      expect(within(table()).getByText("No data yet from BBUI's store")).toBeInTheDocument();
      expect(within(table()).getByText("No answer yet from BBUI's store.")).toBeInTheDocument();
      expect(screen.getByRole('radio', { name: 'Unclaimed' })).toBeChecked();
      expect(screen.getByRole('radio', { name: 'Mine' })).toBeInTheDocument();
      expect(who('All', 2)).toBeInTheDocument();
      expect(
        within(screen.getByRole('combobox', { name: 'Who' }))
          .getAllByRole('option')
          .map((o) => o.textContent)
      ).toEqual(['All (2)', 'Mine', 'Unclaimed']);
      expect(screen.getByRole('button', { name: /^Taken/ })).toHaveTextContent(
        "Taken—No answer yet from BBUI's store."
      );
    });

    it('with ?since=visit, counts nothing as new since a visit that it has not said', () => {
      // The seeded issues are younger than a day, but for c098: with no visit, news of 24 hours.
      renderNow('/operations?since=visit', { source: storeSource(seededSource()) });
      expect(screen.getByRole('button', { name: /^Detected/ })).toHaveTextContent(
        /^Detected88 nodes, oldest /
      );
      expect(document.body).not.toHaveTextContent(/since your visit|in the last 24 hours/i);
      expect(within(table()).queryByText('New')).toBeNull();
      cleanup();
      renderNow('/operations?since=visit', { source: { ...seededSource(), can: CAN_STORE } });
      expect(screen.getByText('Since your visit, 10 Dec 17:00 UTC')).toBeInTheDocument();
    });

    describe('with an old Slurm too, before its board has answered', () => {
      const emptyOf = (query: string) => {
        const source = seededSource();
        const snapshot = source.getSnapshot();
        const slurm = { ...snapshot.sources.slurm, asOf: NOW - HOUR };
        const old = { ...snapshot, sources: { ...snapshot.sources, slurm } };
        renderNow(`/operations?${query}`, {
          source: storeSource({ ...source, getSnapshot: () => old }),
        });
        expect(shown()).toEqual([]);
        return within(table());
      };

      it.each(['stage=maintenance&who=unclaimed', 'stage=maintenance&q=alice', 'who=mine'])(
        'names the store that alone leaves "%s" empty',
        (query) => {
          const empty = emptyOf(query);
          expect(empty.getByText("No data yet from BBUI's store")).toBeInTheDocument();
        }
      );

      it('names Slurm where it may have had a row', () => {
        const empty = emptyOf('stage=taken&who=mine');
        expect(empty.getByText('Slurm has no fresh data since 08:00 UTC')).toBeInTheDocument();
      });
    });

    it('once it has answered, keeps the holders while its reads fail', () => {
      const failure = {
        kind: 'down',
        message: 'BBUI does not answer.',
        since: NOW - MINUTE,
        count: 3,
        refusedLogin: false,
      } as const;
      renderNow('/operations', {
        source: storeSource(seededSource(), { asOf: NOW - 2 * MINUTE, failure }),
      });
      expect(whoCell('io11')).toHaveTextContent('you');
      expect(whoCell('c330')).toHaveTextContent('nobody');
      expect(within(rowOf('c330')).getByRole('button', { name: 'Take it c330' })).toBeEnabled();
      expect(who('Unclaimed', 5)).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Since your visit' })).toBeInTheDocument();
    });

    it('says nothing of the board of a source that has none', () => {
      renderNow('/operations', { source: storeSource(seededSource(), BOARD_UNREAD, CAN_NOTHING) });
      const never = document.body.textContent;
      cleanup();
      expect(never).not.toMatch(/BBUI's store|No data yet/);
      // The same page as with a board that answered with nothing.
      const source = seededSource();
      const snapshot = { ...source.getSnapshot(), board: makeBoard() };
      const empty = { ...source, can: CAN_NOTHING, getSnapshot: () => snapshot };
      renderNow('/operations', { source: empty });
      expect(document.body.textContent).toBe(never);
    });
  });

  it('says of a maintenance that its record is old once the store no longer answers', () => {
    const maintenance = { since: NOW - 2 * HOUR, by: 'alice', reason: 'PSU swap' };
    const { host, detail } = maintenanceNode('c301', maintenance, { record: NOW - HOUR });
    const failure = {
      kind: 'down',
      message: 'BBUI does not answer.',
      since: NOW - MINUTE,
      count: 2,
      refusedLogin: false,
    } as const;
    const seen = (store: ReadState) => {
      const read = { ...detail, reads: { ...detail.reads, store } };
      const { source } = fakeSource(makeSnapshot({ hosts: [host] }), () => read);
      const [table, card] = [1920, 390].map((width) => {
        setWindowWidth(width);
        renderNow('/operations', { source });
        const text =
          width === 390
            ? screen.getByRole('list', { name: 'Items' }).textContent
            : rowOf('c301').textContent;
        cleanup();
        return text;
      });
      // A phone's card says it as the row does.
      const says = (text: string | null) => /Could not refresh: .+?\./.exec(text ?? '')?.[0];
      expect(says(card!)).toBe(says(table!));
      return table;
    };
    expect(seen({ asOf: NOW, failure })).toContain('Could not refresh: BBUI does not answer.');
    // Never read, nothing of it is on screen to be old.
    expect(seen({ asOf: null, failure })).not.toContain('Could not refresh');
    expect(seen({ asOf: NOW, failure: null })).not.toContain('Could not refresh');
  });

  describe('with one-node maintenances ready to finish', () => {
    // c301 and c302 are ready, alice on c302; c303 has nothing written yet.
    const since = NOW - 2 * HOUR;
    const done = { record: since + MINUTE, probed: since + 2 * MINUTE };
    const nodes = [
      maintenanceNode('c301', { since, by: 'alice', reason: 'PSU swap' }, done),
      maintenanceNode('c302', { since, by: 'alice', reason: 'DIMM swap' }, done),
      maintenanceNode('c303', { since, by: 'alice', reason: 'Fan swap' }),
    ];
    const snapshot = makeSnapshot({
      hosts: nodes.map((n) => n.host),
      board: makeBoard({ claims: [makeClaim('c-1', ['c302'], 'alice')] }),
    });
    const renderWith = (can: Can, role: Role = 'operator') => {
      const { source } = fakeSource(
        snapshot,
        (name) => nodes.find((n) => n.host.name === name)?.detail ?? null
      );
      renderNow('/operations', { role, source: { ...source, can } });
    };
    /** What the last cell of a row offers: its buttons and links by name. */
    const offered = (nodes: string) => {
      const row = within(rowOf(nodes).lastElementChild as HTMLElement);
      return [...row.queryAllByRole('button'), ...row.queryAllByRole('link')].map((el) =>
        el.getAttribute('aria-label')
      );
    };
    const readyLine = () => screen.getByRole('button', { name: /^In maintenance/ });

    it('offers Finish on each where the source can act', () => {
      renderWith(CAN_ALL);
      expect(['c301', 'c302', 'c303'].map(offered)).toEqual([['Finish c301'], ['Finish c302'], []]);
      expect(readyLine()).toHaveTextContent('3 nodes, 2 ready to finish');
    });

    it.each<Role>(['operator', 'viewer'])(
      'offers no Finish to a role of %s on a source with a store alone, and still says they are ready',
      (role) => {
        renderWith(CAN_STORE, role);
        // Taking over is the store's: it stays on the node someone else holds.
        expect(['c301', 'c302', 'c303'].map(offered)).toEqual([[], ['Take over… c302'], []]);
        // The row with nothing to offer ends as any other with no action.
        const last = (nodes: string) => rowOf(nodes).lastElementChild!.outerHTML;
        expect(last('c301')).toBe(last('c303'));
        expect(readyLine()).toHaveTextContent('3 nodes, 2 ready to finish');
      }
    );

    it('has no Action column on a source that only reads', () => {
      renderWith(CAN_NOTHING);
      expect(['c301', 'c302', 'c303'].map(offered)).toEqual([[], [], []]);
      expect(within(table()).queryByRole('columnheader', { name: 'Action' })).toBeNull();
    });
  });

  it('a stale Slurm shows its notice, and no drain row', () => {
    // The Slurm worker stuck 10 minutes ago: the packs' data says so, through the normalizer.
    const world = createWorld(NOW);
    world.packs.slurm.asOf = NOW - 10 * MINUTE;
    world.packs.slurm.frozen = true;
    renderNow('/operations', { source: createSimulatorSource(world) });
    const notice = screen.getByText(
      'Slurm has no fresh data since 08:50 UTC: drains and downs are left out until it answers.'
    );
    expect(notice.closest('li')).toHaveTextContent('Stale, updated 10 minutes ago');
    // c098 is in the list as drained: Slurm says nothing fresh about it.
    expect(shown()).not.toContain('c098');
    expect(shown()).toContain('c017');
  });

  it.each([
    ['', 'Slurm has no fresh data since 08:00 UTC'],
    ['?stage=taken', 'Slurm has no fresh data since 08:00 UTC'],
    // Supervision has fresh data, and still not all that Now reads.
    ['?stage=maintenance', 'Slurm has no fresh data since 08:00 UTC'],
    ['?stage=back', 'Slurm has no fresh data since 08:00 UTC'],
  ])('with an old Slurm and no row, "%s" does not say that there is nothing', (query, title) => {
    const snapshot = makeSnapshot();
    const slurm = { ...snapshot.sources.slurm, asOf: NOW - HOUR };
    const sources = { ...snapshot.sources, slurm };
    renderNow(`/operations${query}`, { source: fakeSource({ ...snapshot, sources }).source });
    expect(within(table()).getByText(title)).toBeInTheDocument();
    expect(screen.queryByText('Nothing to handle')).toBeNull();
    const counts = ['Detected', 'Taken', 'In maintenance', 'Back today'].map(
      (name) => screen.getByRole('button', { name: new RegExp(`^${name}`) }).textContent
    );
    expect(counts).toEqual([
      'Detected—Slurm data is stale',
      'Taken—Slurm data is stale',
      'In maintenance00 nodes',
      'Back today00 nodes',
    ]);
  });

  describe('with hosts that have no rack', () => {
    // One cause on every node: one item, which Group by rack splits.
    const failing = (racks: Record<string, string | null>) => {
      const hosts = Object.entries(racks).map(([name, rack]) =>
        makeHost(name, {
          rack,
          packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
          failed: ['ssh_check_dmesg_errors'],
        })
      );
      const events = hosts.map((h) =>
        errorEvent(h.name, NOW - 10 * MINUTE, ['ssh_check_dmesg_errors'])
      );
      return fakeSource(makeSnapshot({ hosts, events })).source;
    };
    const groupBy = () => screen.getByRole('combobox', { name: 'Group by' });
    const choices = () =>
      within(groupBy())
        .getAllByRole('option')
        .map((o) => o.textContent);

    it('offers no "Group by rack" when no host has one, and reads ?groupby=rack as cause', () => {
      renderNow('/operations?groupby=rack', { source: failing({ c001: null, c002: null }) });
      expect(choices()).toEqual(['Group by cause', 'Group by person']);
      expect(groupBy()).toHaveValue('cause');
      expect(shown()).toEqual(['c[001-002]']);
    });

    it('keeps a node with no rack among others in a last row', () => {
      renderNow('/operations?groupby=rack', {
        source: failing({ c001: null, c002: 'r01', c003: 'r02', c004: null }),
      });
      expect(choices()).toEqual(['Group by cause', 'Group by person', 'Group by rack']);
      expect(groupBy()).toHaveValue('rack');
      expect(shown()).toEqual(['c002', 'c003', 'c[001,004]']);
      expect(screen.queryByText(/null/)).not.toBeInTheDocument();
    });
  });

  it('the host-less line links to /alerts, under the table', () => {
    renderNow();
    const link = screen.getByRole('link', { name: 'Alerts' });
    expect(link).toHaveAttribute('href', '/alerts');
    expect(link.parentElement).toHaveTextContent(/^1 firing alert is not about a host: Alerts$/);
    expect(table().compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('counts the host-less alerts that fire, and says nothing with none', () => {
    const alerts = ['Watchdog', 'TargetDown', 'InfoInhibitor'].map((name) =>
      makeAlert({ name, host: null })
    );
    const pending = makeAlert({ name: 'PrometheusDown', host: null, state: 'pending' });
    renderNow('/operations', {
      source: fakeSource(makeSnapshot({ alerts: [...alerts, pending] })).source,
    });
    expect(screen.getByRole('link', { name: 'Alerts' }).parentElement).toHaveTextContent(
      /^3 firing alerts are not about a host: Alerts$/
    );
  });

  it('says nothing about host-less alerts when none fires', () => {
    const pending = makeAlert({ name: 'PrometheusDown', host: null, state: 'pending' });
    renderNow('/operations', { source: fakeSource(makeSnapshot({ alerts: [pending] })).source });
    expect(screen.queryByText(/not about a host/)).not.toBeInTheDocument();
  });

  it('says "Nothing to handle" with its sentence', () => {
    renderNow('/operations', { source: fakeSource(makeSnapshot()).source });
    expect(within(table()).getByText('Nothing to handle')).toBeInTheDocument();
    expect(
      within(table()).getByText(
        'No node is in error, drained, down or in maintenance, and no alert fires on a host.'
      )
    ).toBeInTheDocument();
    expect(within(table()).queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('filters that hide every row offer Clear filters, which keeps the grouping and the window', () => {
    renderNow('/operations?since=visit&groupby=rack&who=mine&stage=detected&q=io');
    expect(shown()).toEqual([]);
    expect(within(table()).queryByText('Nothing to handle')).toBeNull();
    fireEvent.click(within(table()).getByRole('button', { name: 'Clear filters' }));
    expect(where()).toBe('?since=visit&groupby=rack');
    expect(shown()).toHaveLength(12);
  });
});
