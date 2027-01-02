import { Button } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../app/directorContext';
import { RoleContext, roleValue, type Role } from '../app/role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';
import { newsCounter, newsWindow, queryCounter } from '../components/news/fixtures/news';
import { ConfigContext, DEFAULT_CONFIG, type Config } from '../config';
import { DataSourceProvider, type Can, type DataSource } from '../data/source';
import { createSimulatorSource } from '../sim';
import { createWorld } from '../sim/world';
import { setWindowWidth } from '../test-window';
import { Operations } from './Operations';
import { makeHosts, makeSnapshot, MINUTE, NOW } from './operations/fixtures/ops';
import { fakeSource, nowWrapper } from './operations/fixtures/source';

// jsdom has no scrollIntoView: Cosmos Tabs keeps the selected tab in view with it.
Element.prototype.scrollIntoView = () => {};

function renderPage(role: Role, config: Config = DEFAULT_CONFIG, can: Can = CAN_ALL) {
  const source = createSimulatorSource();
  render(
    <ConfigContext value={{ config, warning: null }}>
      <DataSourceProvider source={{ ...source, can }}>
        <DirectorProvider director={source.director}>
          <RoleContext value={roleValue({ user: 'jdoe', role }, can, () => {})}>
            <MemoryRouter>
              <Operations />
            </MemoryRouter>
          </RoleContext>
        </DirectorProvider>
      </DataSourceProvider>
    </ConfigContext>
  );
}

describe('Operations', () => {
  it('shows the title, the line with the cluster and the role, and the Demo badge with its tooltip', async () => {
    renderPage('operator', { ...DEFAULT_CONFIG, clusterName: 'orion' });
    expect(screen.getByRole('heading', { level: 1, name: /Operations/ })).toBeInTheDocument();
    expect(screen.getByText('orion, 488 hosts. You are jdoe (operator).')).toBeInTheDocument();
    const badge = screen.getByText('Demo').closest('[tabindex]') as HTMLElement;
    // On the title's line, after the news and outside the heading's name.
    const title = screen.getByRole('heading', { level: 1, name: 'Operations' });
    expect(title.parentElement).toHaveTextContent(/^Operations10 newDemo$/);
    expect(title.parentElement).toContainElement(badge);
    expect(badge).toHaveAttribute('tabindex', '0');
    fireEvent.focus(badge);
    expect(
      await screen.findByText(
        'Kept in this tab until reload. BBUI keeps assignments, notes, the journal and the plans in its own database in phase 2, shared by the team.'
      )
    ).toBeInTheDocument();
  });

  it('writes a count of thousands with a space', () => {
    const snapshot = makeSnapshot({ hosts: makeHosts('c[0001-1200]') });
    render(<Operations />, { wrapper: nowWrapper(fakeSource(snapshot).source) });
    expect(screen.getByText(/, 1 200 hosts\. You are /)).toBeInTheDocument();
  });

  it('Plan a maintenance and Add a note are disabled for a viewer, with "Operator role needed."', () => {
    renderPage('viewer');
    for (const name of ['Plan a maintenance…', 'Add a note…']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      // The tooltip describes the focusable wrapper of the disabled button: Now's disabled Assign
      // to me buttons carry the same words.
      expect(button.parentElement).toHaveAccessibleDescription('Operator role needed.');
    }
  });

  it('Plan a maintenance comes first, a secondary button with its icon', () => {
    renderPage('operator');
    const plan = screen.getByRole('button', { name: 'Plan a maintenance…' });
    const note = screen.getByRole('button', { name: 'Add a note…' });
    expect(plan.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(plan.querySelector('svg')).not.toBeNull();
    // Each looks as Cosmos draws its variant.
    const { getByRole } = render(
      <>
        <Button variant="secondary">Secondary</Button>
        <Button variant="primary">Primary</Button>
      </>
    );
    const secondary = getByRole('button', { name: 'Secondary' }).className;
    const primary = getByRole('button', { name: 'Primary' }).className;
    expect(secondary).not.toBe(primary);
    expect(plan).toHaveClass(secondary, { exact: true });
    expect(note).toHaveClass(primary, { exact: true });
  });

  it('names an old Slurm instead of saying that nothing is new', () => {
    const snapshot = makeSnapshot();
    const slurm = { ...snapshot.sources.slurm, asOf: NOW - 60 * MINUTE };
    const { source } = fakeSource({ ...snapshot, sources: { ...snapshot.sources, slurm } });
    render(<Operations />, { wrapper: nowWrapper(source) });
    expect(newsCounter()).toHaveTextContent('News not known');
    expect(newsWindow()).toHaveTextContent('Slurm has no fresh data since 08:00 UTC');
  });

  it('opens the plan dialog for an operator, and gives the focus back to its button', async () => {
    renderPage('operator');
    const button = screen.getByRole('button', { name: 'Plan a maintenance…' });
    button.focus();
    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Plan a maintenance' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it('closes the plan dialog on a role change, writes nothing, and stays closed when the role comes back', () => {
    const plan = vi.fn(() => Promise.resolve('p-99'));
    const real = createSimulatorSource();
    const source = { ...real, store: { ...real.store, plan } } as DataSource;
    function Harness() {
      const [role, set] = useState<Role>('operator');
      return (
        <DataSourceProvider source={source}>
          <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, set)}>
            <MemoryRouter>
              <Operations />
              <button onClick={() => set('viewer')}>Be a viewer</button>
              <button onClick={() => set('operator')}>Be an operator</button>
            </MemoryRouter>
          </RoleContext>
        </DataSourceProvider>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Plan a maintenance…' }));
    fireEvent.change(screen.getByLabelText('Nodes'), { target: { value: 'c[065-068]' } });
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'BIOS 2.4' } });
    fireEvent.click(screen.getByText('Be a viewer'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Be an operator'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(plan).not.toHaveBeenCalled();
  });

  it('opens the note dialog for an operator', () => {
    renderPage('operator');
    fireEvent.click(screen.getByRole('button', { name: 'Add a note…' }));
    expect(within(screen.getByRole('dialog')).getByLabelText('Nodes')).toBeInTheDocument();
  });

  it('closes the note dialog on a role change, writes nothing, and stays closed when the role comes back', () => {
    const addNote = vi.fn(() => Promise.resolve('n-1'));
    const real = createSimulatorSource();
    const source = { ...real, store: { ...real.store, addNote } } as DataSource;
    function Harness() {
      const [role, set] = useState<Role>('operator');
      return (
        <DataSourceProvider source={source}>
          <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_ALL, set)}>
            <MemoryRouter>
              <Operations />
              <button onClick={() => set('viewer')}>Be a viewer</button>
              <button onClick={() => set('operator')}>Be an operator</button>
            </MemoryRouter>
          </RoleContext>
        </DataSourceProvider>
      );
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a note…' }));
    fireEvent.change(screen.getByLabelText('Nodes'), { target: { value: 'c001' } });
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: 'hello' } });
    fireEvent.click(screen.getByText('Be a viewer'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Be an operator'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(addNote).not.toHaveBeenCalled();
  });
});

describe('Operations, Now and the news', () => {
  // The seeded world at NOW, held there: only Date is faked, so the source finds no tick due.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const renderAt = (url: string, role: Role, can: Can = CAN_ALL) =>
    render(<Operations />, {
      wrapper: nowWrapper({ ...createSimulatorSource(createWorld(NOW)), can }, role, url),
    });

  it('opens Now, its badge counting the Detected and Assigned items, and keeps the news on every tab', () => {
    renderAt('/operations', 'operator');
    // jsdom names the tab and its badge with no space between them.
    const now = screen.getByRole('tab', { name: /^Now\s?8$/ });
    expect(now).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('table', { name: 'Items' })).toBeInTheDocument();
    expect(newsCounter()).toHaveTextContent('10 new');
    fireEvent.click(screen.getByRole('tab', { name: 'Journal' }));
    expect(screen.getByRole('tab', { name: 'Journal' })).toHaveAttribute('aria-selected', 'true');
    expect(newsCounter()).toBeInTheDocument();
    expect(now).toHaveAttribute('aria-selected', 'false');
  });

  it("Planned's badge reads 3 with the seeds, the plans of the next 7 days", () => {
    renderAt('/operations', 'operator');
    expect(screen.getByRole('tab', { name: /^Planned\s?3$/ })).toHaveAttribute(
      'aria-selected',
      'false'
    );
  });

  it('?tab=planned opens Planned, with the news above it', () => {
    setWindowWidth(390);
    renderAt('/operations?tab=planned', 'viewer');
    expect(screen.getByRole('tab', { name: /^Planned\s?3$/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('list', { name: 'Next 7 days' })).toBeInTheDocument();
    expect(newsCounter()).toBeInTheDocument();
  });

  it.each<Role>(['viewer', 'operator'])(
    'has Now and the Journal, and no plan, for a role of %s on a source with no action and no plan',
    (role) => {
      renderAt('/operations?tab=planned', role, CAN_NOTHING);
      const tabs = screen.getAllByRole('tab');
      expect(tabs.map((tab) => tab.textContent)).toEqual([
        expect.stringMatching(/^Now/),
        'Journal',
      ]);
      expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('table', { name: 'Items' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Plan a maintenance…' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Add a note…' })).toBeInTheDocument();
      expect(newsCounter()).toHaveTextContent('8 new');
    }
  );

  it('the Now badge counts every issue, whatever the window the counters count', () => {
    renderAt('/operations?since=visit', 'operator');
    expect(screen.getByRole('tab', { name: /^Now\s?8$/ })).toBeInTheDocument();
  });

  it('the Now badge gives no zero while a source of the issues has no fresh data', () => {
    const snapshot = makeSnapshot();
    const slurm = { ...snapshot.sources.slurm, asOf: NOW - 10 * MINUTE };
    const old = { ...snapshot, sources: { ...snapshot.sources, slurm } };
    const { source, publish } = fakeSource(snapshot);
    render(<Operations />, { wrapper: nowWrapper(source) });
    expect(screen.getByRole('tab', { name: /^Now\s?0$/ })).toBeInTheDocument();
    act(() => publish(old));
    expect(screen.getByRole('tab', { name: /^Now$/ })).toBeInTheDocument();
  });

  it('Add a note is the primary action, with its icon', () => {
    renderAt('/operations', 'operator');
    const button = screen.getByRole('button', { name: 'Add a note…' });
    expect(button.querySelector('svg')).not.toBeNull();
  });

  it('"Mark as seen" empties the news', async () => {
    renderAt('/operations', 'operator');
    fireEvent.click(within(newsWindow()).getByRole('button', { name: 'Mark as seen' }));
    await waitFor(() => expect(queryCounter()).toBeNull());
  });

  it('a viewer marks as seen too, and finds the Journal locked', async () => {
    renderAt('/operations?tab=journal', 'viewer');
    expect(screen.getByText('The journal is locked')).toBeInTheDocument();
    fireEvent.click(within(newsWindow()).getByRole('button', { name: 'Mark as seen' }));
    await waitFor(() => expect(queryCounter()).toBeNull());
  });
});
