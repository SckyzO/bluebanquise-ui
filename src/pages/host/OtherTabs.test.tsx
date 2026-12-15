import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { ActionJob, LogLine, SlurmJob } from '../../data/model';
import { DataSourceProvider } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { hostFixture } from './hostFixtures';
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
        <JobsTab jobs={[slurmJob]} />
      </WithSource>
    );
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

  it('says so when no job runs on the host', () => {
    render(
      <WithSource>
        <JobsTab jobs={[]} />
      </WithSource>
    );
    expect(screen.getByText('No job running on this host')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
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
  it('shows the Inventory and Drift panels', () => {
    const { detail } = hostFixture('c017');
    render(<InventoryTab detail={detail} />);
    expect(screen.getByRole('region', { name: 'Inventory' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Drift' })).toBeInTheDocument();
  });
});
