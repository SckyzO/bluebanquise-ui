import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { RoleContext, type Role } from '../../app/role';
import { expand } from '../../data/nodeset';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { JournalTab } from './JournalTab';

function Where() {
  return <output aria-label="where">{useLocation().search}</output>;
}

function renderTab(
  url = '/operations',
  role: Role = 'operator',
  prepare?: (s: DataSource) => void
) {
  const real = createSimulatorSource();
  const queryJournal = vi.fn(real.queryJournal);
  const source = { ...real, queryJournal } as DataSource;
  prepare?.(source);
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
        <MemoryRouter initialEntries={[url]}>
          <JournalTab />
          <Where />
        </MemoryRouter>
      </RoleContext>
    </DataSourceProvider>
  );
  return { queryJournal, source };
}

const search = () => screen.getByLabelText('Search the journal');
const where = () => screen.getByLabelText('where').textContent;
const rowOf = async (text: RegExp | string) =>
  (await screen.findByText(text)).closest('tr') as HTMLElement;

describe('JournalTab', () => {
  it('"NVMe" finds the c145 logbook entry', async () => {
    renderTab();
    await screen.findByText(/Hung on an NFS mount/);
    fireEvent.change(search(), { target: { value: 'NVMe' } });
    const row = await rowOf(/NVMe swapped/);
    expect(row).toHaveTextContent('c145');
    expect(row).toHaveTextContent('part NVMe 3.84 TB U.2, serial S6EUNX0T187, RMA 87120');
    expect(screen.queryByText(/Hung on an NFS mount/)).not.toBeInTheDocument();
    expect(where()).toBe('?jq=NVMe');
  });

  it('"c017" finds an entry on c[001-032]', async () => {
    renderTab('/operations?jq=c017', 'operator', (s) =>
      s.store.addNote(expand('c[001-032]'), 'Rack 1 PDU swap', 'jdoe')
    );
    const row = await rowOf('Rack 1 PDU swap');
    expect(row).toHaveTextContent('c[001-032]');
  });

  it('the Notes chip filters, in the URL as ?kind=notes', async () => {
    renderTab();
    await screen.findByText(/Hung on an NFS mount/);
    fireEvent.click(screen.getByRole('radio', { name: 'Notes' }));
    await waitFor(() => expect(screen.queryByText(/Hung on an NFS mount/)).not.toBeInTheDocument());
    expect(screen.getByText(/BMC firmware 2\.14 to 2\.16/)).toBeInTheDocument();
    expect(where()).toBe('?kind=notes');
    fireEvent.click(screen.getByRole('radio', { name: 'All' }));
    await screen.findByText(/Hung on an NFS mount/);
    expect(where()).toBe('');
  });

  it('a group sends its hosts', async () => {
    const { queryJournal } = renderTab('/operations?group=fn_gpu');
    await waitFor(() => expect(queryJournal).toHaveBeenCalled());
    const { hosts } = queryJournal.mock.calls.at(-1)![0];
    expect(hosts).toContain('g017');
    expect(hosts).not.toContain('c017');
    expect(hosts.every((h) => h.startsWith('g'))).toBe(true);
    // The note on g[017-032] is the group's.
    await screen.findByText(/Driver 570 rolled out/);
  });

  it('a node and a group send the hosts in both', async () => {
    const { queryJournal } = renderTab('/operations?group=fn_gpu&node=g[017-018],c001');
    await waitFor(() => expect(queryJournal).toHaveBeenCalled());
    expect(queryJournal.mock.calls.at(-1)![0].hosts).toEqual(['g017', 'g018']);
  });

  it('a node opens its Events tab, a logbook entry its Inventory tab, a set the Hosts page', async () => {
    renderTab();
    const action = await rowOf(/Hung on an NFS mount/);
    expect(within(action).getByRole('link', { name: 'login3' })).toHaveAttribute(
      'href',
      '/hosts/login3?tab=events'
    );
    const logbook = await rowOf(/NVMe swapped/);
    expect(within(logbook).getByRole('link', { name: 'c145' })).toHaveAttribute(
      'href',
      '/hosts/c145?tab=inventory'
    );
    const set = await rowOf(/BMC firmware 2\.14/);
    expect(within(set).getByRole('link', { name: 'c[321-352]' })).toHaveAttribute(
      'href',
      '/hosts?q=c%5B321-352%5D'
    );
  });

  it('the Since your visit tag removes ?since', async () => {
    const since = new Date(Date.now() - 3_600_000).toISOString();
    renderTab(`/operations?since=${since}&kind=notes`);
    expect(await screen.findByText('Since your visit')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /remove/i }));
    await waitFor(() => expect(screen.queryByText('Since your visit')).not.toBeInTheDocument());
    expect(where()).toBe('?kind=notes');
  });

  it('a viewer sees the lock and no query is sent', () => {
    const { queryJournal } = renderTab('/operations', 'viewer');
    expect(
      screen.getByText('The journal holds notes and reasons: operators only.')
    ).toBeInTheDocument();
    expect(queryJournal).not.toHaveBeenCalled();
  });

  it('says "Nothing in the journal for these filters." and Clear filters empties them', async () => {
    renderTab('/operations?jq=zzzz&kind=logbook&period=7d');
    expect(
      await screen.findByText('Nothing in the journal for these filters.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await screen.findByText(/Hung on an NFS mount/);
    expect(where()).toBe('');
  });

  it('shows the note under the search', () => {
    renderTab();
    expect(
      screen.getByText(
        "What was done through BBUI. Commands run from a shell are in the packs' AUDIT lines, on Logs."
      )
    ).toBeInTheDocument();
  });
});
