import { toast } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wholeDetail } from '../../data/fixtures/hosts';
import { setWindowWidth } from '../../test-window';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { BatchRunner } from '../../components/actions/BatchRunner';
import { jobOf } from '../../components/actions/fixtures/dialog';
import { CAN_NOTHING } from '../../data/fixtures/can';
import type { DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { silence } from '../../sim/alerts';
import { addNote, claimHosts } from '../../sim/bbui';
import { createWorld, type World } from '../../sim/world';
import { heldAnswer } from '../../test-answer';
import { Operations } from '../Operations';
import { errorEvent, HOUR, MINUTE, NOW } from './fixtures/ops';
import { nowWrapper, storeSource } from './fixtures/source';
import { nextStep, stepsOfHosts } from './stages';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

// Only Date is faked, at the world's time: the source's timers run, find no tick due, and the world
// stays as the test made it.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

/** 11:20 UTC. */
const AT = Date.UTC(2026, 11, 11, 11, 20);
const RACK = ['c301', 'c302', 'c303', 'c304'];
const TITLE = 'HostPhysicalComponentTooHot';

/** The seeded world at 11:20, with HostPhysicalComponentTooHot firing on c[301-304] since 11:08. */
function rackWorld(): World {
  const world = createWorld(AT);
  RACK.forEach((host, i) =>
    world.alerts.push({
      name: TITLE,
      severity: 'critical',
      host,
      summary: `CPU temperature ${91 - i} °C`,
      since: AT - 12 * MINUTE,
      state: 'firing',
      derived: false,
    })
  );
  return world;
}

function Where() {
  return <output aria-label="where">{useLocation().search}</output>;
}

/**
 * The Operations page at `url`, on `world` held at its time, with the Shell's batches. `wrap`
 * bends the simulator's source, to spy on it or to stub a pack.
 */
function renderAt(
  url: string,
  {
    world = rackWorld(),
    role = 'operator',
    wrap = (source) => source,
    user,
  }: { world?: World; role?: Role; wrap?: (source: DataSource) => DataSource; user?: string } = {}
) {
  vi.setSystemTime(world.now);
  const source = wrap(createSimulatorSource(world));
  render(
    <BatchRunner>
      <Operations />
      <Where />
    </BatchRunner>,
    { wrapper: nowWrapper(source, role, url, user) }
  );
  return source;
}

const where = () => screen.getByLabelText('where').textContent;
const panel = (name = TITLE) => screen.getByRole('dialog', { name });
const headingOf = (dialog: HTMLElement) => within(dialog).getByRole('heading', { level: 2 });
// Now's table, not the cards DataTable draws for a phone beside it.
const rowOf = (nodes: string) =>
  within(screen.getByRole('table', { name: 'Items' }))
    .getByText(nodes, { selector: '.font-mono' })
    .closest('tr') as HTMLElement;
const nodesTable = (dialog: HTMLElement) => within(dialog).getByRole('table', { name: 'Nodes' });
/** The nodes the menus act on: the checked ones. */
const checkedIn = (dialog: HTMLElement) =>
  // DataTable draws the table and the cards of a phone: each node has a box in both.
  [
    ...new Set(
      within(dialog)
        .queryAllByRole('checkbox', { name: /^Select row /, checked: true })
        .map((box) => box.getAttribute('aria-label')!.replace('Select row ', ''))
    ),
  ];
/** The Cause cell of `host`'s row: the third, after the checkbox and the node. */
const causeCell = (table: HTMLElement, host: string) =>
  within(within(table).getByText(host).closest('tr')!).getAllByRole('cell')[2]!;
const openActions = (dialog: HTMLElement) => {
  fireEvent.click(within(dialog).getByRole('button', { name: /^Actions/ }));
  return within(screen.getByRole('menu', { name: 'Host actions' }));
};
/** A click, and what the store's answer to it changes. */
const click = (button: HTMLElement) => act(async () => void fireEvent.click(button));
const claimsOf = (source: DataSource) =>
  RACK.map((host) => source.getSnapshot().board.claimByHost.get(host)?.by ?? null);
const pageHeading = () => screen.getByRole('heading', { level: 1, name: 'Operations' });
const simHost = (world: World, name: string) => world.hosts.find((h) => h.inv.name === name)!;

describe('IssuePanel', () => {
  it('a row click opens it with ?issue=c330; Escape closes it and focuses the row', () => {
    renderAt('/operations', { world: createWorld(NOW) });
    fireEvent.click(rowOf('c330'));
    expect(where()).toBe('?issue=c330');
    const dialog = screen.getByRole('dialog');
    // Non-modal: the table stays in reach beside it.
    expect(dialog).not.toHaveAttribute('aria-modal');
    expect(headingOf(dialog)).toHaveFocus();
    expect(checkedIn(dialog)).toEqual(['c330']);

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(where()).toBe('');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(rowOf('c330')).toHaveFocus();

    // Enter on the row opens it again.
    fireEvent.keyDown(rowOf('c330'), { key: 'Enter' });
    expect(where()).toBe('?issue=c330');
  });

  it('a click on another row switches it; Close gives the focus to that row', () => {
    renderAt('/operations?issue=c330', { world: createWorld(NOW) });
    const first = screen.getByRole('dialog').getAttribute('aria-labelledby');
    fireEvent.click(rowOf('c145'));
    expect(where()).toBe('?issue=c145');
    const dialogs = screen.getAllByRole('dialog');
    expect(dialogs).toHaveLength(1);
    // The same panel, on c145's item now, its heading with the focus.
    expect(dialogs[0]).toHaveAttribute('aria-labelledby', first);
    expect(checkedIn(dialogs[0])).toEqual(['c145']);
    expect(headingOf(dialogs[0])).toHaveFocus();

    fireEvent.click(within(dialogs[0]).getByRole('button', { name: 'Close drawer' }));
    expect(where()).toBe('');
    expect(rowOf('c145')).toHaveFocus();
  });

  it('a part of an item, grouped by person, opens the whole item, and gets the focus back', () => {
    const world = rackWorld();
    claimHosts(world, ['c301'], 'mlefevre', false, AT - 5 * MINUTE);
    renderAt('/operations?groupby=person', { world });
    fireEvent.click(rowOf('c[302-304]'));
    expect(where()).toBe('?groupby=person&issue=c302');
    expect(checkedIn(panel())).toEqual(RACK);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(rowOf('c[302-304]')).toHaveFocus();
  });

  it('Escape on a panel whose row is not on the page gives the focus to the page heading', () => {
    // Opened from the address, on a node the stage filter leaves out of the table.
    renderAt('/operations?stage=taken&issue=c330', { world: createWorld(NOW) });
    expect(
      within(screen.getByRole('table', { name: 'Items' })).queryByText('c330', {
        selector: '.font-mono',
      })
    ).toBeNull();
    expect(headingOf(screen.getByRole('dialog'))).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(where()).toBe('?stage=taken');
    expect(pageHeading()).toHaveFocus();
  });

  it('the header reads "4 nodes, since 11:08 (12 min), unassigned", or "3 of 4 nodes assigned to mlefevre since 09:10"', () => {
    renderAt('/operations?issue=c302');
    expect(headingOf(panel())).toHaveTextContent(TITLE);
    expect(panel()).toHaveTextContent('Critical');
    expect(panel()).toHaveTextContent('4 nodes, since 11:08 UTC (12 min), unassigned');
    cleanup();

    const world = rackWorld();
    claimHosts(world, ['c301', 'c302', 'c303'], 'mlefevre', false, Date.UTC(2026, 11, 11, 9, 10));
    renderAt('/operations?issue=c302', { world });
    expect(panel()).toHaveTextContent('3 of 4 nodes assigned to mlefevre since 09:10 UTC');
  });

  it("Assign to me claims the item as the session's user", async () => {
    const source = renderAt('/operations?issue=c301', { user: 'alice' });
    await click(within(panel()).getByRole('button', { name: 'Assign to me' }));
    expect(claimsOf(source)).toEqual(['alice', 'alice', 'alice', 'alice']);
  });

  it('Assign to me, Reassign… and Unassign', async () => {
    // mlefevre is on three of the four: Assign to me takes the fourth.
    let world = rackWorld();
    claimHosts(world, ['c301', 'c302', 'c303'], 'mlefevre', false, AT - HOUR);
    let source = renderAt('/operations?issue=c301', { world });
    expect(within(panel()).queryByRole('button', { name: 'Unassign' })).toBeNull();
    expect(within(panel()).queryByRole('button', { name: 'Reassign…' })).toBeNull();
    const take = within(panel()).getByRole('button', { name: 'Assign to me' });
    act(() => take.focus());
    await click(take);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('c304 is assigned to you');
    expect(claimsOf(source)).toEqual(['mlefevre', 'mlefevre', 'mlefevre', 'jdoe']);
    // Mine now: Unassign takes the place of Assign to me, and the focus.
    expect(within(panel()).queryByRole('button', { name: 'Assign to me' })).toBeNull();
    const done = within(panel()).getByRole('button', { name: 'Unassign' });
    expect(done).toHaveFocus();
    expect(panel()).toHaveTextContent('4 nodes assigned to mlefevre and you since');

    // Unassign lets go of mine only.
    await click(done);
    expect(toast.success).toHaveBeenLastCalledWith('c304 is no longer assigned to you');
    expect(claimsOf(source)).toEqual(['mlefevre', 'mlefevre', 'mlefevre', null]);
    expect(within(panel()).getByRole('button', { name: 'Assign to me' })).toHaveFocus();
    cleanup();

    // Every node someone else's: Reassign… asks first.
    world = rackWorld();
    claimHosts(world, RACK, 'mlefevre', false, Date.UTC(2026, 11, 11, 9, 10));
    source = renderAt('/operations?issue=c301', { world });
    expect(within(panel()).queryByRole('button', { name: 'Assign to me' })).toBeNull();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Reassign…' }));
    const ask = screen.getByRole('alertdialog');
    expect(ask).toHaveTextContent(
      'c[301-304] have been assigned to mlefevre since 09:10 UTC. Reassign them to you?'
    );
    await click(within(ask).getByRole('button', { name: 'Reassign' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(claimsOf(source)).toEqual(['jdoe', 'jdoe', 'jdoe', 'jdoe']);
    expect(within(panel()).getByRole('button', { name: 'Unassign' })).toHaveFocus();
  });

  it('every node starts checked; the menus apply to the checked ones', () => {
    renderAt('/operations?issue=c301');
    const dialog = panel();
    const table = nodesTable(dialog);
    for (const host of RACK) {
      expect(within(table).getByRole('checkbox', { name: `Select row ${host}` })).toBeChecked();
    }
    expect(checkedIn(dialog)).toEqual(RACK);
    const c301 = within(table).getByText('c301').closest('tr')!;
    expect(within(c301).getByRole('link', { name: 'c301' })).toHaveAttribute('href', '/hosts/c301');

    fireEvent.click(within(table).getByRole('checkbox', { name: 'Select row c302' }));
    expect(checkedIn(dialog)).toEqual(['c301', 'c303', 'c304']);
    fireEvent.click(openActions(dialog).getByRole('menuitem', { name: /^Drain…/ }));
    const drain = screen.getByRole('dialog', { name: 'Drain 3 nodes' });
    expect(
      within(within(drain).getByRole('list', { name: 'Nodes' })).getAllByRole('listitem')
    ).toHaveLength(3);
    fireEvent.click(within(drain).getByRole('button', { name: 'Cancel' }));

    // None checked: the controls say why they are disabled.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));
    expect(checkedIn(dialog)).toEqual([]);
    for (const name of ['Probe now', 'Power', 'Actions']) {
      const control = within(dialog).getByRole('button', { name });
      expect(control).toBeDisabled();
      expect(control.parentElement).toHaveAccessibleDescription('Check a node to act on it.');
    }
  });

  it("one line per node: the cause's label, its summary a hover away, and no pages", () => {
    renderAt('/operations?issue=c301');
    const table = nodesTable(panel());
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent)
    ).toEqual([expect.anything(), 'Node', 'Cause', 'Slurm', 'Jobs', 'Power', 'Who']);
    // Not the summary, which names the node again: it is in the title, for an operator.
    const cause = causeCell(table, 'c301');
    expect(cause).toHaveTextContent(/^HostPhysicalComponentTooHot$/);
    expect(cause.firstElementChild).toHaveAttribute(
      'title',
      'HostPhysicalComponentTooHot: CPU temperature 91 °C'
    );
    // An item is a rack at most: every node on one page, and no footer to page it.
    expect(within(panel()).queryByText(/^Showing/)).toBeNull();
    expect(within(panel()).queryByRole('button', { name: 'Next page' })).toBeNull();
  });

  it('follows the density of Customize', () => {
    renderAt('/operations?issue=c301');
    expect(nodesTable(panel()).closest('[data-density]')).toBeNull();
  });

  it('from 1920 px, a wider panel with a column for the causes; under, the causes under the names', () => {
    renderAt('/operations?issue=c301');
    const headers = () =>
      within(nodesTable(panel()))
        .getAllByRole('columnheader')
        .map((th) => th.textContent);
    const node = () => within(nodesTable(panel())).getByText('c301').closest('td')!;
    expect(panel()).toHaveClass('w-[64rem]');
    act(() => setWindowWidth(2400));
    expect(panel()).toHaveClass('w-[80rem]');
    expect(headers()).toContain('Cause');
    expect(node()).toHaveTextContent(/^c301$/);

    act(() => setWindowWidth(1919));
    expect(panel()).toHaveClass('w-[45rem]');
    expect(headers()).toEqual([expect.anything(), 'Node', 'Slurm', 'Jobs', 'Power', 'Who']);
    expect(node()).toHaveTextContent(/^c301HostPhysicalComponentTooHot$/);
    expect(node().lastElementChild).toHaveAttribute(
      'title',
      'HostPhysicalComponentTooHot: CPU temperature 91 °C'
    );
  });

  it('has a Node column as wide as its longest name', () => {
    renderAt('/operations?issue=login3', { world: createWorld(NOW) });
    // After the checkbox's.
    const node = nodesTable(screen.getByRole('dialog')).querySelectorAll('col')[1]!;
    expect(node.style.width).toBe('5.15rem');
  });

  it('on a phone, a node is its name and its Slurm state, then its cause, its jobs and who', () => {
    setWindowWidth(390);
    renderAt('/operations?issue=c211');
    const nodes = within(panel('DIMM B2 swap')).getByRole('list', { name: 'Nodes' });
    const card = nodes.querySelector<HTMLElement>('li[data-row-key="c211"]')!;
    expect(card).toHaveTextContent(/^c211\s*Drained\s*Step 5: End maintenance · 0 jobs · you$/);
    expect(within(card).getByRole('link', { name: 'c211' })).toHaveAttribute('href', '/hosts/c211');
    fireEvent.click(within(card).getByRole('checkbox', { name: 'Select row c211' }));
    expect(checkedIn(panel('DIMM B2 swap'))).toEqual(['c212']);
  });

  it('on a phone, a viewer reads no free text in the panel', () => {
    setWindowWidth(390);
    renderAt('/operations?issue=c098', { role: 'viewer' });
    const nodes = within(screen.getByRole('dialog')).getByRole('list', { name: 'Nodes' });
    expect(nodes).toHaveTextContent(/^c098\s*Drained\s*Slurm: drained · \d+ jobs? · /);
    expect(document.body.innerHTML).not.toContain('IB link');
  });

  it('a node that leaves the item leaves the selection; one that joins starts checked', () => {
    const world = rackWorld();
    const source = renderAt('/operations?issue=c301', { world });
    const table = nodesTable(panel());
    for (const host of ['c302', 'c304']) {
      fireEvent.click(within(table).getByRole('checkbox', { name: `Select row ${host}` }));
    }
    expect(checkedIn(panel())).toEqual(['c301', 'c303']);
    // c304 cools down, then heats up again: back in the item, checked.
    const c304 = world.alerts.find((a) => a.host === 'c304')!;
    world.alerts = world.alerts.filter((a) => a !== c304);
    act(() => void source.store.markRead('alice'));
    expect(within(nodesTable(panel())).queryByText('c304')).toBeNull();
    world.alerts.push(c304);
    act(() => void source.store.markRead('alice'));
    expect(checkedIn(panel())).toEqual(['c301', 'c303', 'c304']);
  });

  it("in maintenance, a node's Cause is its first step back not done, by its name", () => {
    renderAt('/operations?issue=c212', { world: createWorld(NOW) });
    const table = nodesTable(screen.getByRole('dialog'));
    const cause = (host: string) => within(table).getByText(host).closest('tr')!;
    // By its place and its name, never against a count of steps: the host rework adds one.
    expect(cause('c211')).toHaveTextContent(/Step \d: End maintenance/);
    expect(cause('c212')).toHaveTextContent(/Step \d: Write down what was done/);
  });

  it("a node's Cause is the step Now's helper names, and the panel reads no host detail itself", () => {
    const hostDetail = vi.fn();
    let inner!: DataSource;
    const source = renderAt('/operations?issue=c212', {
      world: createWorld(NOW),
      wrap: (real) => {
        inner = real;
        hostDetail.mockImplementation(real.hostDetail);
        return { ...real, hostDetail };
      },
    });
    const snapshot = source.getSnapshot();
    const details = new Map(
      ['c211', 'c212'].map((name) => [name, wholeDetail(inner.hostDetail(name))] as const)
    );
    const steps = stepsOfHosts(['c211', 'c212'], snapshot, details);
    const table = nodesTable(screen.getByRole('dialog'));
    for (const name of ['c211', 'c212']) {
      const next = nextStep(steps.get(name)!)!;
      expect(causeCell(table, name)).toHaveTextContent(`Step ${next.index + 1}: ${next.name}`);
    }
    // Now read each node of the maintenance once per snapshot; the panel adds none.
    expect(hostDetail.mock.calls.filter(([name]) => name === 'c211')).toHaveLength(1);
  });

  it('a Slurm node in maintenance still taking jobs has Drain as its Cause, step 1', () => {
    const world = createWorld(NOW);
    // c211 is on, so its slurmd answers: Slurm has it in production once its drain is gone. c212 is
    // off: even undrained, Slurm would hold it out, not responding.
    Object.assign(simHost(world, 'c211').slurm!, { drain: false, reason: '', reasonAt: null });
    renderAt('/operations?issue=c212', { world });
    const table = nodesTable(screen.getByRole('dialog'));
    expect(causeCell(table, 'c211')).toHaveTextContent('Step 1: Drain');
    // Its neighbour, drained already, is further on.
    expect(causeCell(table, 'c212')).not.toHaveTextContent('Step 1: Drain');
  });

  it("Drain… opens prefilled with the item's title and a comma", () => {
    renderAt('/operations?issue=c301');
    fireEvent.click(openActions(panel()).getByRole('menuitem', { name: /^Drain…/ }));
    const drain = screen.getByRole('dialog', { name: 'Drain 4 nodes' });
    expect(within(drain).getByRole('textbox', { name: /^Reason/ })).toHaveValue(`${TITLE}, `);
    // Where it comes from, after the system.
    expect(within(drain).getByText(TITLE)).toBeInTheDocument();
    expect(within(drain).getByText('Slurm')).toBeInTheDocument();
  });

  it('an action claims the free nodes and says "c[301-304] are now assigned to you."; Silence does not claim', async () => {
    // Drain fails on every node: the result offers Retry, and the note stays after it.
    const world = rackWorld();
    let n = 0;
    const drain = vi.fn((hosts: string[]) => {
      const id = `j-drain-${++n}`;
      const failed = Object.fromEntries(
        hosts.map((host) => [host, { ok: false, detail: 'Slurm refused' }])
      );
      world.actions.unshift(jobOf(id, hosts, failed, { started: AT, ended: AT, by: 'jdoe' }));
      return id;
    });
    let source = renderAt('/operations?issue=c301', {
      world,
      wrap: (real) => ({ ...real, act: { ...real.act, drain } }),
    });
    fireEvent.click(openActions(panel()).getByRole('menuitem', { name: /^Drain…/ }));
    let dialog = screen.getByRole('dialog', { name: 'Drain 4 nodes' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Reason/ }), {
      target: { value: `${TITLE}, checking the cooling` },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Drain 4 nodes' }));
    dialog = await screen.findByRole('dialog', { name: 'Drain: 4 of 4 failed' });
    expect(
      await within(dialog).findByText('c[301-304] are now assigned to you.')
    ).toBeInTheDocument();
    expect(claimsOf(source)).toEqual(['jdoe', 'jdoe', 'jdoe', 'jdoe']);
    // A Retry is a new action: nothing is left to take, and the result still says it.
    await click(within(dialog).getByRole('button', { name: 'Retry the 4' }));
    expect(drain).toHaveBeenCalledTimes(2);
    expect(screen.getByText('c[301-304] are now assigned to you.')).toBeInTheDocument();
    cleanup();

    source = renderAt('/operations?issue=c301');
    fireEvent.click(openActions(panel()).getByRole('menuitem', { name: /^Silence…/ }));
    dialog = screen.getByRole('dialog', { name: `Silence ${TITLE} on 4 nodes` });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create silence' }));
    await screen.findByText(/^Silence .* created/);
    expect(claimsOf(source)).toEqual([null, null, null, null]);
    expect(screen.queryByText(/are now assigned to you/)).toBeNull();
  });

  describe('while the store has not answered', () => {
    /**
     * The panel on c[301-304], on a store whose claims answer when the test says so, in the order
     * they were sent, and packs that refuse each drain, or that leave it running.
     */
    function renderHeld(drains: 'failed' | 'running' = 'failed') {
      const world = rackWorld();
      let n = 0;
      const drain = vi.fn((hosts: string[]) => {
        const id = `j-drain-${++n}`;
        // A reason each: each node then has its own Retry.
        const results = Object.fromEntries(
          hosts.map((host) => [host, { ok: false, detail: `Slurm refused: reason ${host.at(-1)}` }])
        );
        world.actions.unshift(
          drains === 'failed'
            ? jobOf(id, hosts, results, { started: AT, ended: AT, by: 'jdoe' })
            : jobOf(id, hosts, {}, { started: AT, by: 'jdoe' })
        );
        return id;
      });
      const claims: ReturnType<typeof heldAnswer<string[]>>[] = [];
      const claim = vi.fn(() => {
        const next = heldAnswer<string[]>();
        claims.push(next);
        return next.answer;
      });
      const release = vi.fn(() => Promise.resolve());
      const source = renderAt('/operations?issue=c301', {
        world,
        wrap: (real) => ({
          ...real,
          act: { ...real.act, drain },
          store: { ...real.store, claim, release },
        }),
      });
      const answer = (i: number, taken: string[]) => act(async () => claims[i]!.resolve(taken));
      return { world, source, claim, claims, release, answer };
    }
    /** Drains the four nodes from the panel's menu. */
    const drainAll = () => {
      fireEvent.click(openActions(panel()).getByRole('menuitem', { name: /^Drain…/ }));
      const dialog = screen.getByRole('dialog', { name: 'Drain 4 nodes' });
      fireEvent.change(within(dialog).getByRole('textbox', { name: /^Reason/ }), {
        target: { value: 'checking the cooling' },
      });
      return click(within(dialog).getByRole('button', { name: 'Drain 4 nodes' }));
    };
    const result = () => screen.getByRole('dialog', { name: /^Drain: / });
    const yours = () => screen.queryByText(/now assigned to you\.$/);

    it("an action's result shows first, and says the nodes are yours once the claim is in", async () => {
      const { answer } = renderHeld();
      await drainAll();
      expect(result()).toHaveAccessibleName('Drain: 4 of 4 failed');
      expect(yours()).toBeNull();
      await answer(0, RACK);
      expect(yours()).toHaveTextContent('c[301-304] are now assigned to you.');
    });

    it('a claim that is in before the job ends stays said with its result', async () => {
      const { world, source, answer } = renderHeld('running');
      await drainAll();
      await answer(0, ['c301']);
      expect(yours()).toHaveTextContent('c301 is now assigned to you.');
      const done = Object.fromEntries(RACK.map((host) => [host, { ok: true, detail: '' }]));
      world.actions[0] = jobOf('j-drain-1', RACK, done, { started: AT, ended: AT, by: 'jdoe' });
      await act(async () => void source.store.markRead('alice'));
      expect(result()).toHaveAccessibleName('Drain: 4 of 4 done');
      expect(yours()).toHaveTextContent('c301 is now assigned to you.');
    });

    it('the claim of a second action goes once the first has answered, even refused', async () => {
      const { claim, claims, answer } = renderHeld();
      await drainAll();
      // The same nodes again: the claim under way is theirs. Fewer nodes: another claim, which waits.
      await click(within(result()).getByRole('button', { name: 'Retry the 4 failed' }));
      await click(within(result()).getByRole('button', { name: 'Retry c301' }));
      expect(claim).toHaveBeenCalledTimes(1);
      await act(async () => claims[0]!.reject(new Error('The store does not answer')));
      expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not saved', {
        description: 'The store does not answer',
      });
      expect(claim).toHaveBeenCalledTimes(2);
      expect(claim).toHaveBeenLastCalledWith(['c301'], 'jdoe', false);
      await answer(1, ['c301']);
      expect(yours()).toHaveTextContent('c301 is now assigned to you.');
    });

    it('a claim that answers once another dialog is open says nothing in it', async () => {
      const { answer } = renderHeld();
      await drainAll();
      fireEvent.click(within(result()).getByRole('button', { name: 'Close' }));
      await drainAll();
      await click(within(result()).getByRole('button', { name: 'Retry c303' }));
      await answer(0, ['c301', 'c302']);
      expect(result()).toBeInTheDocument();
      expect(yours()).toBeNull();
      // Its own claim, which waited for the first, does.
      await answer(1, ['c303']);
      expect(yours()).toHaveTextContent('c303 is now assigned to you.');
    });

    it('Unassign goes while the claim of an action is under way', async () => {
      const { world, source, claim, release } = renderHeld();
      claimHosts(world, ['c301'], 'jdoe', false, AT - HOUR);
      await act(async () => void source.store.markRead('alice'));
      await drainAll();
      fireEvent.click(within(result()).getByRole('button', { name: 'Close' }));
      expect(claim).toHaveBeenCalledTimes(1);
      await click(within(panel()).getByRole('button', { name: 'Unassign' }));
      expect(release).toHaveBeenCalledExactlyOnceWith(['c301'], 'jdoe');
      expect(toast.success).toHaveBeenLastCalledWith('c301 is no longer assigned to you');
    });

    it('Unassign on several nodes counts them', async () => {
      const { world, source, release } = renderHeld();
      claimHosts(world, RACK, 'jdoe', false, AT - HOUR);
      await act(async () => void source.store.markRead('alice'));
      release.mockResolvedValueOnce(undefined);
      await click(screen.getByRole('button', { name: 'Unassign' }));
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        '4 nodes (c[301-304]) are no longer assigned to you'
      );
    });

    it('Unassign on one item, then on another, goes for both, a refusal in the middle or not', async () => {
      const { world, source, release } = renderHeld();
      claimHosts(world, RACK, 'jdoe', false, AT - HOUR);
      claimHosts(world, ['c145'], 'jdoe', false, AT - HOUR);
      await act(async () => void source.store.markRead('alice'));
      const first = heldAnswer<void>();
      release.mockReturnValueOnce(first.answer);
      const done = () => screen.getByRole('button', { name: 'Unassign' });
      await click(done());
      fireEvent.click(rowOf('c145'));
      await click(done());
      expect(release).toHaveBeenCalledExactlyOnceWith(RACK, 'jdoe');
      await act(async () => first.reject(new Error('The store does not answer')));
      expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not saved', {
        description: 'The store does not answer',
      });
      expect(release).toHaveBeenCalledTimes(2);
      expect(release).toHaveBeenLastCalledWith(['c145'], 'jdoe');
      expect(toast.success).toHaveBeenCalledExactlyOnceWith('c145 is no longer assigned to you');
    });

    it('Unassign that fails and stays moves no focus, on it or not', async () => {
      const { world, source, release } = renderHeld();
      claimHosts(world, RACK, 'jdoe', false, AT - HOUR);
      await act(async () => void source.store.markRead('alice'));
      release.mockRejectedValue(new Error('The store does not answer'));
      const done = within(panel()).getByRole('button', { name: 'Unassign' });
      // Some browsers do not focus a button that is clicked: the heading keeps it.
      for (const focused of [done, headingOf(panel())]) {
        act(() => focused.focus());
        await click(done);
        expect(focused).toHaveFocus();
      }
      expect(toast.error).toHaveBeenCalledTimes(2);
    });

    // A write with no clear answer may have been kept: the board says so before the failure, or after.
    describe.each(['before', 'after'] as const)('a failure whose board comes %s it', (order) => {
      const play = async (board: () => Promise<void>, failure: () => Promise<void>) => {
        if (order === 'before') await board();
        await failure();
        if (order === 'after') await board();
      };

      it('Assign to me that was kept all the same gives the focus to Unassign', async () => {
        const { world, source, claims } = renderHeld();
        const take = within(panel()).getByRole('button', { name: 'Assign to me' });
        act(() => take.focus());
        await click(take);
        await play(
          async () => {
            claimHosts(world, RACK, 'jdoe', false, AT);
            await act(async () => void source.store.markRead('alice'));
          },
          () => act(async () => claims[0]!.reject(new Error('No clear answer')))
        );
        expect(take).not.toBeInTheDocument();
        expect(within(panel()).getByRole('button', { name: 'Unassign' })).toHaveFocus();
      });

      it('Reassign… that was kept all the same gives the focus to Unassign', async () => {
        const { world, source, claims } = renderHeld();
        claimHosts(world, RACK, 'alice', false, AT - HOUR);
        await act(async () => void source.store.markRead('alice'));
        const over = within(panel()).getByRole('button', { name: 'Reassign…' });
        act(() => over.focus());
        await click(over);
        const ask = screen.getByRole('alertdialog');
        await click(within(ask).getByRole('button', { name: 'Reassign' }));
        await play(
          async () => {
            claimHosts(world, RACK, 'jdoe', true, AT);
            await act(async () => void source.store.markRead('alice'));
          },
          () => act(async () => claims[0]!.reject(new Error('No clear answer')))
        );
        expect(within(panel()).getByRole('button', { name: 'Unassign' })).toHaveFocus();
      });

      it('Unassign that is refused gives the focus to Reassign…', async () => {
        const { world, source, release } = renderHeld();
        claimHosts(world, RACK, 'jdoe', false, AT - HOUR);
        await act(async () => void source.store.markRead('alice'));
        const held = heldAnswer<void>();
        release.mockReturnValueOnce(held.answer);
        const done = within(panel()).getByRole('button', { name: 'Unassign' });
        act(() => done.focus());
        await click(done);
        await play(
          async () => {
            claimHosts(world, RACK, 'alice', true, AT);
            await act(async () => void source.store.markRead('alice'));
          },
          () =>
            act(async () =>
              held.reject(new Error('c[301-304] are assigned to alice, not to jdoe.'))
            )
        );
        expect(within(panel()).getByRole('button', { name: 'Reassign…' })).toHaveFocus();
      });
    });

    it('a claim button that goes takes no focus the user has put elsewhere', async () => {
      const { world, source } = renderHeld();
      const search = screen.getByLabelText('Filter nodes, causes, people');
      for (const focused of [search, null]) {
        claimHosts(world, RACK, 'alice', true, AT);
        await act(async () => void source.store.markRead('alice'));
        act(() => (focused === null ? search.blur() : focused.focus()));
        claimHosts(world, RACK, 'mlefevre', true, AT);
        claimHosts(world, RACK, 'jdoe', true, AT);
        await act(async () => void source.store.markRead('alice'));
        expect(within(panel()).getByRole('button', { name: 'Unassign' })).not.toHaveFocus();
        expect(document.activeElement).toBe(focused ?? document.body);
      }
    });

    it('Assign to me takes no focus from the dialog or the field the user went to', async () => {
      const { answer } = renderHeld();
      const take = () => within(panel()).getByRole('button', { name: 'Assign to me' });
      act(() => take().focus());
      await click(take());
      fireEvent.click(openActions(panel()).getByRole('menuitem', { name: /^Drain…/ }));
      const reason = within(screen.getByRole('dialog', { name: 'Drain 4 nodes' })).getByRole(
        'textbox',
        { name: /^Reason/ }
      );
      expect(reason).toHaveFocus();
      await answer(0, RACK);
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        '4 nodes (c[301-304]) are assigned to you'
      );
      expect(reason).toHaveFocus();
      fireEvent.keyDown(reason, { key: 'Escape' });

      act(() => take().focus());
      await click(take());
      const search = screen.getByLabelText('Filter nodes, causes, people');
      act(() => search.focus());
      await answer(1, RACK);
      expect(search).toHaveFocus();
    });

    it('Assign to me takes no focus on the item the panel has moved to', async () => {
      const { answer } = renderHeld();
      await click(within(panel()).getByRole('button', { name: 'Assign to me' }));
      fireEvent.click(rowOf('c145'));
      const heading = headingOf(screen.getByRole('dialog'));
      expect(heading).toHaveFocus();
      await answer(0, RACK);
      expect(heading).toHaveFocus();
    });
  });

  it('Expire silence… from the panel claims nothing', async () => {
    const world = rackWorld();
    silence(world, { hosts: RACK, endsAt: AT + HOUR, comment: 'cooling work' }, 'akim');
    const source = renderAt('/operations?issue=c301', { world });
    // The fact names it, with Expire… for an operator: the menu's dialog, on the item's nodes.
    expect(panel()).toHaveTextContent('Silenced until 12:20 UTC by akim: cooling work');
    fireEvent.click(within(panel()).getByRole('button', { name: 'Expire…' }));
    const dialog = screen.getByRole('dialog', { name: 'Expire silence on 4 nodes' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Expire silence on 4 nodes' }));
    await screen.findByRole('dialog', { name: 'Expire silence: 4 of 4 done' });
    expect(claimsOf(source)).toEqual([null, null, null, null]);
    expect(screen.queryByText(/are now assigned to you/)).toBeNull();
  });

  it('Probe now from the panel claims nothing: it changes nothing on the nodes', () => {
    let probe = vi.fn();
    const source = renderAt('/operations?issue=c301', {
      wrap: (real) => {
        probe = vi.fn(real.act.probe);
        return { ...real, act: { ...real.act, probe } };
      },
    });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Probe now' }));
    expect(probe).toHaveBeenCalledOnce();
    expect(probe.mock.calls[0][0]).toEqual(RACK);
    expect(claimsOf(source)).toEqual([null, null, null, null]);
    expect(within(panel()).getByRole('button', { name: 'Assign to me' })).toBeInTheDocument();
  });

  it('the thread, oldest first; a comment is a note on every node of the item', async () => {
    const world = rackWorld();
    // Before the item started: not in its thread.
    addNote(world, ['c301'], 'firmware checked', 'bob', AT - 30 * MINUTE);
    addNote(world, ['c301'], 'fans at full speed', 'alice', AT - 10 * MINUTE);
    addNote(world, ['c302', 'c303'], 'CRAC unit 2 restarted', 'bob', AT - 5 * MINUTE);
    const source = renderAt('/operations?issue=c301', { world });
    const added = vi.spyOn(source.store, 'addNote');
    const dialog = panel();
    const thread = await within(dialog).findByRole('list', { name: 'Thread' });
    const said = () =>
      within(thread)
        .getAllByRole('listitem')
        .map((li) => li.textContent);
    // Each by its author, when, its nodes and what it says.
    expect(said()).toEqual([
      expect.stringMatching(/alice11:10 UTCc301 fans at full speed$/),
      expect.stringMatching(/bob11:15 UTCc\[302-303\] CRAC unit 2 restarted$/),
    ]);

    // Shift+Enter leaves the field to add a line, and Enter sends the lines.
    const field = within(dialog).getByRole('textbox', { name: 'Add a comment' });
    expect(field).toHaveAttribute('placeholder', 'Add a comment… (signed jdoe)');
    fireEvent.change(field, { target: { value: 'cooling back\nat 11:25' } });
    expect(fireEvent.keyDown(field, { key: 'Enter', shiftKey: true })).toBe(true);
    expect(added).not.toHaveBeenCalled();
    await act(async () => void fireEvent.keyDown(field, { key: 'Enter' }));
    expect(added).toHaveBeenCalledExactlyOnceWith(RACK, 'cooling back\nat 11:25', 'jdoe');
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Note added to 4 nodes (c[301-304])');
    expect(field).toHaveValue('');
    await waitFor(() => expect(said()).toHaveLength(3));
    expect(said()[2]).toMatch(/jdoe11:20 UTCc\[301-304\] cooling back\nat 11:25$/);
    // The thread shows the lines, which HTML would fold into spaces.
    expect(within(thread).getByText(/cooling back/)).toHaveClass('whitespace-pre-line');

    // The field stops at 1000 characters, as the store does. A longer text does not go.
    expect(field).toHaveAttribute('maxlength', '1000');
    fireEvent.change(field, { target: { value: 'x'.repeat(1001) } });
    expect(within(dialog).getByRole('button', { name: 'Comment' })).toBeDisabled();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(added).toHaveBeenCalledOnce();
  });

  it('an admin removes the text of a note from the thread, over the panel', async () => {
    const world = rackWorld();
    addNote(world, ['c301'], 'its password is Winter26!', 'alice', AT - 10 * MINUTE);
    // The simulator refuses it to any other role than the one the page shows.
    const asAdmin = (source: DataSource) => {
      (source as ReturnType<typeof createSimulatorSource>).director.setIdentity({
        user: 'jdoe',
        role: 'admin',
      });
      return source;
    };
    renderAt('/operations?issue=c301', { world, role: 'admin', wrap: asAdmin });
    const dialog = panel();
    const thread = await within(dialog).findByRole('list', { name: 'Thread' });
    const more = () => within(thread).getByRole('button', { name: /^More on/ });
    expect(more()).toHaveAccessibleName('More on the note by alice, 11:10 UTC');
    const ask = async () => {
      act(() => more().focus());
      fireEvent.click(more());
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove text…' }));
      return screen.findByRole('dialog', { name: 'Remove the text of this note' });
    };
    // Escape closes the question, not the panel under it.
    fireEvent.keyDown(within(await ask()).getByRole('textbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.getAllByRole('dialog')).toEqual([dialog]));
    expect(more()).toHaveFocus();

    fireEvent.change(within(await ask()).getByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'it held a password' },
    });
    await click(screen.getByRole('button', { name: 'Remove text' }));
    await waitFor(() =>
      expect(
        within(thread)
          .getAllByRole('listitem')
          .map((li) => li.textContent)
      ).toEqual([
        expect.stringMatching(
          /alice11:10 UTCc301 Text removed by jdoe, 11:20 UTC: it held a password$/
        ),
        expect.stringMatching(
          /jdoe11:20 UTCc301 Removed the text of a note by alice: it held a password$/
        ),
      ])
    );
    expect(within(thread).queryByRole('button')).toBeNull();
    expect(panel()).toBe(dialog);
    expect(within(dialog).getByRole('heading', { name: 'Thread' })).toHaveFocus();
  });

  it('an operator has no "…" in the thread', async () => {
    const world = rackWorld();
    addNote(world, ['c301'], 'fans at full speed', 'alice', AT - 10 * MINUTE);
    renderAt('/operations?issue=c301', { world });
    await within(panel()).findByText('fans at full speed');
    expect(within(panel()).queryByRole('button', { name: /^More on/ })).toBeNull();
  });

  const commentButton = () => within(panel()).getByRole('button', { name: /Comment/ });
  /** A comment sent from the panel to a store that has not answered. */
  const commentHeld = (text: string) => {
    const { answer, resolve, reject } = heldAnswer<string>();
    const source = renderAt('/operations?issue=c301');
    const addNote = vi.spyOn(source.store, 'addNote').mockReturnValueOnce(answer);
    const field = within(panel()).getByRole('textbox', { name: 'Add a comment' });
    fireEvent.change(field, { target: { value: text } });
    // As a browser does on a click; jsdom leaves the focus where it was.
    act(() => commentButton().focus());
    fireEvent.click(commentButton());
    return { field, addNote, resolve, reject };
  };

  it('a comment on its way holds the field, so it goes once', async () => {
    const { field, addNote, resolve } = commentHeld('cooling back');
    expect(field).toHaveValue('cooling back');
    expect(field).toHaveAttribute('readonly');
    fireEvent.click(commentButton());
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(addNote).toHaveBeenCalledOnce();
    await act(async () => resolve('n-1'));
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Note added to 4 nodes (c[301-304])');
    expect(field).toHaveValue('');
    expect(field).not.toHaveAttribute('readonly');
  });

  it('a comment the store refuses stays in the field, which takes the focus', async () => {
    const { field, reject } = commentHeld('cooling back at 11:25');
    await act(async () => reject(new Error('The store does not answer')));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not saved', {
      description: 'The store does not answer',
    });
    expect(field).toHaveValue('cooling back at 11:25');
    expect(field).not.toHaveAttribute('readonly');
    expect(field).toHaveFocus();
  });

  /** A comment that waits for a claim the store has not answered. */
  const commentWaits = (source: DataSource) => {
    const { answer, resolve } = heldAnswer<string[]>();
    vi.spyOn(source.store, 'claim').mockReturnValueOnce(answer);
    const addNote = vi.spyOn(source.store, 'addNote');
    fireEvent.click(within(panel()).getByRole('button', { name: 'Assign to me' }));
    fireEvent.change(within(panel()).getByRole('textbox', { name: 'Add a comment' }), {
      target: { value: 'CRAC unit 2 is on' },
    });
    fireEvent.click(commentButton());
    expect(addNote).not.toHaveBeenCalled();
    return { addNote, resolve };
  };

  it('a comment that waits goes even once the panel shows another item', async () => {
    const { addNote, resolve } = commentWaits(renderAt('/operations?issue=c301'));
    fireEvent.click(rowOf('c145'));
    await act(async () => resolve([...RACK]));
    expect(addNote).toHaveBeenCalledExactlyOnceWith(RACK, 'CRAC unit 2 is on', 'jdoe');
  });

  it('a comment that waits is not sent once the role is lost', async () => {
    const source = createSimulatorSource(rackWorld());
    vi.setSystemTime(AT);
    function Page() {
      const [role, setRole] = useState<Role>('operator');
      return (
        <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, setRole)}>
          <button onClick={() => setRole('viewer')}>Become viewer</button>
          <BatchRunner>
            <Operations />
          </BatchRunner>
        </RoleContext>
      );
    }
    render(<Page />, { wrapper: nowWrapper(source, 'operator', '/operations?issue=c301') });
    const { addNote, resolve } = commentWaits(source);
    fireEvent.click(screen.getByText('Become viewer'));
    await act(async () => resolve([...RACK]));
    expect(addNote).not.toHaveBeenCalled();
  });

  it('a comment being typed stays with its item: moved to another row, the panel posts nothing there', async () => {
    const source = renderAt('/operations?issue=c330', { world: createWorld(NOW) });
    const added = vi.spyOn(source.store, 'addNote');
    const field = () =>
      within(screen.getByRole('dialog')).findByRole('textbox', { name: 'Add a comment' });
    fireEvent.change(await field(), { target: { value: 'BMC reset by hand' } });

    fireEvent.click(rowOf('c145'));
    const dialog = screen.getByRole('dialog');
    expect(checkedIn(dialog)).toEqual(['c145']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Comment' }));
    expect(added).not.toHaveBeenCalled();
    expect(await field()).toHaveValue('');
  });

  it('past 200 entries, the thread says the older ones are in the Journal', async () => {
    renderAt('/operations?issue=c301', {
      wrap: (real) => ({
        ...real,
        queryThread: vi.fn(() => Promise.resolve({ entries: [], more: true })),
      }),
    });
    const link = await within(panel()).findByRole('link', {
      name: 'Older entries are in the Journal',
    });
    const params = new URLSearchParams(link.getAttribute('href')!.split('?')[1]);
    expect(link.getAttribute('href')).toMatch(/^\/operations\?/);
    // No `since`: the Journal would call the item's start "Since your visit". The node filter and
    // the Journal's 90 days hold the older entries.
    expect(Object.fromEntries(params)).toEqual({ tab: 'journal', node: 'c[301-304]' });
  });

  it('an item with no start of its own reads its whole thread', async () => {
    // A check that fails with no Error event, and no first-seen time yet: no start of its own.
    const world = rackWorld();
    simHost(world, 'c305').sup.failed = {
      ssh_check_dmesg_errors: 'EDAC MC0: 1 CE memory read error',
    };
    addNote(world, ['c305'], 'DIMM A1 reseated', 'bob', AT - 3 * 24 * HOUR);
    let queryThread = vi.fn();
    renderAt('/operations?issue=c305', {
      world,
      wrap: (real) => {
        queryThread = vi.fn(real.queryThread);
        return { ...real, queryThread };
      },
    });
    const dialog = screen.getByRole('dialog');
    // No age to say, and no lower bound to the thread.
    expect(dialog).toHaveTextContent('1 node, unassigned');
    expect(queryThread).toHaveBeenCalledWith(['c305'], 0, expect.any(AbortSignal));
    const thread = await within(dialog).findByRole('list', { name: 'Thread' });
    expect(thread).toHaveTextContent('DIMM A1 reseated');
  });

  it('the thread of nodes that failed days apart goes back, for each, to its own failure', async () => {
    const DAY = 24 * HOUR;
    const world = rackWorld();
    // No Error event in the lists, as on a live site: each host's own events date its failure.
    const failedAt: Record<string, number> = { c305: AT - 3 * DAY, c306: AT - 2 * HOUR };
    for (const host of Object.keys(failedAt)) {
      simHost(world, host).sup.failed = { check_bmc: 'the BMC does not answer' };
    }
    addNote(world, ['c305'], 'PSU swapped', 'bob', AT - 4 * DAY);
    addNote(world, ['c305'], 'BMC card ordered', 'bob', AT - 2 * DAY);
    addNote(world, ['c306'], 'fan replaced', 'bob', AT - DAY);
    addNote(world, ['c305', 'c306'], 'same firmware on both', 'alice', AT - 20 * HOUR);
    addNote(world, ['c306'], 'BMC gone too', 'alice', AT - HOUR);
    renderAt('/operations?issue=c306', {
      world,
      wrap: (real) => ({
        ...real,
        hostDetail(name) {
          const detail = wholeDetail(real.hostDetail(name));
          const at = failedAt[name];
          return at === undefined
            ? detail
            : { ...detail, events: [errorEvent(name, at, ['check_bmc'])] };
        },
      }),
    });
    const dialog = screen.getByRole('dialog');
    // The item starts when its last node failed.
    expect(dialog).toHaveTextContent('2 nodes, since 09:20 UTC (2 h), unassigned');
    const thread = await within(dialog).findByRole('list', { name: 'Thread' });
    expect(
      within(thread)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual([
      expect.stringMatching(/c305 BMC card ordered$/),
      expect.stringMatching(/c\[305-306\] same firmware on both$/),
      expect.stringMatching(/c306 BMC gone too$/),
    ]);
  });

  it('?issue=nope says "This issue is over"; an issue that ends keeps its last title', () => {
    renderAt('/operations?issue=nope');
    let dialog = panel('nope');
    expect(dialog).toHaveTextContent('This issue is over');
    expect(headingOf(dialog)).toHaveFocus();
    cleanup();

    const world = rackWorld();
    const source = renderAt('/operations?issue=c301', { world });
    dialog = panel();
    const take = within(dialog).getByRole('button', { name: 'Assign to me' });
    act(() => take.focus());
    // The alert stops on the four nodes: the item ends.
    world.alerts = world.alerts.filter((a) => a.name !== TITLE);
    act(() => void source.store.markRead('alice'));
    dialog = panel();
    expect(dialog).toHaveTextContent('This issue is over');
    expect(within(dialog).queryByRole('table', { name: 'Nodes' })).toBeNull();
    expect(headingOf(dialog)).toHaveFocus();
    // No row holds c301 now: Close gives the focus to the page heading, not to <body>.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close drawer' }));
    expect(where()).toBe('');
    expect(pageHeading()).toHaveFocus();
  });

  it("a viewer's issue that ends keeps its public title", () => {
    const world = createWorld(NOW);
    const source = renderAt('/operations?issue=c098', { world, role: 'viewer' });
    expect(panel('Slurm: drained')).toBeInTheDocument();
    // c098 is resumed.
    Object.assign(simHost(world, 'c098').slurm!, { drain: false, reason: '', reasonAt: null });
    act(() => void source.store.markRead('alice'));
    const dialog = panel('Slurm: drained');
    expect(dialog).toHaveTextContent('This issue is over');
    expect(dialog).not.toHaveTextContent(/IB link flapping/);
  });

  it('a viewer has no thread, and the actions are disabled with "Operator role needed."', () => {
    const queryThread = vi.fn(() => new Promise<never>(() => {}));
    renderAt('/operations?issue=c098', {
      world: createWorld(NOW),
      role: 'viewer',
      wrap: (real) => ({ ...real, queryThread }),
    });
    // The public title, and no reason anywhere.
    const dialog = panel('Slurm: drained');
    expect(dialog).not.toHaveTextContent(/IB link flapping/);
    expect(within(dialog).queryByRole('list', { name: 'Thread' })).toBeNull();
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    expect(queryThread).not.toHaveBeenCalled();
    // Host pages are operators': the node is text.
    expect(within(nodesTable(dialog)).queryByRole('link')).toBeNull();
    // The public label, and no reason in its title either.
    const cause = causeCell(nodesTable(dialog), 'c098');
    expect(cause).toHaveTextContent(/^Slurm: drained$/);
    expect(cause.firstElementChild).toHaveAttribute('title', 'Slurm: drained');
    for (const name of ['Reassign…', 'Probe now']) {
      const button = within(dialog).getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button.parentElement).toHaveAccessibleDescription('Operator role needed.');
    }
    const resume = openActions(dialog).getByRole('menuitem', { name: /^Resume…/ });
    expect(resume).toBeDisabled();
    expect(resume).toHaveAccessibleDescription('Operator role needed.');
  });

  it('on a source with the silences and no action, the panel has the claim, the Actions menu and no other', () => {
    renderAt('/operations?issue=c098', {
      world: createWorld(NOW),
      wrap: (real) => ({ ...real, can: { ...CAN_NOTHING, silences: true } }),
    });
    const dialog = panel('Slurm: drained, IB link flapping, investigating');
    expect(within(dialog).getByRole('button', { name: 'Reassign…' })).toBeEnabled();
    for (const name of ['Probe now', 'Power']) {
      expect(within(dialog).queryByRole('button', { name })).toBeNull();
    }
    const names = openActions(dialog)
      .getAllByRole('menuitem')
      .map((item) => item.textContent);
    expect(names).toEqual([
      expect.stringMatching(/^Silence…/),
      expect.stringMatching(/^Expire silence…/),
      expect.stringMatching(/^Add note…/),
    ]);
  });

  it('on a source with no action, the panel takes the issue and writes notes, and sends no action', async () => {
    renderAt('/operations?issue=c301', { wrap: (real) => ({ ...real, can: CAN_NOTHING }) });
    const dialog = panel();
    expect(within(dialog).getByRole('button', { name: 'Assign to me' })).toBeEnabled();
    expect(await within(dialog).findByRole('heading', { name: 'Thread' })).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox')).toBeEnabled();
    for (const name of ['Probe now', 'Power']) {
      expect(within(dialog).queryByRole('button', { name })).toBeNull();
    }
    const names = openActions(dialog)
      .getAllByRole('menuitem')
      .map((item) => item.textContent);
    expect(names).toEqual([expect.stringMatching(/^Add note…/)]);
  });

  it('before the board of the store has answered, says of no node that nobody is on it', async () => {
    renderAt('/operations?issue=c301', { wrap: (real) => storeSource(real) });
    const dialog = panel();
    expect(dialog).toHaveTextContent('4 nodes, since 11:08 UTC (12 min)');
    expect(dialog).not.toHaveTextContent(/unassigned/);
    const whoCells = within(nodesTable(dialog))
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell').at(-1)!.textContent);
    expect(whoCells).toEqual(Array(4).fill('—unknown'));
    for (const name of ['Assign to me', 'Reassign…', 'Unassign']) {
      expect(within(dialog).queryByRole('button', { name })).toBeNull();
    }
    // What can be written without knowing who is on it.
    expect(await within(dialog).findByRole('heading', { name: 'Thread' })).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox')).toBeEnabled();
    expect(openActions(dialog).getByRole('menuitem', { name: /^Add note…/ })).toBeEnabled();
  });

  it("a Back today row's header", async () => {
    renderAt('/operations?issue=c088', { world: createWorld(NOW) });
    // Titled by what brought it back, as its row.
    const dialog = panel('Fan replaced');
    expect(dialog).toHaveTextContent('Back in production at 08:20 UTC by alice, out 3 h 12');
    // Nobody claims a node back in production.
    expect(within(dialog).queryByRole('button', { name: 'Assign to me' })).toBeNull();
    // Its nodes have no signal: no Cause column.
    expect(
      within(nodesTable(dialog))
        .getAllByRole('columnheader')
        .map((th) => th.textContent)
    ).not.toContain('Cause');
    // Nor the room for it.
    expect(dialog).toHaveClass('w-[45rem]');
    // Its thread covers the time out: the fan, then the return.
    const thread = await within(dialog).findByRole('list', { name: 'Thread' });
    expect(
      within(thread)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual([expect.stringMatching(/Fan replaced$/), expect.stringMatching(/Resume$/)]);
  });

  it("a Back today row's actions claim nothing: its nodes are back in production", async () => {
    const world = createWorld(NOW);
    const drain = vi.fn((hosts: string[]) => {
      const done = Object.fromEntries(hosts.map((host) => [host, { ok: true, detail: '' }]));
      world.actions.unshift(
        jobOf('j-drain-1', hosts, done, { started: NOW, ended: NOW, by: 'jdoe' })
      );
      return 'j-drain-1';
    });
    const source = renderAt('/operations?issue=c088', {
      world,
      wrap: (real) => ({ ...real, act: { ...real.act, drain } }),
    });
    fireEvent.click(openActions(panel('Fan replaced')).getByRole('menuitem', { name: /^Drain…/ }));
    const dialog = screen.getByRole('dialog', { name: 'Drain c088' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Drain c088' }));
    await screen.findByRole('dialog', { name: /^Drain: / });
    expect(drain).toHaveBeenCalledOnce();
    expect(source.getSnapshot().board.claimByHost.has('c088')).toBe(false);
    expect(screen.queryByText(/now assigned to you/)).toBeNull();
  });
});
