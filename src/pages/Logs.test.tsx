import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../app/appearance';
import { DirectorProvider } from '../app/directorContext';
import { DEFAULT_PREFERENCES } from '../app/preferences';
import { PreferencesContext } from '../app/preferencesContext';
import { RoleContext, roleValue } from '../app/role';
import { ConfigContext, DEFAULT_CONFIG, LIVE_DEFAULTS, type Config } from '../config';
import { CAN_ALL } from '../data/fixtures/can';
import { DataSourceProvider, type DataSource } from '../data/source';
import { compileLogQuery, placesOf, type LogQuery } from '../data/logQuery';
import type { LogLine, ReadFailure, Snapshot } from '../data/model';
import { ReadError } from '../data/readError';
import { filterInput } from '../app/shortcuts';
import { createSimulatorSource } from '../sim';
import type { Director } from '../sim/director';
import { setWindowWidth } from '../test-window';
import { Logs } from './Logs';
import { MAX_LINES, PHONE_LINES } from './logs/lines';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

const NOW = 1_000_100;

// A source whose snapshot and Loki the test moves on by hand: `queryLogs` answers from the lines
// held, as the window and the filters say, and `feed` delivers new lines to the open tails.
function controlled(initial: LogLine[] = []) {
  const real = createSimulatorSource();
  const base = real.getSnapshot();
  const placeOf = placesOf(base.hosts);
  let snapshot: Snapshot = { ...base, now: NOW };
  let held = initial;
  const listeners = new Set<() => void>();
  const tails = new Set<{ q: LogQuery; on: Parameters<DataSource['tailLogs']>[1] }>();
  const source: DataSource = {
    ...real,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSnapshot: () => snapshot,
    queryLogs: (q) => {
      const matches = compileLogQuery(q, placeOf);
      return Promise.resolve(
        held.filter((l) => l.ts >= NOW - q.windowMs && matches(l)).slice(-q.limit)
      );
    },
    queryLogUnits: () => Promise.resolve([...new Set(held.flatMap((l) => l.unit ?? []))].sort()),
    tailLogs: (q, on) => {
      const tail = { q, on };
      tails.add(tail);
      return () => tails.delete(tail);
    },
    queryRange: () => Promise.resolve({ name: '', points: [] }),
  };
  return {
    source,
    director: real.director,
    /** `cut`: the source left other lines out of the delivery. */
    feed: (more: LogLine[], cut = false) =>
      act(() => {
        held = [...held, ...more];
        for (const { q, on } of tails) {
          const matches = compileLogQuery(q, placeOf);
          const mine = more.filter(matches);
          if (mine.length > 0 || cut) on.onLines(mine, cut);
        }
      }),
    /** The following fails with that message, or goes again. */
    fail: (message: string | null) =>
      act(() => {
        for (const { on } of tails) on.onError(message);
      }),
    /** The source says that lines written between these times may be missing. */
    miss: (from: number, to: number) =>
      act(() => {
        for (const { on } of tails) on.onMissing?.({ from, to });
      }),
    /** How the read of the packs' actions, by which the banner judges Loki, last failed. */
    actionsFail: (failure: ReadFailure | null) =>
      act(() => {
        const audit = { ...snapshot.reads.audit, failure };
        snapshot = { ...snapshot, reads: { ...snapshot.reads, audit } };
        listeners.forEach((l) => l());
      }),
    /** Moves the clock of the snapshot on, with no new line. */
    advance: (ms: number) =>
      act(() => {
        snapshot = { ...snapshot, now: snapshot.now + ms };
        listeners.forEach((l) => l());
      }),
    /** Whether the host list has answered. */
    hostList: (answered: boolean) =>
      act(() => {
        const inventory = { asOf: answered ? NOW : null, failure: null };
        snapshot = {
          ...snapshot,
          hosts: answered ? base.hosts : [],
          reads: { ...snapshot.reads, inventory },
        };
        listeners.forEach((l) => l());
      }),
  };
}

function Where() {
  return <output data-testid="search">{useLocation().search}</output>;
}

// With a Director, the page is the demo's.
function mountLogs(
  source: DataSource,
  times: 'local' | 'utc' = 'local',
  url = '/',
  director?: Director,
  config: Config = DEFAULT_CONFIG
) {
  const page = (
    <DataSourceProvider source={source}>
      <PreferencesContext
        value={{
          preferences: { ...DEFAULT_PREFERENCES, times },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
          <MemoryRouter initialEntries={[url]}>
            <Logs />
            <Where />
          </MemoryRouter>
        </RoleContext>
      </PreferencesContext>
    </DataSourceProvider>
  );
  return render(
    <ConfigContext value={{ config, warning: null }}>
      {director ? <DirectorProvider director={director}>{page}</DirectorProvider> : page}
    </ConfigContext>
  );
}

const loadingLines = () => screen.queryByText('Loading lines…');

// Mounts the page and waits for its first query to answer.
async function renderLogs(...args: Parameters<typeof mountLogs>) {
  const view = mountLogs(...args);
  await waitFor(() => expect(loadingLines()).not.toBeInTheDocument());
  return view;
}

/** Lets that much of a fake time pass. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** The page on a fake time, for what waits until the typing has paused. */
async function renderPaused(...args: Parameters<typeof mountLogs>) {
  vi.useFakeTimers();
  mountLogs(...args);
  await pass(0);
  expect(loadingLines()).not.toBeInTheDocument();
}
/** How long the typing pauses before Loki is asked. */
const TYPING_MS = 300;
afterEach(() => void vi.useRealTimers());

const line = (n: number, over: Partial<LogLine> = {}): LogLine => ({
  id: `t${n}`,
  ts: 1_000_000 + n,
  host: 'c001',
  unit: 'sshd',
  level: 'info',
  text: `test line ${n}`,
  ...over,
});
const status = () => screen.getByRole('status', { name: 'Lines shown' });

describe('the filter the / key reaches', () => {
  it('is the line search', async () => {
    const { source } = controlled();
    await renderLogs(source);
    expect(filterInput()).toBe(screen.getByLabelText('Line contains'));
  });
});

describe('the filters in the URL', () => {
  const where = () => screen.getByTestId('search').textContent;

  it('a filter change updates the URL, and a reload keeps it', async () => {
    const { source } = controlled();
    const view = await renderLogs(source);
    fireEvent.change(screen.getByLabelText('Hosts'), { target: { value: 'g04' } });
    fireEvent.click(screen.getByRole('button', { name: /^info/, pressed: true }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), {
      target: { value: '6h' },
    });
    fireEvent.change(screen.getByLabelText('Line contains'), { target: { value: 'sshd' } });
    const url = where()!;
    const p = new URLSearchParams(url);
    expect([p.get('host'), p.get('level'), p.get('range'), p.get('contains')]).toEqual([
      'g04',
      'error,warning',
      '6h',
      'sshd',
    ]);
    view.unmount();
    await renderLogs(controlled().source, 'local', `/${url}`);
    expect(screen.getByLabelText('Hosts')).toHaveValue('g04');
    expect(screen.getByRole('button', { name: /^info/, pressed: false })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Time range' })).toHaveValue('6h');
    expect(screen.getByLabelText('Line contains')).toHaveValue('sshd');
  });

  it('an unknown level or range falls back to the default', async () => {
    const { source } = controlled();
    await renderLogs(source, 'local', '/?level=bogus&range=3w');
    expect(screen.getByRole('button', { name: /^info/, pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Time range' })).toHaveValue('30m');
  });

  it('Logs keeps 5m and gains 30m', async () => {
    const { source } = controlled();
    await renderLogs(source);
    const values = within(screen.getByRole('combobox', { name: 'Time range' }))
      .getAllByRole('option')
      .map((o) => o.getAttribute('value'));
    expect(values).toEqual(['5m', '15m', '30m', '1h', '6h', '24h', '7d']);
  });

  it('a filter change keeps the range of the URL', async () => {
    const { source } = controlled();
    await renderLogs(source, 'local', '/?range=1h&alert=a1');
    fireEvent.change(screen.getByLabelText('Hosts'), { target: { value: 'g04' } });
    const p = new URLSearchParams(where()!);
    expect([p.get('range'), p.get('host'), p.get('alert')]).toEqual(['1h', 'g04', 'a1']);
  });
});

describe('the logs page', () => {
  it('says under its title what it reads', async () => {
    await renderLogs(controlled().source);
    expect(screen.getByText('Loki, with the logs of every host')).toBeInTheDocument();
  });

  it('shows the LogQL of the filters and of the window, read-only, and updates it with them', async () => {
    const { source } = controlled();
    await renderLogs(source);
    expect(screen.getByText('{job="syslog"}')).toBeInTheDocument();
    // One limit on screen, the viewer's: the query's own sits behind a help button.
    expect(screen.getByText(/for the last 30 minutes/)).toBeInTheDocument();
    // A button, so the keyboard and touch reach it; a title on a span would not be.
    expect(
      screen.getByRole('button', { name: /^Loki is asked for at most 1000 lines per query/ })
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Hosts'), { target: { value: 'g04' } });
    fireEvent.click(screen.getByRole('button', { name: /^info/, pressed: true }));
    const query = screen.getByText(
      '{job="syslog", host=~"g04.*"} | level=~"(?i)emergency|emerg|panic|fatal|alert|critical|crit|error|err|warning|warn"'
    );
    expect(query.tagName).toBe('CODE');
    // Read-only: no field carries it.
    expect(screen.queryByDisplayValue(query.textContent!)).not.toBeInTheDocument();
  });

  it('the time range control sits in the page header, before Saved', async () => {
    const { source } = controlled();
    await renderLogs(source);
    const range = screen.getByRole('combobox', { name: 'Time range' });
    expect(range).toHaveDisplayValue('Last 30 minutes');
    expect(screen.getAllByRole('button', { name: 'Pause' })).toHaveLength(1);
    const saved = screen.getByRole('button', { name: /Saved/ });
    const explore = screen.getByRole('button', { name: /Open in Explore/ });
    const heading = screen.getByRole('heading', { level: 1, name: 'Logs' });
    const header = heading.closest('header') ?? heading.parentElement!.parentElement!;
    expect(header).toContainElement(range);
    expect(range.compareDocumentPosition(saved) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(saved.compareDocumentPosition(explore) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(header).not.toContainElement(screen.getByLabelText('Hosts'));
  });

  it('draws the Loki warning level as the viewer WARN', async () => {
    const c = controlled([line(1, { level: 'warning' }), line(2, { level: 'error' })]);
    await renderLogs(c.source);
    const log = screen.getByRole('log', { name: 'Host logs' });
    expect(within(log).getByText('WARN')).toBeInTheDocument();
    expect(within(log).getByText('ERROR')).toBeInTheDocument();
  });

  describe('the lines of each level', () => {
    const button = (name: string) => screen.getByRole('button', { name });
    const counting = (countLogs: DataSource['countLogs']) => ({
      ...controlled([line(1)]).source,
      countLogs: vi.fn(countLogs),
    });
    const ERRORS = 'error, 12\u00a0480 lines';
    const COUNTS = { error: 12_480, warning: 3, info: 0 };

    it('are counted up to a range of 1 hour', async () => {
      const source = counting(() => Promise.resolve(COUNTS));
      await renderLogs(source, 'local', '/?range=1h&unit=sshd');
      await waitFor(() => expect(button(ERRORS)).toBeInTheDocument());
      expect(button('info, 0 lines')).toBeInTheDocument();
      expect(source.countLogs).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ unit: 'sshd', windowMs: 3_600_000 }),
        expect.any(AbortSignal),
        2000
      );
    });

    it('are not beyond it, nor with no host to ask for', async () => {
      const source = counting(() => Promise.resolve(COUNTS));
      const { unmount } = await renderLogs(source, 'local', '/?range=6h');
      expect(button('error')).toBeInTheDocument();
      unmount();
      await renderLogs(source, 'local', '/?range=1h&rack=nowhere');
      expect(button('error')).toBeInTheDocument();
      expect(source.countLogs).not.toHaveBeenCalled();
    });

    it('are not asked again once Loki took too long, until the filters change', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const late = new ReadError('down', 'Loki took more than 2 seconds.', { late: true });
      const source = counting((q) =>
        q.unit === '' ? Promise.reject(late) : Promise.resolve(COUNTS)
      );
      await renderLogs(source);
      await waitFor(() => expect(button('error')).toBeInTheDocument());
      await act(() => vi.advanceTimersByTimeAsync(120_000));
      expect(source.countLogs).toHaveBeenCalledTimes(1);
      fireEvent.change(screen.getByLabelText('Unit'), { target: { value: 'sshd' } });
      await waitFor(() => expect(button(ERRORS)).toBeInTheDocument());
      vi.useRealTimers();
    });

    it('are asked again after any other failure', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      let isDown = true;
      const source = counting(() =>
        isDown ? Promise.reject(new ReadError('down', 'No.')) : Promise.resolve(COUNTS)
      );
      await renderLogs(source);
      await waitFor(() => expect(button('error')).toBeInTheDocument());
      isDown = false;
      await act(() => vi.advanceTimersByTimeAsync(31_000));
      await waitFor(() => expect(button(ERRORS)).toBeInTheDocument());
      vi.useRealTimers();
    });
  });

  it('shows the 50 newest lines on a phone, the newest first, and says so', async () => {
    setWindowWidth(390);
    const c = controlled(Array.from({ length: PHONE_LINES + 10 }, (_, i) => line(i)));
    await renderLogs(c.source);
    const log = screen.getByRole('log', { name: 'Host logs' });
    const shown = within(log).getAllByText(/^sshd: test line \d+$/);
    expect(shown).toHaveLength(PHONE_LINES);
    expect(shown[0]).toHaveTextContent(`sshd: test line ${PHONE_LINES + 9}`);
    expect(status()).toHaveTextContent('50 newest lines of the last 30 minutes shown, 50 at most.');
  });

  describe('on a phone that scrolls', () => {
    /** Scrolls the page by hand: how far its top is, and where the lines then start. */
    async function scrolled() {
      setWindowWidth(390);
      const c = controlled([line(1), line(2)]);
      await renderLogs(c.source);
      const at = (top: number, lines: number) => {
        document.body.scrollTop = top;
        const box = screen.getByRole('log', { name: 'Host logs' });
        for (let el: HTMLElement | null = box; el && el !== document.body; el = el.parentElement) {
          el.getBoundingClientRect = () => new DOMRect(0, lines, 300, 900);
        }
        fireEvent.scroll(document.body);
      };
      return { ...c, at };
    }

    it('stops past the newest line, and goes again at the top of the page', async () => {
      const { at, feed } = await scrolled();
      at(400, 370);
      expect(status()).toHaveTextContent('Following');
      at(800, -30);
      expect(status()).toHaveTextContent('Stopped, 0 new lines since');
      feed([line(3)]);
      expect(status()).toHaveTextContent('Stopped, 1 new line since');
      // The newest line shows again, and the reader may still be at the one under it.
      at(700, 70);
      expect(status()).toHaveTextContent('Stopped');
      at(0, 770);
      await waitFor(() => expect(status()).toHaveTextContent('Following'));
    });

    it('goes again at the top with no line left to show', async () => {
      const { at } = await scrolled();
      at(800, -30);
      expect(status()).toHaveTextContent('Stopped');
      fireEvent.click(screen.getByRole('button', { name: /^error/, pressed: true }));
      fireEvent.click(screen.getByRole('button', { name: /^info/, pressed: true }));
      await screen.findByText('No line matches these filters');
      expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
      document.body.scrollTop = 0;
      fireEvent.scroll(document.body);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeVisible());
    });

    it('stays stopped at the top when a button stopped it', async () => {
      const { at } = await scrolled();
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      at(800, -30);
      at(0, 770);
      expect(status()).toHaveTextContent('Stopped');
    });
  });

  it('says what it shows while it follows', async () => {
    const c = controlled([line(1), line(2)]);
    await renderLogs(c.source, 'local', '/?range=15m');
    expect(status()).toHaveTextContent(/^2 newest lines of the last 15 minutes shown, 400 at most/);
    expect(status()).toHaveTextContent('Following: new lines come in as Loki gets them');
    c.feed([line(3)]);
    expect(status()).toHaveTextContent(/^3 newest lines of the last 15 minutes shown/);
    expect(screen.getByText(/test line 3/)).toBeInTheDocument();
  });

  it('counts the new lines while paused, and shows them on resume', async () => {
    const c = controlled([line(1), line(2)]);
    await renderLogs(c.source);
    const log = () => screen.getByRole('log', { name: 'Host logs' });
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(status()).toHaveTextContent(/Stopped, 0 new lines since/);
    c.feed([line(3)]);
    expect(status()).toHaveTextContent(/Stopped, 1 new line since/);
    c.feed([line(4), line(5)]);
    expect(status()).toHaveTextContent(/Stopped, 3 new lines since/);
    expect(within(log()).queryByText(/test line 5/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() => expect(within(log()).getByText(/test line 5/)).toBeInTheDocument());
    expect(status()).not.toHaveTextContent(/stopped/i);
  });

  it('does not count lines already drawn as new when a paused view asks again', async () => {
    const c = controlled([line(1), line(2)]);
    await renderLogs(c.source);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    c.feed([line(3), line(4)]);
    expect(status()).toHaveTextContent(/Stopped, 2 new lines since/);
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), {
      target: { value: '1h' },
    });
    await waitFor(() => expect(status()).toHaveTextContent(/Stopped, 0 new lines since/));
    expect(await screen.findByText(/test line 4/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Jump to latest/ })).toHaveTextContent(
      /^Jump to latest$/
    );
  });

  it.each([
    { count: 0, says: 'Stopped, there may be new lines since.' },
    { count: 1, says: 'Stopped, at least 1 new line since.' },
    { count: 3, says: 'Stopped, at least 3 new lines since.' },
    { count: 999, says: 'Stopped, at least 999 new lines since.' },
    { count: 1000, says: 'Stopped, more than 1000 new lines since.' },
  ])(
    'says how sure its count is when the source left lines out while paused: $count',
    async ({ count, says }) => {
      const c = controlled([line(1)]);
      await renderLogs(c.source);
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      const more = Array.from({ length: count }, (_, i) => line(i + 2));
      c.feed(more, true);
      expect(status()).toHaveTextContent(says);
    }
  );

  it.each([
    { count: 0, unsure: 'there may be new lines since.', sure: '1 new line since.' },
    { count: 3, unsure: 'at least 3 new lines since.', sure: '4 new lines since.' },
  ])(
    'is not sure of its count while the following fails, and is again once it goes: $count',
    async ({ count, unsure, sure }) => {
      const c = controlled([line(1)]);
      await renderLogs(c.source);
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      c.feed(Array.from({ length: count }, (_, i) => line(i + 2)));
      c.fail('Loki does not answer.');
      expect(status()).toHaveTextContent(`Stopped, ${unsure}`);
      c.feed([line(count + 2)]);
      c.fail(null);
      expect(status()).toHaveTextContent(`Stopped, ${sure}`);
    }
  );

  it('stays unsure of its count when the source left lines out before it goes again', async () => {
    const c = controlled([line(1)]);
    await renderLogs(c.source);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    c.fail('Loki does not answer.');
    c.feed([line(2)], true);
    c.fail(null);
    expect(status()).toHaveTextContent('Stopped, at least 1 new line since.');
  });

  it('keeps the lines while the following fails, with why, until it goes again', async () => {
    const c = controlled([line(1)]);
    await renderLogs(c.source);
    c.fail('Loki does not answer.');
    expect(screen.getByText('Could not refresh: Loki does not answer.')).toBeInTheDocument();
    expect(screen.getByRole('log', { name: 'Host logs' })).toHaveTextContent('test line 1');
    c.fail(null);
    expect(screen.queryByText(/Could not refresh/)).not.toBeInTheDocument();
  });

  describe('says when lines may be missing', () => {
    const line = (n: number, ts: number): LogLine => ({
      id: `m${n}`,
      ts,
      host: 'c001',
      unit: 'sshd',
      level: 'info',
      text: `line ${n}`,
    });
    const message = () => screen.queryByText(/may be missing/);

    it('with its times, until the reader reads again, which gives them', async () => {
      const { source, feed, miss } = controlled([line(1, NOW - 600_000)]);
      mountLogs(source, 'utc');
      await screen.findByText(/line 1$/);
      expect(message()).toBeNull();
      miss(NOW - 500_000, NOW - 300_000);
      // NOW is 00:16:40.
      expect(message()).toHaveTextContent(
        'Lines from 00:08 UTC to 00:12 UTC may be missing. BBUI could not read Loki then.'
      );
      await feed([line(3, NOW)]);
      expect(message()).toBeInTheDocument();
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Read again' })));
      expect(message()).toBeNull();
      expect(screen.getByRole('heading', { level: 1, name: 'Logs' })).toHaveFocus();
      expect(await screen.findByText(/line 3$/)).toBeInTheDocument();
    });

    it('with the day of a time that is not today', async () => {
      const { source, miss } = controlled([line(1, NOW - 600_000)]);
      mountLogs(source, 'utc');
      await screen.findByText(/line 1$/);
      miss(NOW - 7_200_000, NOW - 300_000);
      expect(message()).toHaveTextContent(
        /^Lines from 31 Dec 22:16 UTC to 00:12 UTC may be missing\./
      );
    });

    it('until it follows again too, and while no line matches', async () => {
      const { source, miss } = controlled();
      mountLogs(source);
      await screen.findByText('No line matches these filters');
      miss(NOW - 500_000, NOW - 300_000);
      expect(message()).toBeInTheDocument();
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Pause' })));
      expect(message()).toBeInTheDocument();
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Resume' })));
      expect(message()).toBeNull();
    });

    it('not when the page shows its newest lines alone, all written after', async () => {
      const { source, feed, miss } = controlled([line(0, NOW - 400_000)]);
      mountLogs(source);
      await screen.findByText(/line 0$/);
      miss(NOW - 500_000, NOW - 300_000);
      expect(message()).toBeInTheDocument();
      await feed(Array.from({ length: MAX_LINES }, (_, i) => line(i + 1, NOW - 1_000 + i)));
      expect(message()).toBeNull();
    });
  });

  it('says that the following fails when no line matches too, and not that it follows', async () => {
    const c = controlled();
    await renderLogs(c.source);
    expect(status()).toHaveTextContent('Following: new lines come in as Loki gets them.');
    c.fail('Loki does not answer.');
    expect(screen.getByText('Could not refresh: Loki does not answer.')).toBeInTheDocument();
    expect(status()).not.toHaveTextContent('Following');
    c.fail(null);
    expect(screen.queryByText(/Could not refresh/)).not.toBeInTheDocument();
    expect(status()).toHaveTextContent('Following');
  });

  it('does not say that it follows while the banner says that Loki does not answer', async () => {
    const c = controlled([line(1)]);
    await renderLogs(c.source);
    const FOLLOWING = 'Following: new lines come in as Loki gets them.';
    const down = {
      kind: 'down' as const,
      message: 'Loki does not answer.',
      since: NOW,
      refusedLogin: false,
    };
    // One silence may be an accident: the banner waits for the second.
    c.actionsFail({ ...down, count: 1 });
    expect(status()).toHaveTextContent(FOLLOWING);
    c.actionsFail({ ...down, count: 2 });
    expect(status()).toHaveTextContent('1 newest line of the ');
    expect(status()).not.toHaveTextContent('Following');
    c.actionsFail(null);
    expect(status()).toHaveTextContent(FOLLOWING);
    // Paused, the count may be too low for the same reason.
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(status()).toHaveTextContent('Stopped, 0 new lines since.');
    c.actionsFail({ ...down, count: 2 });
    expect(status()).toHaveTextContent('Stopped, there may be new lines since.');
    c.feed([line(2)]);
    expect(status()).toHaveTextContent('Stopped, at least 1 new line since.');
    // BBUI, which failed, is back, and has not asked Loki yet.
    c.actionsFail({ ...down, count: 2, toolSince: null, unsure: true });
    expect(status()).toHaveTextContent('Stopped, at least 1 new line since.');
    c.actionsFail(null);
    expect(status()).toHaveTextContent('Stopped, 1 new line since.');
  });

  it('measures how far back the lines go against the window of a query asked again', async () => {
    vi.useFakeTimers();
    try {
      const c = controlled([line(1, { ts: NOW - 28 * 60_000 })]);
      const queryLogs = vi
        .fn(c.source.queryLogs)
        .mockRejectedValueOnce(new Error('Loki does not answer.'));
      mountLogs({ ...c.source, queryLogs });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByText('Loki does not answer.')).toBeInTheDocument();
      c.advance(10 * 60_000);
      queryLogs.mockResolvedValueOnce([line(1, { ts: NOW - 19 * 60_000 })]);
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(status()).toHaveTextContent('1 newest line of the last 30 minutes shown');
      // One minute after the window of that query starts.
      expect(status()).not.toHaveTextContent('back to');
    } finally {
      vi.useRealTimers();
    }
  });

  it('lists the units the source names, and the one of the address when it is not among them', async () => {
    const c = controlled([line(1, { unit: 'slurmd' }), line(2)]);
    await renderLogs(c.source, 'local', '/?unit=chronyd');
    const units = () =>
      within(screen.getByLabelText('Unit'))
        .getAllByRole('option')
        .map((o) => o.textContent);
    await waitFor(() => expect(units()).toEqual(['Every unit', 'chronyd', 'slurmd', 'sshd']));
    expect(screen.getByLabelText('Unit')).toHaveValue('chronyd');
    fireEvent.change(screen.getByLabelText('Unit'), { target: { value: 'sshd' } });
    expect(units()).toEqual(['Every unit', 'slurmd', 'sshd']);
  });

  it('pauses when the user scrolls up from the newest line', async () => {
    const c = controlled([line(1), line(2)]);
    await renderLogs(c.source);
    const log = screen.getByRole('log', { name: 'Host logs' });
    // jsdom has no layout: say the log is taller than its view and the user is far from the end.
    Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 5_000 });
    log.scrollTop = 1_000;
    fireEvent.scroll(log);
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeInTheDocument();
    expect(status()).toHaveTextContent(/Stopped, 0 new lines since/);
  });

  it('asks again for the window the user picks', async () => {
    const c = controlled([line(1, { ts: NOW - 3_600_000 }), line(2)]);
    await renderLogs(c.source);
    expect(screen.queryByText(/test line 1/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), {
      target: { value: '6h' },
    });
    expect(await screen.findByText(/test line 1/)).toBeInTheDocument();
    expect(screen.getByText('for the last 6 hours')).toBeInTheDocument();
    expect(status()).toHaveTextContent(/^2 newest lines of the last 6 hours shown/);
  });

  it('says how far back the lines go when the window is longer than what the source keeps', async () => {
    const c = controlled([line(1), line(2)]);
    await renderLogs(c.source);
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), {
      target: { value: '24h' },
    });
    await waitFor(() => expect(status()).toHaveTextContent(/of the last 24 hours shown/));
    expect(status()).toHaveTextContent(/, back to \d{2}:\d{2}:\d{2}\./);
    expect(status()).not.toHaveTextContent('UTC');
  });

  it('does not claim a start it does not know when the lines reach the window', async () => {
    const c = controlled([line(1, { ts: NOW - 900_000 }), line(2)]);
    await renderLogs(c.source, 'local', '/?range=15m');
    expect(status()).toHaveTextContent(/^2 newest lines of the last 15 minutes shown/);
    expect(status()).not.toHaveTextContent('back to');
  });

  it('does not say how far back the lines go when they leave out less than a tenth of the window', async () => {
    // 15 minutes: the oldest line is 60 s after the start, a tenth is 90 s.
    const c = controlled([line(1, { ts: NOW - 840_000 }), line(2)]);
    await renderLogs(c.source, 'local', '/?range=15m');
    expect(status()).toHaveTextContent(/^2 newest lines of the last 15 minutes shown/);
    expect(status()).not.toHaveTextContent('back to');
  });

  it('measures how far back the lines go against the window of the query, while paused too', async () => {
    // 15 minutes: the oldest line is 5 minutes after the start of the window the query had.
    const c = controlled([line(1, { ts: NOW - 600_000 }), line(2)]);
    await renderLogs(c.source, 'local', '/?range=15m');
    expect(status()).toHaveTextContent(/, back to \d{2}:\d{2}:\d{2}\./);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    c.advance(600_000);
    expect(status()).toHaveTextContent(/Stopped, 0 new lines since/);
    expect(status()).toHaveTextContent(/, back to \d{2}:\d{2}:\d{2}\./);
  });

  it('says the lines are loading, not that none match, while a query is in flight', async () => {
    const c = controlled([line(1)]);
    const source: DataSource = { ...c.source, queryLogs: () => new Promise(() => {}) };
    mountLogs(source);
    expect(loadingLines()).toBeInTheDocument();
    expect(screen.queryByText('No line matches these filters')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('No log lines');
  });

  it('asks Loki once the typing settles, not on every key', async () => {
    const c = controlled([line(1)]);
    const queryLogs = vi.fn(c.source.queryLogs);
    await renderPaused({ ...c.source, queryLogs });
    expect(queryLogs).toHaveBeenCalledTimes(1);
    for (const value of ['g', 'g0', 'g04']) {
      fireEvent.change(screen.getByLabelText('Hosts'), { target: { value } });
    }
    for (const value of ['o', 'oo', 'oom']) {
      fireEvent.change(screen.getByLabelText('Line contains'), { target: { value } });
    }
    // The query shown follows the typing at once.
    expect(screen.getByText('{job="syslog", host=~"g04.*"} |~ "(?i)oom"')).toBeInTheDocument();
    await pass(TYPING_MS - 1);
    expect(queryLogs).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(queryLogs).toHaveBeenCalledTimes(2);
    expect(queryLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ host: 'g04', contains: 'oom' }),
      expect.any(AbortSignal)
    );
  });

  it('asks Loki at once for a level or a time range', async () => {
    const c = controlled([line(1)]);
    const queryLogs = vi.fn(c.source.queryLogs);
    await renderLogs({ ...c.source, queryLogs });
    fireEvent.click(screen.getByRole('button', { name: /^info/, pressed: true }));
    expect(queryLogs).toHaveBeenCalledTimes(2);
    fireEvent.change(screen.getByRole('combobox', { name: 'Time range' }), {
      target: { value: '6h' },
    });
    expect(queryLogs).toHaveBeenCalledTimes(3);
  });

  it('keeps the viewer, not an empty message, when a filter asks again', async () => {
    const c = controlled([line(1), line(2)]);
    const queryLogs = vi.fn(c.source.queryLogs);
    await renderPaused({ ...c.source, queryLogs });
    const log = screen.getByRole('log', { name: 'Host logs' });
    // The second query does not answer: the page stays as it is while one runs.
    queryLogs.mockReturnValue(new Promise(() => {}));
    fireEvent.change(screen.getByLabelText('Hosts'), { target: { value: 'c' } });
    await pass(TYPING_MS);
    expect(queryLogs).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('log', { name: 'Host logs' })).toBe(log);
    expect(screen.queryByText('No line matches these filters')).not.toBeInTheDocument();
  });

  it('says why a query failed, and no longer says it follows', async () => {
    const c = controlled();
    const source: DataSource = {
      ...c.source,
      queryLogs: () => Promise.reject(new Error('loki answered 502')),
    };
    await renderLogs(source);
    expect(screen.getByText(/loki answered 502/)).toBeInTheDocument();
    expect(status()).not.toHaveTextContent(/following/i);
    expect(status()).not.toHaveTextContent('newest line');
  });

  it('shows the times in UTC in the viewer, the opened line and the footer when the preference says so', async () => {
    // The runner's own zone is UTC: move the browser's zone so that local and UTC differ.
    vi.stubEnv('TZ', 'Asia/Tokyo');
    // 400.1 s after the epoch: 00:06:40 in UTC, 09:06:40 in Tokyo. The lines start late in the window.
    const c = controlled([line(1, { ts: NOW - 600_000 }), line(2)]);
    await renderLogs(c.source, 'utc');
    const log = screen.getByRole('log', { name: 'Host logs' });
    expect(log).toHaveTextContent('00:06:40');
    expect(status()).toHaveTextContent('back to 00:06:40 UTC.');
    fireEvent.click(within(log).getByText(/test line 1/));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('00:06:40');
    expect(dialog).not.toHaveTextContent('09:06:40');
  });

  it('in UTC the status says "Times in UTC." and the oldest time ends with UTC; in Local, neither', async () => {
    const lines = [line(1, { ts: NOW - 600_000 }), line(2)];
    const utc = controlled(lines);
    const view = await renderLogs(utc.source, 'utc');
    expect(status()).toHaveTextContent(/^Times in UTC\. /);
    expect(status()).toHaveTextContent(/back to \d{2}:\d{2}:\d{2} UTC\./);
    view.unmount();
    const local = controlled(lines);
    await renderLogs(local.source, 'local');
    expect(status()).not.toHaveTextContent('Times in UTC.');
    expect(status()).not.toHaveTextContent('UTC');
  });

  it('the query limit help sits right after the Host logs title', async () => {
    const { source } = controlled();
    await renderLogs(source);
    const title = screen.getByRole('heading', { name: 'Host logs', level: 2 });
    const help = screen.getByRole('button', {
      name: /^Loki is asked for at most 1000 lines per query.*up to a range of 1 hour/,
    });
    expect(title.nextElementSibling).toContainElement(help);
  });

  it('a click on a line opens its drawer', async () => {
    const c = controlled([line(1), line(2, { host: 'g002', text: 'gpu line' })]);
    await renderLogs(c.source);
    expect(screen.queryByRole('dialog')).toBeNull();
    const log = screen.getByRole('log', { name: 'Host logs' });
    fireEvent.click(within(log).getByText(/gpu line/));
    expect(screen.getByRole('dialog')).toHaveTextContent('gpu line');
  });

  it('filters on the host of a line from its details', async () => {
    const c = controlled([line(1, { host: 'c001' }), line(2, { host: 'g002', text: 'gpu line' })]);
    await renderPaused(c.source);
    const log = screen.getByRole('log', { name: 'Host logs' });
    fireEvent.click(within(log).getByText(/gpu line/));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Filter on host' }));
    expect(screen.getByLabelText('Hosts')).toHaveValue('g002');
    await pass(TYPING_MS);
    expect(screen.queryByText(/test line 1/)).not.toBeInTheDocument();
    expect(screen.getByText(/gpu line/)).toBeInTheDocument();
  });

  it('names the Explore URL, with the LogQL in it, in a toast', async () => {
    const { source, director } = controlled();
    await renderLogs(source, 'local', '/', director);
    fireEvent.change(screen.getByLabelText('Hosts'), { target: { value: 'g04' } });
    fireEvent.click(screen.getByRole('button', { name: /Open in Explore/ }));
    const [title, options] = vi.mocked(toast).mock.calls[0]!;
    expect(title).toBe('Open in Explore');
    const url = new URL(String(options!.description).replace('Would open ', ''));
    expect(url.origin + url.pathname).toBe('http://mg1:3000/explore');
    expect(url.searchParams.get('panes')).toContain('host=~\\"g04.*\\"');
    expect(url.searchParams.get('panes')).toContain('"range":{"from":"now-30m","to":"now"}');
  });

  it('has no link to Explore on a site that does not name its Loki there', async () => {
    const config = { ...DEFAULT_CONFIG, logs: LIVE_DEFAULTS.logs };
    await renderLogs(controlled().source, 'local', '/', undefined, config);
    expect(screen.queryByRole('button', { name: /Open in Explore/ })).toBeNull();
  });

  describe('with more hosts than Loki can be asked for', () => {
    it.each([
      ['/?host=c[0001-5000]', 'Use a prefix, such as c0.'],
      ['/?group=fn_compute', 'Set logs.labels.group, or filter on a prefix.'],
    ])('asks nothing on %s, and says what to do', async (url, advice) => {
      const c = controlled([line(1)]);
      const real = c.source.getSnapshot();
      const hosts = Array.from({ length: 5000 }, (_, i) => ({
        ...real.hosts.find((h) => h.group === 'fn_compute')!,
        name: `c${String(i + 1).padStart(4, '0')}`,
      }));
      const snapshot = { ...real, hosts };
      const queryLogs = vi.fn(c.source.queryLogs);
      const source = { ...c.source, getSnapshot: () => snapshot, queryLogs };
      await renderLogs(source, 'local', url);
      expect(screen.getByText('Too many hosts')).toBeInTheDocument();
      expect(
        screen.getByText(
          `This filter names 5000 hosts, more than BBUI asks Loki for at once. ${advice}`
        )
      ).toBeInTheDocument();
      expect(queryLogs).not.toHaveBeenCalled();
      expect(screen.queryByRole('log')).toBeNull();
      expect(screen.queryByText(/newest line/)).toBeNull();
      expect(screen.queryByRole('button', { name: /Open in Explore/ })).toBeNull();
    });
  });

  describe('the racks', () => {
    const racksIn = () =>
      within(screen.getByLabelText('Rack'))
        .getAllByRole('option')
        .map((option) => option.textContent);
    /** The source with the racks of its hosts written by `rackOf`. */
    const withRacks = (source: DataSource, rackOf: (i: number) => string | null): DataSource => {
      const real = source.getSnapshot();
      const hosts = real.hosts.map((h, i) => ({ ...h, rack: rackOf(i) }));
      const snapshot = { ...real, hosts };
      return { ...source, getSnapshot: () => snapshot };
    };

    it('are in natural order under "Every rack", and the one picked goes to the address', async () => {
      const { source } = controlled();
      await renderLogs(withRacks(source, (i) => ['r10', 'r9', 'r100', null][i % 4]!));
      expect(racksIn()).toEqual(['Every rack', 'r9', 'r10', 'r100']);
      fireEvent.change(screen.getByLabelText('Rack'), { target: { value: 'r10' } });
      expect(screen.getByTestId('search')).toHaveTextContent('?rack=r10');
      fireEvent.change(screen.getByLabelText('Rack'), { target: { value: '' } });
      expect(screen.getByTestId('search')).toBeEmptyDOMElement();
    });

    it('have the one of the address among them when the site does not', async () => {
      await renderLogs(
        withRacks(controlled().source, () => 'r1'),
        'local',
        '/?rack=r0'
      );
      expect(racksIn()).toEqual(['Every rack', 'r0', 'r1']);
      expect(screen.getByLabelText('Rack')).toHaveValue('r0');
    });

    it('have no filter on a site with none', async () => {
      await renderLogs(withRacks(controlled().source, () => null));
      expect(screen.getByLabelText('Group')).toBeInTheDocument();
      expect(screen.queryByLabelText('Rack')).toBeNull();
    });
  });

  it('asks nothing for more prefixes than it can, and says so', async () => {
    const c = controlled([line(1)]);
    const queryLogs = vi.fn(c.source.queryLogs);
    // Of one length: none covers another.
    const prefixes = Array.from({ length: 5000 }, (_, i) => `c${i + 1000}`).join(',');
    await renderLogs({ ...c.source, queryLogs }, 'local', `/?host=${prefixes}`);
    expect(screen.getByText('Too many prefixes')).toBeInTheDocument();
    expect(screen.queryByText('Too many hosts')).toBeNull();
    expect(screen.getByText(/^This filter has 5000 prefixes, more than/)).toBeInTheDocument();
    expect(queryLogs).not.toHaveBeenCalled();
  });

  const NO_HOST = 'No host matches these filters, so Loki is not asked.';

  it.each([
    '/?group=fn_none',
    '/?group=fn_compute&host=zz',
    '/?rack=r99',
    '/?rack=r05&group=fn_gpu',
  ])('shows no query on %s, where no host matches, and has no link to Explore', async (url) => {
    const c = controlled([line(1)]);
    const queryLogs = vi.fn(c.source.queryLogs);
    await renderLogs({ ...c.source, queryLogs }, 'local', url);
    expect(screen.getByText(NO_HOST)).toBeInTheDocument();
    expect(screen.queryByText('No line matches these filters')).toBeNull();
    expect(screen.queryByText(/LogQL query:/)).toBeNull();
    expect(document.body).not.toHaveTextContent('host=~');
    expect(status()).not.toHaveTextContent('Following');
    expect(screen.queryByRole('button', { name: /Open in Explore/ })).toBeNull();
    expect(queryLogs).not.toHaveBeenCalled();
  });

  describe('of a group, before the host list has answered', () => {
    it('asks nothing on a site with no label of the group, until the list comes', async () => {
      const c = controlled([line(1)]);
      c.hostList(false);
      const queryLogs = vi.fn(c.source.queryLogs);
      await renderLogs({ ...c.source, queryLogs }, 'local', '/?group=fn_compute');
      expect(screen.getByText('No answer yet from the host list.')).toBeInTheDocument();
      expect(screen.queryByText('No line matches these filters')).toBeNull();
      expect(queryLogs).not.toHaveBeenCalled();
      expect(screen.queryByText(/LogQL query:/)).toBeNull();
      expect(screen.queryByText(NO_HOST)).toBeNull();
      c.hostList(true);
      expect(await screen.findByText(/test line 1/)).toBeInTheDocument();
      expect(screen.queryByText('No answer yet from the host list.')).toBeNull();
      expect(queryLogs).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['no label of the group', null],
      ['a label of the group', 'fn'],
    ])('waits for the hosts of a rack on a site with %s', async (_, group) => {
      const c = controlled([line(1, { host: 'c129' }), line(2, { host: 'c001' })]);
      c.hostList(false);
      const queryLogs = vi.fn(c.source.queryLogs);
      const { logs } = DEFAULT_CONFIG;
      const config = { ...DEFAULT_CONFIG, logs: { ...logs, labels: { ...logs.labels, group } } };
      await renderLogs({ ...c.source, queryLogs }, 'local', '/?rack=r05', undefined, config);
      expect(screen.getByText('No answer yet from the host list.')).toBeInTheDocument();
      expect(screen.queryByText(NO_HOST)).toBeNull();
      expect(queryLogs).not.toHaveBeenCalled();
      // The rack of the address is there to be taken off.
      expect(screen.getByLabelText('Rack')).toHaveValue('r05');
      c.hostList(true);
      expect(await screen.findByText(/test line 1/)).toBeInTheDocument();
      expect(screen.queryByText(/test line 2/)).toBeNull();
    });

    it('does not wait for the list on a site that has the label', async () => {
      const c = controlled();
      c.hostList(false);
      const queryLogs = vi.fn(c.source.queryLogs);
      const { logs } = DEFAULT_CONFIG;
      const config = {
        ...DEFAULT_CONFIG,
        logs: { ...logs, labels: { ...logs.labels, group: 'fn' } },
      };
      const url = '/?group=fn_compute';
      await renderLogs({ ...c.source, queryLogs }, 'local', url, undefined, config);
      expect(queryLogs).toHaveBeenCalledTimes(1);
      expect(screen.getByText('{job="syslog", fn="fn_compute"}')).toBeInTheDocument();
    });
  });

  it('says why a node set does not parse, and shows no line', async () => {
    const { source } = controlled([line(1)]);
    await renderPaused(source);
    fireEvent.change(screen.getByLabelText('Hosts'), { target: { value: 'c[001-' } });
    expect(screen.getByText(/not closed/)).toBeInTheDocument();
    await pass(TYPING_MS);
    expect(screen.getByText('No line matches these filters')).toBeInTheDocument();
  });
});
