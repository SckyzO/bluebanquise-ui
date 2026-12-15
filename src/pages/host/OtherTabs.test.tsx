import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { ActionJob, LogLine, SlurmJob } from '../../data/model';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { hostFixture } from './fixtures/hosts';
import { EventsTab } from './EventsTab';
import { HostLogs } from './HostLogs';
import { InventoryTab } from './InventoryTab';
import { JobsTab } from './JobsTab';

const source = createSimulatorSource();
const WithSource = ({ children }: { children: ReactNode }) => (
  <DataSourceProvider source={source}>{children}</DataSourceProvider>
);

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);

const slurmJob: SlurmJob = {
  id: 4821,
  name: 'lammps',
  user: 'jdoe',
  account: 'physics',
  partition: 'cpu',
  nodes: 'c[017-018]',
  cpus: 128,
  start: NOW - 3_600_000,
  submit: NOW - 7_200_000,
  reason: '',
};

const actionJob: ActionJob = {
  id: 'job1',
  pack: 'operation',
  action: 'boot pxe',
  hosts: ['c017'],
  by: 'jdoe',
  reason: '',
  state: 'success',
  started: NOW - 1000,
  ended: NOW,
  done: 1,
  results: { c017: { ok: true, detail: '' } },
};

describe('JobsTab', () => {
  it('lists Job (mono), Name, User, Account, Partition, Nodes (mono), CPUs, Started', () => {
    render(
      <WithSource>
        <JobsTab input={hostFixture('c001')} jobs={[slurmJob]} />
      </WithSource>
    );
    // The card's subtitle: the tab and the card say the same.
    expect(screen.getByText('Running on this node')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Jobs on this host' });
    const heads = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(heads).toEqual([
      'Job',
      'Name',
      'User',
      'Account',
      'Partition',
      'Nodes',
      'CPUs',
      'Started',
    ]);
    expect(within(table).getByText('4821')).toHaveClass('font-mono');
    expect(within(table).getByText('c[017-018]')).toHaveClass('font-mono');
    expect(within(table).getByText('physics')).toBeInTheDocument();
  });

  it('says why no job runs, as the card does: "No job runs on c017.", "It is drained…"', () => {
    render(
      <WithSource>
        <JobsTab input={hostFixture('c017')} jobs={[]} />
      </WithSource>
    );
    expect(screen.getByText('No job runs on c017.')).toBeInTheDocument();
    expect(screen.getByText('It is drained: no new job starts.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it("says io01's sentence, as the card does: not a Slurm node", () => {
    render(
      <WithSource>
        <JobsTab input={hostFixture('io01')} jobs={[]} />
      </WithSource>
    );
    expect(screen.getByText('No job runs on io01.')).toBeInTheDocument();
    expect(screen.getByText('Not a Slurm node: no job runs here.')).toBeInTheDocument();
  });

  it('says "No data yet from Slurm", as the card does, when Slurm never answered', () => {
    render(
      <WithSource>
        <JobsTab input={hostFixture('never-slurm')} jobs={[]} />
      </WithSource>
    );
    expect(screen.getByText('No data yet from Slurm')).toBeInTheDocument();
    expect(screen.queryByText(/Not a Slurm node/)).toBeNull();
  });
});

describe('HostLogs', () => {
  const lines: LogLine[] = [
    { id: 'l1', ts: NOW, host: 'c017', unit: 'sshd', level: 'info', text: 'Accepted publickey' },
  ];

  it('names its LogViewer "Logs of c017" and has the Explore link', () => {
    render(<HostLogs host="c017" logs={lines} />);
    expect(screen.getByRole('log', { name: 'Logs of c017' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Explore/ })).toBeInTheDocument();
  });
});

describe('EventsTab', () => {
  it('shows the feed, then the Actions table', () => {
    const { events } = hostFixture('c017');
    render(
      <MemoryRouter>
        <EventsTab events={events} jobs={[actionJob]} now={NOW} />
      </MemoryRouter>
    );
    const feed = screen.getByRole('region', { name: 'Events' });
    const actions = screen.getByRole('region', { name: 'Actions' });
    expect(feed.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      within(actions).getByRole('table', { name: 'Actions on this host' })
    ).toBeInTheDocument();
  });
});

describe('InventoryTab', () => {
  it('shows the Inventory and Drift panels, then the logbook', () => {
    const { detail } = hostFixture('c211');
    render(<InventoryTab detail={detail} onLogbook={() => {}} />);
    const inventory = screen.getByRole('region', { name: 'Inventory' });
    const drift = screen.getByRole('region', { name: 'Drift' });
    const logbook = screen.getByRole('region', { name: 'Logbook' });
    expect(
      inventory.compareDocumentPosition(drift) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(drift.compareDocumentPosition(logbook) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // c211's seeded entry.
    expect(within(logbook).getByText('DIMM B2 replaced')).toBeInTheDocument();
  });
});
