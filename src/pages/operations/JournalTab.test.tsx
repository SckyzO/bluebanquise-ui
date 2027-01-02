import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { setWindowWidth } from '../../test-window';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import { expand } from '../../data/nodeset';
import type { JournalEntry, JournalPage, JournalQuery } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { addLogbookEntry, addNote, removeText } from '../../sim/bbui';
import { createWorld } from '../../sim/world';
import { nowWrapper } from './fixtures/source';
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
      <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, () => {})}>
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

describe('JournalTab, removing a text', () => {
  // The Journal shows the last 90 days, and two tests write on 11 December 2026. Only Date is faked:
  // the source's own timers still run.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 11, 9) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const NOTE = 'its password is Winter26!';
  const MORE = { name: /^More on/ };

  /** The tab on c017, where jdoe wrote a note and a logbook entry, for `role`. */
  function renderNotes(role: Role) {
    return renderTab('/operations?jq=c017', role, (s) => {
      void s.store.addNote(['c017', 'c018'], NOTE, 'mlefevre');
      void s.store.addLogbookEntry(
        'c017',
        { text: 'PSU replaced', part: 'PSU', serial: 'S-1', ticket: 'RMA-1' },
        'mlefevre'
      );
    });
  }

  it('an admin has a "…" on the notes and the logbook entries alone', async () => {
    renderNotes('admin');
    const note = await rowOf(NOTE);
    expect(within(note).getByRole('button', MORE)).toHaveAccessibleName(
      /^More on the note by mlefevre, /
    );
    expect(within(await rowOf(/PSU replaced/)).getByRole('button', MORE)).toHaveAccessibleName(
      /^More on the logbook entry by mlefevre, /
    );
    expect(within(await rowOf(/Assigned/)).queryByRole('button')).toBeNull();
    // The column has a name to be heard and none to be seen.
    const header = screen.getAllByRole('columnheader').at(-1)!;
    expect(within(header).getByText('More')).toHaveClass('sr-only');
    expect(header).toHaveTextContent(/^More$/);
  });

  it('an operator has no such column', async () => {
    renderNotes('operator');
    await screen.findByText(NOTE);
    expect(screen.queryByRole('button', MORE)).toBeNull();
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'When',
      'Kind',
      'What',
      'Who',
    ]);
  });

  it('a removed text says who took it out, when and why; the removal is an entry of its own', async () => {
    const at = Date.UTC(2026, 11, 11, 8, 0);
    const world = createWorld(at);
    const note = addNote(world, ['c017', 'c018'], NOTE, 'mlefevre');
    const fields = { text: 'PSU replaced', part: 'PSU', serial: 'S-1', ticket: 'RMA-1' };
    const logged = addLogbookEntry(world, 'c017', fields, 'mlefevre');
    world.now = Date.UTC(2026, 11, 11, 8, 59);
    removeText(world, note.id, 'it held a password', 'jdoe');
    removeText(world, logged.id, 'a name', 'jdoe');
    const source = createSimulatorSource(world);
    render(<JournalTab />, { wrapper: nowWrapper(source, 'admin', '/operations?jq=c017') });
    const row = await rowOf(/^Text removed by jdoe, .*password$/);
    expect(row).toHaveTextContent(
      'Notec[017-018] Text removed by jdoe, 11 Dec 08:59 UTC: it held a password'
    );
    expect(row).toHaveTextContent('mlefevre');
    expect(within(row).queryByRole('button')).toBeNull();
    expect(await rowOf(/^Text removed by jdoe, .*a name$/)).toHaveTextContent(
      'Text removed by jdoe, 11 Dec 08:59 UTC: a name, part PSU, serial S-1, RMA-1'
    );
    const removal = await rowOf('Removed the text of a note by mlefevre: it held a password');
    expect(removal).toHaveTextContent(/Removalc\[017-018\] Removed the text/);
    expect(removal).toHaveTextContent(/you$/);
    expect(within(removal).queryByRole('button')).toBeNull();
  });

  it('says when in short, with the full date a hover away, and who as "you"', async () => {
    renderNotes('admin');
    const row = await rowOf(NOTE);
    const when = row.querySelector('time')!;
    expect(when).toHaveTextContent(/^(\d+ \w{3} )?\d\d:\d\d( UTC)?$/);
    expect(when).toHaveAttribute('title', expect.stringMatching(/ 20\d\d \d\d:\d\d/));
    fireEvent.change(search(), { target: { value: 'Purging' } });
    expect(await rowOf(/Purging old scratch/)).toHaveTextContent(/you$/);
  });

  it('has a footer past 25 entries only', async () => {
    const world = createWorld(Date.UTC(2026, 11, 11, 9));
    for (let n = 1; n <= 30; n++) addNote(world, ['c017'], `Note ${n}`, 'mlefevre');
    render(<JournalTab />, { wrapper: nowWrapper(createSimulatorSource(world), 'operator') });
    await screen.findByText('Note 30');
    const footer = () => screen.queryByRole('navigation');
    expect(screen.getAllByRole('row')).toHaveLength(1 + 25);
    expect(footer()).toBeInTheDocument();
    fireEvent.change(search(), { target: { value: 'Note 30' } });
    await waitFor(() => expect(screen.queryByText('Note 29')).toBeNull());
    expect(footer()).toBeNull();
  });

  it('on a phone, an entry is its whole text, then its time, its kind and who', async () => {
    setWindowWidth(390);
    renderNotes('admin');
    const list = await screen.findByRole('list', { name: 'Journal' });
    const text = within(list).getByText(NOTE);
    const card = text.closest('li')!;
    expect(text.closest('.truncate')).toBeNull();
    expect(within(card).getByRole('link', { name: 'c[017-018]' })).toBeInTheDocument();
    expect(card).toHaveTextContent(/\d\d:\d\d( UTC)? · Note · mlefevre$/);
    // An admin's "…" is at the end of its first line.
    expect(within(card).getByRole('button', MORE)).toBeInTheDocument();
  });

  it('keeps the entry it was opened on while the page turns', async () => {
    const { source } = renderNotes('admin');
    const removed = vi.spyOn(source.store, 'removeText').mockResolvedValue();
    fireEvent.click(within(await rowOf(NOTE)).getByRole('button', MORE));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove text…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove the text of this note' });
    fireEvent.change(search(), { target: { value: 'NVMe' } });
    await screen.findByText(/NVMe swapped/);
    expect(dialog).toHaveTextContent(NOTE);
    expect(dialog).toHaveTextContent('mlefevre on c[017-018]');
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Reason/ }), {
      target: { value: 'it held a password' },
    });
    await act(
      async () => void fireEvent.click(screen.getByRole('button', { name: 'Remove text' }))
    );
    expect(removed).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^n-/),
      'it held a password',
      'jdoe'
    );
  });
});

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

  it('shows the lines of a note', async () => {
    renderTab('/operations?jq=c017', 'operator', (s) =>
      s.store.addNote(['c017'], 'fan swapped\nto watch', 'jdoe')
    );
    const said = await screen.findByText(/fan swapped/);
    expect(said.textContent).toMatch(/fan swapped\nto watch$/);
    expect(said).toHaveClass('whitespace-pre-line');
  });

  it('a claim row says "Assigned", not the wire verb', async () => {
    renderTab('/operations?jq=c017');
    const row = await rowOf(/Assigned/);
    expect(row).toHaveTextContent('c017');
    expect(row).toHaveTextContent('Assigned');
    expect(row).not.toHaveTextContent(/take/);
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
    // Loaded first: while the table loads, placeholder rows stand in for the body.
    await screen.findByText(/BMC firmware 2\.14 to 2\.16/);
    expect(screen.queryByText(/Hung on an NFS mount/)).not.toBeInTheDocument();
    expect(screen.queryByText(/NVMe swapped/)).not.toBeInTheDocument();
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

  it('says that a node set is too long for the address', async () => {
    renderTab(`/operations?node=c[${'001,'.repeat(600)}001]`);
    expect(await screen.findByRole('textbox', { name: 'Node' })).toHaveAccessibleDescription(
      'A node set is at most 2048 characters'
    );
  });

  it('says "in 3 batches"', async () => {
    renderTab('/operations', 'operator', (s) => {
      s.store.recordAction(
        { hosts: expand('c[001-017]'), action: 'Power off', text: 'rack move', batches: 3 },
        'jdoe'
      );
      s.store.recordAction(
        { hosts: ['c003', 'c004'], action: 'Power on', text: 'one go', batches: 1 },
        'jdoe'
      );
    });
    const row = await rowOf(/rack move/);
    expect(row).toHaveTextContent('Power off: rack move, in 3 batches');
    const one = await rowOf(/one go/);
    expect(one).not.toHaveTextContent(/batch/);
  });

  it('a node opens its Journal, a logbook entry too, a set the Hosts page', async () => {
    renderTab();
    const action = await rowOf(/Hung on an NFS mount/);
    expect(within(action).getByRole('link', { name: 'login3' })).toHaveAttribute(
      'href',
      '/hosts/login3/journal'
    );
    const logbook = await rowOf(/NVMe swapped/);
    expect(within(logbook).getByRole('link', { name: 'c145' })).toHaveAttribute(
      'href',
      '/hosts/c145/journal'
    );
    const set = await rowOf(/BMC firmware 2\.14/);
    expect(within(set).getByRole('link', { name: 'c[321-352]' })).toHaveAttribute(
      'href',
      '/hosts?nodes=c%5B321-352%5D'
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

  it('an operator reads the journal on a source with no action', async () => {
    const source = { ...createSimulatorSource(), can: CAN_NOTHING };
    render(<JournalTab />, { wrapper: nowWrapper(source, 'operator', '/operations') });
    expect(await screen.findByText(/Hung on an NFS mount/)).toBeInTheDocument();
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

  it('sends no query, and says nothing found, for a node outside the group', async () => {
    const { queryJournal } = renderTab('/operations?group=fn_gpu&node=c001');
    expect(
      await screen.findByText('Nothing in the journal for these filters.')
    ).toBeInTheDocument();
    expect(queryJournal).not.toHaveBeenCalled();
  });

  it('ignores an unknown group: the default view, no hosts sent', async () => {
    const { queryJournal } = renderTab('/operations?group=nope');
    await screen.findByText(/Hung on an NFS mount/);
    expect(queryJournal.mock.calls.every(([q]) => q.hosts.length === 0)).toBe(true);
    expect(screen.getByLabelText('Group')).toHaveValue('');
    expect(screen.queryByRole('option', { name: 'nope' })).not.toBeInTheDocument();
  });

  it('offers Clear filters only when a filter is set', async () => {
    const { queryJournal } = renderTab('/operations?jq=zzzz');
    await screen.findByText('Nothing in the journal for these filters.');
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
    expect(queryJournal).toHaveBeenCalled();
  });

  it('shows Since your visit only when ?since leads, and sends it', async () => {
    const recent = new Date(Date.now() - 3_600_000).toISOString();
    const first = renderTab(`/operations?since=${recent}`);
    expect(await screen.findByText('Since your visit')).toBeInTheDocument();
    await waitFor(() => expect(first.queryJournal).toHaveBeenCalled());
    expect(first.queryJournal.mock.calls.at(-1)![0].since).toBe(Date.parse(recent));
  });

  it('hides Since your visit when the period reaches back further', async () => {
    const old = new Date(Date.now() - 20 * 86_400_000).toISOString();
    const { queryJournal } = renderTab(`/operations?period=24h&since=${old}`);
    await waitFor(() => expect(queryJournal).toHaveBeenCalled());
    expect(screen.queryByText('Since your visit')).not.toBeInTheDocument();
    expect(queryJournal.mock.calls.at(-1)![0].since).toBeGreaterThan(Date.parse(old));
  });

  it('ties the note to the search by aria-describedby', () => {
    renderTab();
    const note = screen.getByText(/What was done through BBUI/);
    expect(search()).toHaveAttribute('aria-describedby', note.id);
  });

  it('goes back to page 1 on a filter change', async () => {
    renderTab('/operations', 'operator', (s) => {
      for (let i = 1; i <= 30; i++)
        s.store.addNote(['c001'], `bulk ${String(i).padStart(2, '0')}`, 'jdoe');
    });
    await screen.findByText('bulk 30');
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(screen.queryByText('bulk 30')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('radio', { name: 'Notes' }));
    await screen.findByText('bulk 30');
  });

  it('clamps the page when the total shrinks under it', async () => {
    let total = 60;
    const entry = (i: number): JournalEntry => ({
      id: `n-${i}`,
      kind: 'note',
      hosts: ['c001'],
      action: null,
      text: `row ${i}`,
      removed: null,
      part: null,
      serial: null,
      ticket: null,
      batches: null,
      by: 'jdoe',
      at: Date.now(),
    });
    const real = createSimulatorSource();
    const queryJournal = vi.fn(async (q: JournalQuery): Promise<JournalPage> => ({
      entries: Array.from({ length: Math.max(0, Math.min(q.limit, total - q.offset)) }, (_, i) =>
        entry(q.offset + i)
      ),
      total,
      authors: [],
    }));
    const source = { ...real, queryJournal } as DataSource;
    render(
      <DataSourceProvider source={source}>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
          <MemoryRouter>
            <JournalTab />
          </MemoryRouter>
        </RoleContext>
      </DataSourceProvider>
    );
    await screen.findByText('row 0');
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await screen.findByText('row 25');
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await screen.findByText('row 50');
    total = 30;
    act(() => {
      source.store.addNote(['c001'], 'moves the revision', 'jdoe');
    });
    await screen.findByText('row 25');
    expect(queryJournal.mock.calls.at(-1)![0].offset).toBe(25);
  });
});

describe('JournalTab, with a journal that answers late', () => {
  // Only Date is faked: the source's own timers still run, and its clock moves when the test says.
  // Two seconds before a minute, so that the minute passes in two ticks of the simulator.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 11, 21, 9, 59, 58));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Holds every query until `answer` lets the simulator's answers through.
  function lateJournal() {
    const waiting: (() => void)[] = [];
    let asked = 0;
    return {
      asked: () => asked,
      prepare(s: DataSource) {
        const fast = s.queryJournal;
        s.queryJournal = (q) => {
          asked++;
          return new Promise((resolve, reject) =>
            waiting.push(() => fast(q).then(resolve, reject))
          );
        };
      },
      answer: () =>
        act(async () => {
          for (const go of waiting.splice(0)) go();
        }),
    };
  }
  const busy = () => screen.getByRole('table', { name: 'Journal' }).getAttribute('aria-busy');

  it('loads on a Period change and when Since your visit goes, not when a minute passes', async () => {
    const late = lateJournal();
    const visit = new Date(Date.now() - 3_600_000).toISOString();
    renderTab(`/operations?since=${visit}`, 'operator', late.prepare);
    await waitFor(() => expect(late.asked()).toBe(1));
    await late.answer();
    await waitFor(() => expect(busy()).toBeNull());

    // The visit goes: the window is the 90 days now, not the hour since the visit.
    fireEvent.click(screen.getByRole('button', { name: /remove/i }));
    await waitFor(() => expect(late.asked()).toBe(2));
    expect(busy()).toBe('true');
    await late.answer();
    await waitFor(() => expect(busy()).toBeNull());

    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '7d' } });
    await waitFor(() => expect(late.asked()).toBe(3));
    expect(busy()).toBe('true');
    await late.answer();
    await waitFor(() => expect(busy()).toBeNull());

    // The next minute slides the 7 days: asked again, the rows stay as they are.
    vi.setSystemTime(Date.now() + 2_000);
    await waitFor(() => expect(late.asked()).toBe(4), { timeout: 3_000 });
    expect(busy()).toBeNull();
    await late.answer();
  });
});
