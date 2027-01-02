import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import type { ActionJob, LogLine, ReadFailure, ReadState, SlurmJob } from '../../data/model';
import { RoleContext, roleValue } from '../../app/role';
import { ToolsContext } from '../../app/site';
import { OPTIONAL_TOOLS } from '../../app/mode';
import { CAN_ALL } from '../../data/fixtures/can';
import type { LogQuery } from '../../data/logQuery';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { hostFixture, storeUnread, withoutSupervision } from '../../data/fixtures/hosts';
import { HostLogs } from './HostLogs';
import { InventoryTab } from './InventoryTab';
import { JobsTab } from './JobsTab';
import { JournalPage } from './JournalPage';

afterEach(() => vi.restoreAllMocks());

const source = createSimulatorSource();
const WithSource = ({ children }: { children: ReactNode }) => (
  <DataSourceProvider source={source}>{children}</DataSourceProvider>
);

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);
const ANSWERED: ReadState = { asOf: NOW, failure: null };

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
  message: '',
  started: NOW - 1000,
  ended: NOW,
  done: 1,
  results: { c017: { ok: true, detail: '' } },
};

describe('JobsTab', () => {
  it('lists Job (mono), Name, User, Account, Partition, CPUs, Started, Runtime, Nodes (mono)', () => {
    render(
      <WithSource>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, null)}>
          <MemoryRouter>
            <JobsTab input={hostFixture('c001')} jobs={[slurmJob]} read={ANSWERED} />
          </MemoryRouter>
        </RoleContext>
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
      'CPUs',
      'Started',
      'Runtime',
      'Nodes',
    ]);
    expect(within(table).getByText('4821')).toHaveClass('font-mono');
    const nodes = within(table).getByRole('link', { name: 'c[017-018]' });
    expect(nodes).toHaveClass('font-mono');
    expect(nodes).toHaveAttribute('href', '/hosts?nodes=c%5B017-018%5D');
    expect(within(table).getByText('physics')).toBeInTheDocument();
  });

  it('says why no job runs: "No job runs on c017.", "It is drained…"', () => {
    render(
      <WithSource>
        <JobsTab input={hostFixture('c017')} jobs={[]} read={ANSWERED} />
      </WithSource>
    );
    expect(screen.getByText('No job runs on c017.')).toBeInTheDocument();
    expect(screen.getByText('It is drained: no new job starts.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says "It is draining…", not drained, while Slurm still runs jobs on the node', () => {
    const { detail, ...rest } = hostFixture('c017');
    const host = { ...detail.host, draining: true };
    render(
      <WithSource>
        <JobsTab input={{ ...rest, detail: { ...detail, host } }} jobs={[]} read={ANSWERED} />
      </WithSource>
    );
    // Slurm says that jobs still run on it.
    expect(screen.getByText('No job listed on c017.')).toBeInTheDocument();
    expect(screen.getByText('It is draining: no new job starts.')).toBeInTheDocument();
    expect(screen.queryByText(/drained/)).toBeNull();
  });

  it("says io01's sentence, as the card does: not a Slurm node", () => {
    render(
      <WithSource>
        <JobsTab input={hostFixture('io01')} jobs={[]} read={ANSWERED} />
      </WithSource>
    );
    expect(screen.getByText('No job runs on io01.')).toBeInTheDocument();
    expect(screen.getByText('Not a Slurm node: no job runs here.')).toBeInTheDocument();
  });

  it('says "No data yet from Slurm", as the card does, when Slurm never answered', () => {
    render(
      <WithSource>
        <JobsTab input={hostFixture('never-slurm')} jobs={[]} read={ANSWERED} />
      </WithSource>
    );
    expect(screen.getByText('No data yet from Slurm')).toBeInTheDocument();
    expect(screen.queryByText(/Not a Slurm node/)).toBeNull();
  });
});

describe('HostLogs', () => {
  const line = (n: number): LogLine => ({
    id: `l${n}`,
    ts: NOW + n,
    host: 'c017',
    unit: 'sshd',
    level: 'info',
    text: `line ${n}.`,
  });

  /** The section on a Loki that answers `answer`; `tails` are the followings it was asked for. */
  async function show(
    answer: (q: LogQuery) => Promise<LogLine[]> = () => Promise.resolve([line(1)]),
    {
      times = 'local',
      url = '/hosts/c017/logs',
      count = async () => ({ error: 2, warning: 0, info: 12_480 }),
    }: { times?: 'local' | 'utc'; url?: string; count?: DataSource['countLogs'] } = {}
  ) {
    const queryLogs = vi.fn(answer);
    const countLogs = vi.fn(count);
    const tails: Parameters<DataSource['tailLogs']>[1][] = [];
    const loki: DataSource = {
      ...source,
      queryLogs,
      countLogs,
      tailLogs: (_, on) => {
        tails.push(on);
        return () => {};
      },
    };
    const onPaused = vi.fn();
    const at = (paused: boolean) => (
      <MemoryRouter initialEntries={[url]}>
        <DataSourceProvider source={loki}>
          <PreferencesContext
            value={{
              preferences: { ...DEFAULT_PREFERENCES, times },
              setPreference: () => {},
              appearance: DEFAULT_APPEARANCE,
              setAppearance: () => {},
            }}
          >
            <HostLogs host="c017" paused={paused} onPaused={onPaused} />
          </PreferencesContext>
        </DataSourceProvider>
      </MemoryRouter>
    );
    const view = render(at(false));
    await act(async () => {});
    return { ...view, queryLogs, countLogs, tails, onPaused, pause: () => view.rerender(at(true)) };
  }
  const log = () => screen.getByRole('log', { name: 'Logs of c017' });
  const status = () => screen.getByRole('status', { name: 'Lines shown' });

  it('asks for the lines of that host alone, on the range of the page', async () => {
    const { queryLogs } = await show(undefined, { url: '/hosts/c017/logs?range=6h' });
    expect(queryLogs.mock.calls.map(([q]) => q)).toEqual([
      expect.objectContaining({ only: 'c017', host: '', levels: [], windowMs: 6 * 3_600_000 }),
    ]);
    expect(log()).toHaveTextContent('line 1.');
    expect(screen.getByRole('button', { name: /Open in Explore/ })).toBeInTheDocument();
  });

  it('follows, and stops while the page is paused', async () => {
    const { tails, pause } = await show();
    act(() => tails[0]!.onLines([line(2)], false));
    expect(log()).toHaveTextContent('line 2.');
    pause();
    act(() => tails[0]!.onLines([line(3)], false));
    expect(log()).not.toHaveTextContent('line 3.');
  });

  it('says when lines may be missing, and reads again', async () => {
    const { tails, queryLogs } = await show();
    act(() => tails[0]!.onMissing!({ from: 0, to: 60_000 }));
    expect(screen.getByRole('alert')).toHaveTextContent(/^Lines from .* may be missing\./);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Read again' })));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(queryLogs).toHaveBeenCalledTimes(2);
  });

  it('draws the 400 newest lines, and says so', async () => {
    await show(() => Promise.resolve(Array.from({ length: 450 }, (_, i) => line(i + 1))));
    // jsdom has no layout: the viewer draws the first lines alone.
    expect(log()).toHaveTextContent('line 51.');
    expect(log()).not.toHaveTextContent('line 50.');
    expect(status()).toHaveTextContent(
      /^400 newest lines of the last 30 minutes shown, 400 at most\. Following/
    );
  });

  it('asks for the unit, the levels and the text of the address, and shows the LogQL', async () => {
    const { queryLogs } = await show(undefined, {
      url: '/hosts/c017/logs?unit=sshd&level=error,warning&contains=refused',
    });
    expect(queryLogs.mock.calls.map(([q]) => q)).toEqual([
      expect.objectContaining({
        only: 'c017',
        unit: 'sshd',
        levels: ['error', 'warning'],
        contains: 'refused',
      }),
    ]);
    expect(
      screen.getByText(/^\{job="syslog", host="c017", .*"\} \|~ "\(\?i\)refused"/)
    ).toBeVisible();
    // The unit of a link is in the list, whatever the site has.
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveValue('sshd');
  });

  it('asks again without a level that is turned off, and keeps the last one on', async () => {
    const { queryLogs } = await show();
    const level = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
    await act(async () => fireEvent.click(level('info')));
    expect(queryLogs.mock.lastCall![0].levels).toEqual(['error', 'warning']);
    await act(async () => fireEvent.click(level('warning')));
    await act(async () => fireEvent.click(level('error')));
    expect(level('error')).toHaveAttribute('aria-pressed', 'true');
    expect(queryLogs.mock.lastCall![0].levels).toEqual(['error']);
  });

  const counted = () =>
    within(screen.getByRole('group', { name: 'Level' }))
      .getAllByRole('button')
      .map((button) => button.textContent);

  it('counts the lines of each level for the range and the filters, whatever the levels', async () => {
    const { countLogs } = await show(undefined, {
      url: '/hosts/c017/logs?range=24h&unit=sshd&level=error&contains=refused',
    });
    expect(countLogs.mock.calls.map(([q]) => q)).toEqual([
      expect.objectContaining({
        only: 'c017',
        unit: 'sshd',
        contains: 'refused',
        windowMs: 24 * 3_600_000,
      }),
    ]);
    expect(screen.getByRole('button', { name: 'error, 2 lines' })).toBeInTheDocument();
    const info = screen.getByRole('button', { name: 'info, 12\u00a0480 lines', pressed: false });
    await act(async () => fireEvent.click(info));
    expect(countLogs).toHaveBeenCalledTimes(1);
  });

  it('counts again every 30 s, and has no count when Loki gives none', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    try {
      const count = vi
        .fn<DataSource['countLogs']>()
        .mockResolvedValueOnce({ error: 2, warning: 0, info: 1 })
        .mockRejectedValue(new Error('Loki does not answer.'));
      await show(undefined, { count });
      expect(screen.getByRole('button', { name: 'info, 1 line' })).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(29_999));
      expect(count).toHaveBeenCalledTimes(1);
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(count).toHaveBeenCalledTimes(2);
      expect(counted()).toEqual(['error', 'warning', 'info']);
      // The lines are there all the same.
      expect(log()).toHaveTextContent('line 1.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts again every 5 minutes past a day, a week being heavy to read', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    try {
      const { countLogs } = await show(undefined, { url: '/hosts/c017/logs?range=7d' });
      await act(() => vi.advanceTimersByTimeAsync(299_999));
      expect(countLogs).toHaveBeenCalledTimes(1);
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(countLogs).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens a line, and filters on its unit from there', async () => {
    const { queryLogs } = await show();
    fireEvent.click(within(log()).getByRole('button', { name: /line 1\./ }));
    const drawer = screen.getByRole('dialog', { name: 'Log line' });
    await act(async () =>
      fireEvent.click(within(drawer).getByRole('button', { name: /filter.*unit|unit.*filter/i }))
    );
    expect(queryLogs.mock.lastCall![0].unit).toBe('sshd');
  });

  it('leaves the page stopped by its button as it is, for the next section', async () => {
    const { pause, unmount, onPaused } = await show();
    pause();
    unmount();
    expect(onPaused).not.toHaveBeenCalled();
  });

  it('makes the page go again when it leaves, once a scroll has stopped it', async () => {
    const { pause, unmount, onPaused } = await show(() =>
      Promise.resolve(Array.from({ length: 100 }, (_, i) => line(i + 1)))
    );
    // jsdom has no layout: a window of 320 px on 2,000 px of lines, scrolled to the top.
    const sizes = { scrollHeight: 2000, clientHeight: 320, scrollTop: 400 };
    for (const [key, value] of Object.entries(sizes)) {
      Object.defineProperty(log(), key, { configurable: true, value });
    }
    fireEvent.scroll(log());
    expect(onPaused.mock.calls).toEqual([[true]]);
    pause();
    unmount();
    expect(onPaused.mock.calls).toEqual([[true], [false]]);
  });

  it('says that it is loading before the first answer, not that there is no line', async () => {
    await show(() => new Promise(() => {}));
    expect(screen.getByText('Loading lines…')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('No log lines');
  });

  it('says why a query failed, and keeps the lines when the following fails', async () => {
    const failed = await show(() => Promise.reject(new Error('Loki does not answer.')));
    expect(screen.getByText('The query failed')).toBeInTheDocument();
    expect(screen.getByText('Loki does not answer.')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('No log lines');
    failed.unmount();
    const { tails } = await show();
    act(() => tails[0]!.onError('Loki does not answer.'));
    expect(log()).toHaveTextContent('line 1.');
    expect(screen.getByText('Could not refresh: Loki does not answer.')).toBeInTheDocument();
    act(() => tails[0]!.onError(null));
    expect(screen.queryByText(/Could not refresh/)).toBeNull();
  });

  it('draws the level of a warning', async () => {
    await show(() => Promise.resolve([{ ...line(1), level: 'warning' }]));
    expect(within(log()).getByText('WARN')).toBeInTheDocument();
  });

  it('opens Explore on the LogQL of the host, in the panes parameter', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await show(undefined, { url: '/hosts/c017/logs?range=6h' });
    fireEvent.click(screen.getByRole('button', { name: /Explore/ }));
    const url = new URL(String(open.mock.calls[0]![0]));
    const panes = JSON.parse(url.searchParams.get('panes')!) as Record<
      string,
      { queries: { expr: string }[]; range: { from: string } }
    >;
    const pane = Object.values(panes)[0]!;
    expect(pane.queries.map(({ expr }) => expr)).toEqual(['{job="syslog", host="c017"}']);
    expect(pane.range.from).toBe('now-6h');
  });

  it('says "Times in UTC." in UTC only', async () => {
    const utc = await show(undefined, { times: 'utc' });
    expect(status()).toHaveTextContent(/^Times in UTC\. 1 newest line /);
    utc.unmount();
    await show();
    expect(status()).not.toHaveTextContent('UTC');
  });
});

describe('JournalPage', () => {
  /**
   * c017 with a note, a logbook entry and one event; the events leave when `withEvent` is false,
   * the note and the logbook entry when `withStore` is false. `store` is how the read of these two
   * went, when it is not well, and `eventsRead` how that of the events went. `withLoki`: whether the
   * site has it, where the audit of the packs is.
   */
  function renderPage({
    withEvent = true,
    withStore = true,
    store,
    eventsRead,
    withLoki = true,
    withSupervision = true,
  }: {
    withEvent?: boolean;
    withStore?: boolean;
    store?: ReadState;
    eventsRead?: ReadState;
    withLoki?: boolean;
    withSupervision?: boolean;
  } = {}) {
    const base = hostFixture('c017');
    const note = {
      id: 'n1',
      hosts: ['c017'],
      text: 'fan is loud',
      removed: null,
      by: 'jdoe',
      at: NOW - 3000,
    };
    const entry = {
      id: 'l1',
      text: 'PSU swapped',
      removed: null,
      part: 'PSU',
      serial: null,
      ticket: null,
      by: 'jdoe',
      at: NOW - 2000,
    };
    const whole = {
      ...base,
      detail: {
        ...base.detail,
        reads: {
          ...base.detail.reads,
          ...(store && { store }),
          ...(eventsRead && { events: eventsRead }),
        },
        store: {
          ...base.detail.store,
          notes: withStore ? [note] : [],
          logbook: withStore ? [entry] : [],
        },
      },
      now: NOW,
      events: withEvent ? base.events.slice(0, 1).map((e) => ({ ...e, ts: NOW - 1000 })) : [],
    };
    const read = store?.asOf === null ? storeUnread(whole, store.failure) : whole;
    const input = withSupervision ? read : withoutSupervision(read);
    render(
      <WithSource>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
          <ToolsContext value={new Set(withLoki ? OPTIONAL_TOOLS : [])}>
            <MemoryRouter>
              <JournalPage input={input} actions={[actionJob]} onLogbook={() => {}} />
            </MemoryRouter>
          </ToolsContext>
        </RoleContext>
      </WithSource>
    );
  }
  const show = (name: string) =>
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Show' })).getByText(name));

  it('lists a note, a logbook entry and an event, under the add field', () => {
    renderPage();
    const panel = screen.getByRole('region', { name: 'Journal' });
    expect(within(panel).getByText('Notes, logbook and events of this host')).toBeInTheDocument();
    expect(
      within(panel).getByRole('textbox', { name: 'Add a note for the team' })
    ).toBeInTheDocument();
    const list = within(panel).getByRole('list', { name: 'Journal of c017' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(list).toHaveTextContent('fan is loud');
    expect(list).toHaveTextContent('PSU swapped');
    // In this order: the add field, Show, then the lines.
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const field = within(panel).getByRole('textbox', { name: 'Add a note for the team' });
    const showGroup = within(panel).getByRole('radiogroup', { name: 'Show' });
    expect(follows(field, showGroup)).toBe(true);
    expect(follows(showGroup, list)).toBe(true);
  });

  it('Notes in Show leaves only the note', () => {
    renderPage();
    show('Notes');
    const items = within(screen.getByRole('list', { name: 'Journal of c017' })).getAllByRole(
      'listitem'
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('fan is loud');
  });

  it('Events with no event says so', () => {
    renderPage({ withEvent: false });
    show('Events');
    expect(screen.getByText('No event yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Journal of c017' })).toBeNull();
    show('All');
    expect(screen.queryByText('Nothing in this journal yet.')).toBeNull();
  });

  it('with no note, no logbook entry and no event, All says the journal is empty', () => {
    renderPage({ withEvent: false, withStore: false });
    const panel = screen.getByRole('region', { name: 'Journal' });
    expect(within(panel).getByText('Nothing in this journal yet.')).toBeInTheDocument();
    expect(within(panel).queryByRole('list', { name: 'Journal of c017' })).toBeNull();
  });

  describe('while the store has not answered', () => {
    const UNREAD = "No answer yet from BBUI's store.";
    const never: ReadState = { asOf: null, failure: null };

    it('says so over the events, and under every filter that has what it keeps', () => {
      renderPage({ store: never });
      const panel = within(screen.getByRole('region', { name: 'Journal' }));
      expect(panel.getByText(UNREAD)).toBeInTheDocument();
      expect(panel.getAllByRole('listitem')).toHaveLength(1);
      for (const filter of ['Notes', 'Logbook']) {
        show(filter);
        expect(panel.getByText(UNREAD)).toBeInTheDocument();
        expect(panel.queryByText(/^No (note|logbook entry) yet/)).toBeNull();
      }
      // The packs' events wait for no store.
      show('Events');
      expect(panel.queryByText(UNREAD)).toBeNull();
      expect(panel.getAllByRole('listitem')).toHaveLength(1);
    });

    it('is not an empty journal', () => {
      renderPage({ withEvent: false, store: never });
      const panel = within(screen.getByRole('region', { name: 'Journal' }));
      expect(panel.getByText(UNREAD)).toBeInTheDocument();
      expect(panel.queryByText('Nothing in this journal yet.')).toBeNull();
      show('Events');
      expect(panel.getByText('No event yet.')).toBeInTheDocument();
    });

    it('names Supervision under the store when it has not answered either', () => {
      renderPage({ withEvent: false, store: never, eventsRead: never });
      const panel = within(screen.getByRole('region', { name: 'Journal' }));
      const title = panel.getByText(UNREAD);
      const description = panel.getByText(/Supervision/);
      expect(description).toHaveTextContent('No data yet from Supervision');
      expect(
        title.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });
  });

  describe('on a site without Loki, which has the audit of the packs', () => {
    const bare = { withEvent: false, withStore: false };
    const journal = () => within(screen.getByRole('region', { name: 'Journal' }));
    const SUPERVISION = 'No note, logbook entry or Supervision event yet.';

    it.each([
      ['with Supervision', true, SUPERVISION],
      ['without Supervision', false, 'No note or logbook entry yet.'],
    ] as const)('All says what it has none of, %s', (_, withSupervision, said) => {
      renderPage({ ...bare, withLoki: false, withSupervision });
      expect(journal().getByText(said)).toBeInTheDocument();
      expect(journal().queryByText('Nothing in this journal yet.')).toBeNull();
      show('Notes');
      expect(journal().getByText('No note yet.')).toBeInTheDocument();
      show('Logbook');
      expect(journal().getByText('No logbook entry yet.')).toBeInTheDocument();
    });

    it('Events speaks of Supervision alone where the site has it', () => {
      renderPage({ ...bare, withLoki: false });
      show('Events');
      expect(journal().getByText('Supervision has no event of it.')).toBeInTheDocument();
      expect(journal().queryByText('No event yet.')).toBeNull();
    });

    it('Events alone says what it needs without Supervision', () => {
      renderPage({ withEvent: false, withLoki: false, withSupervision: false });
      expect(journal().getAllByRole('listitem')).toHaveLength(2);
      expect(journal().queryByText('Not configured')).toBeNull();
      show('Events');
      expect(journal().getByText('Not configured')).toBeInTheDocument();
      expect(
        journal().getByText('This card needs Loki, which is not configured on this site.')
      ).toBeInTheDocument();
      expect(journal().queryByText('No event yet.')).toBeNull();
      // The rest of the journal stays there.
      expect(
        journal().getByRole('textbox', { name: 'Add a note for the team' })
      ).toBeInTheDocument();
      show('All');
      expect(journal().getAllByRole('listitem')).toHaveLength(2);
    });

    it('still says first that Supervision, or the store, has not answered', () => {
      const never: ReadState = { asOf: null, failure: null };
      renderPage({ ...bare, withLoki: false, eventsRead: never });
      expect(journal().getByText('No data yet from Supervision')).toBeInTheDocument();
      expect(journal().queryByText(SUPERVISION)).toBeNull();
      show('Events');
      expect(journal().getByText('No data yet from Supervision')).toBeInTheDocument();
      cleanup();
      renderPage({ ...bare, withLoki: false, store: never });
      expect(journal().getByText("No answer yet from BBUI's store.")).toBeInTheDocument();
      expect(journal().queryByText(SUPERVISION)).toBeNull();
    });
  });

  it('says that its notes are old once the store no longer answers, but not of the events', () => {
    const failure: ReadFailure = {
      kind: 'down',
      message: 'BBUI does not answer.',
      since: 1,
      count: 2,
      refusedLogin: false,
    };
    renderPage({ store: { asOf: 1, failure } });
    const panel = within(screen.getByRole('region', { name: 'Journal' }));
    expect(panel.getByText('fan is loud')).toBeInTheDocument();
    expect(panel.getByText('Could not refresh: BBUI does not answer.')).toBeInTheDocument();
    show('Events');
    expect(panel.queryByText(/Could not refresh/)).toBeNull();
  });

  it('shows the Actions panel after the Journal', () => {
    renderPage();
    const journal = screen.getByRole('region', { name: 'Journal' });
    const actions = screen.getByRole('region', { name: 'Actions' });
    expect(
      journal.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      within(actions).getByRole('table', { name: 'Actions on this host' })
    ).toBeInTheDocument();
  });
});

describe('InventoryTab', () => {
  it('shows the Inventory and Drift panels, and no logbook', () => {
    const { detail } = hostFixture('c211');
    render(<InventoryTab detail={detail} known={new Set(['rack', 'hw', 'os'])} watched />);
    const inventory = screen.getByRole('region', { name: 'Inventory' });
    const drift = screen.getByRole('region', { name: 'Drift' });
    expect(
      inventory.compareDocumentPosition(drift) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Logbook' })).toBeNull();
  });

  it('shows no row for what no host has, and "Unknown" for what other hosts have', () => {
    const { detail } = hostFixture('c211');
    const nothing = { rack: null, hw: null, os: null, ip: null, ibIp: null, bmcIp: null };
    const bare = { ...detail, inventory: { ...detail.inventory, ...nothing } };
    const rows = () => {
      const panel = screen.getByRole('region', { name: 'Inventory' });
      expect(panel).not.toHaveTextContent(/null/);
      return within(panel)
        .getAllByRole('term')
        .map((t) => [t.textContent, t.nextElementSibling?.textContent]);
    };
    const { rerender } = render(<InventoryTab detail={bare} known={new Set()} watched />);
    expect(rows()).toEqual([['Groups', 'fn_compute']]);
    rerender(<InventoryTab detail={bare} known={new Set(['rack', 'hw', 'os'])} watched />);
    expect(rows()).toEqual([
      ['Groups', 'fn_compute, Unknown hardware, Unknown OS'],
      ['Rack', 'Unknown'],
    ]);
    // The interfaces that the federator names, one with no address included.
    const interfaces = [
      { name: 'eno1', ip: '10.10.2.11' },
      { name: 'eno2', ip: '' },
    ];
    const named = { ...bare, inventory: { ...bare.inventory, ip: '10.10.2.11', interfaces } };
    rerender(<InventoryTab detail={named} known={new Set()} watched />);
    expect(rows()).toEqual([
      ['Groups', 'fn_compute'],
      ['eno1', '10.10.2.11'],
      ['eno2', '—'],
    ]);
  });

  it('says why the addresses are missing, and why they are old', () => {
    const { detail } = hostFixture('c211');
    const failure = {
      kind: 'refused',
      message: "The cluster's host list answered HTTP 403.",
      since: 1,
      count: 2,
      refusedLogin: false,
    } as const;
    const card = (read: ReadState, interfaces?: { name: string; ip: string }[]) => {
      const inventory = { ...detail.inventory, ip: null, ibIp: null, interfaces };
      const reads = { ...detail.reads, inventory: read };
      return <InventoryTab detail={{ ...detail, inventory, reads }} known={new Set()} watched />;
    };
    const panel = () => screen.getByRole('region', { name: 'Inventory' });
    const { rerender } = render(card({ asOf: null, failure: null }));
    expect(panel()).toHaveTextContent('AddressesNo answer yet from the host list.');
    rerender(card({ asOf: null, failure }));
    expect(panel()).toHaveTextContent('AddressesYour account cannot read the host list.');
    rerender(card({ asOf: 1, failure: null }, [{ name: 'eno1', ip: '10.10.2.11' }]));
    expect(panel()).not.toHaveTextContent(/Addresses|Could not refresh/);
    rerender(card({ asOf: 1, failure }, [{ name: 'eno1', ip: '10.10.2.11' }]));
    expect(panel()).toHaveTextContent('Could not refresh: Your account cannot read the host list.');
    expect(panel()).toHaveTextContent('eno110.10.2.11');
  });

  it('takes the whole width on a site with no Supervision, without the drift', () => {
    const { detail } = hostFixture('c211');
    render(<InventoryTab detail={detail} known={new Set()} watched={false} />);
    expect(screen.queryByRole('region', { name: 'Drift' })).toBeNull();
    const grid = screen.getByRole('region', { name: 'Inventory' }).parentElement!;
    expect(grid.className).not.toMatch(/grid-cols-2/);
  });
});
