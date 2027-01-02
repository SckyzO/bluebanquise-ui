import { toast } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ActionJob,
  JournalEntry,
  JournalPage,
  Notification,
  ServiceNews,
} from '../data/model';
import { expand, fold } from '../data/nodeset';
import { DataSourceProvider, type Can, type DataSource } from '../data/source';
import { jobOf } from '../components/actions/fixtures/dialog';
import { BatchContext, type Batches } from '../components/actions/useBatches';
import { createSimulatorSource } from '../sim';
import { toastsOf } from '../test-toast';
import { DirectorProvider } from './directorContext';
import { Notifications } from './Notifications';
import { DEFAULT_PREFERENCES } from './preferences';
import { DEFAULT_APPEARANCE } from './appearance';
import { PreferencesContext } from './preferencesContext';
import { RoleContext, roleValue, type Role } from './role';
import { CAN_ALL, CAN_NOTHING } from '../data/fixtures/can';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(() => 'the toast'),
    warning: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

const note = (n: number, tone: Notification['tone'] = 'err'): Notification => ({
  id: `notification/${n}`,
  ts: Date.UTC(2026, 11, 11, 9, 0, n),
  kind: 'alert',
  tone,
  title: `NodeDown ${n}`,
  body: `body ${n}`,
  count: 1,
  href: `/alerts?alert=fp${n}`,
  job: null,
  service: null,
});

/** The line of Prometheus, or of the services given, as the feed makes it. */
const serviceNote = (n: number, over: Partial<ServiceNews> = {}, title?: string): Notification => {
  const service: ServiceNews = { ids: ['prometheus'], state: 'silent', ...over };
  const isBack = service.state === 'back';
  return {
    ...note(n, isBack ? 'ok' : 'err'),
    kind: 'service',
    title: title ?? `Prometheus ${isBack ? 'answers again' : 'does not answer'}`,
    body: isBack ? 'After 12 minutes without an answer.' : 'No charts.',
    count: 0,
    href: '/',
    service,
  };
};

const Where = () => {
  const { pathname, search } = useLocation();
  return <output aria-label="location">{pathname + search}</output>;
};
const where = () => screen.getByLabelText('location').textContent;

/** The button of the newest toast, which sonner calls with the event of the click. */
const button = (show: unknown) => {
  const { duration, action } = vi.mocked(show as typeof toast.error).mock.lastCall![1] as {
    duration: number;
    action: { label: string; onClick: (event: { currentTarget: HTMLElement }) => void };
  };
  const currentTarget = document.createElement('button');
  return {
    duration,
    action: { label: action.label, onClick: () => action.onClick({ currentTarget }) },
  };
};

// The simulator's snapshot, with the notifications of the test, which it can add to.
function bell(
  initial: Notification[],
  role: Role = 'operator',
  times: 'local' | 'utc' = 'local',
  can: Can = CAN_ALL,
  /** The packs whose jobs never came. */
  silent: ('operationJobs' | 'slurmJobs')[] = [],
  /** The jobs of a power change whose batches are not all sent. */
  counted: string[] = [],
  /** The jobs of the action whose result is open. */
  opened: string[] = [],
  /** What the journal answers, in place of the simulator's. */
  entries?: JournalEntry[]
) {
  const base = createSimulatorSource();
  const listeners = new Set<() => void>();
  const first = base.getSnapshot();
  const reads = { ...first.reads };
  for (const read of silent) reads[read] = { asOf: null, failure: null };
  let snapshot = { ...first, reads, notifications: initial };
  const source: DataSource = {
    ...base,
    can,
    ...(entries && {
      queryJournal: () => Promise.resolve({ entries, total: entries.length } as JournalPage),
    }),
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const ui = (as: Role) => (
    <DataSourceProvider source={source}>
      <PreferencesContext
        value={{
          preferences: { ...DEFAULT_PREFERENCES, times },
          setPreference: () => {},
          appearance: DEFAULT_APPEARANCE,
          setAppearance: () => {},
        }}
      >
        <RoleContext value={roleValue({ user: 'jdoe', role: as }, can, () => {})}>
          <MemoryRouter initialEntries={['/hosts']}>
            <BatchContext value={batches(counted, opened)}>
              <Notifications />
            </BatchContext>
            <Where />
          </MemoryRouter>
        </RoleContext>
      </PreferencesContext>
    </DataSourceProvider>
  );
  const view = render(ui(role));
  return {
    unmount: view.unmount,
    become: (as: Role) => view.rerender(ui(as)),
    /** The jobs that the packs list now. */
    list: (actions: ActionJob[]) =>
      act(() => {
        snapshot = { ...snapshot, actions };
        listeners.forEach((l) => l());
      }),
    push: (n: Notification) =>
      act(() => {
        snapshot = { ...snapshot, notifications: [n, ...snapshot.notifications] };
        listeners.forEach((l) => l());
      }),
  };
}

/** The Shell's batches: none is sent but the jobs a test names, which the toast that stays counts. */
const batches = (counted: string[] = [], opened: string[] = []): Batches => ({
  start: () => null,
  follow: () => {},
  open: () => () => {},
  stop: () => {},
  resume: () => {},
  get: () => undefined,
  of: () => undefined,
  seen: () => [],
  isOpen: (job) => opened.includes(job),
  counts: (job) => counted.includes(job),
});

const trigger = () => screen.getByRole('button', { name: /notifications/i });

describe('the notifications bell', () => {
  it('counts the notifications nobody read, and reads them when the panel opens', () => {
    bell([note(2), note(1)]);
    expect(trigger()).toHaveTextContent('2');
    fireEvent.click(trigger());
    expect(screen.getByText('NodeDown 2')).toBeInTheDocument();
    expect(screen.getByText('NodeDown 1')).toBeInTheDocument();
    expect(trigger()).not.toHaveTextContent('2');
  });

  it('the bell writes "09:00:07 UTC" in UTC and "09:00:07" in Local', () => {
    // The runner's own zone is UTC: move the browser's zone so that local and UTC differ.
    vi.stubEnv('TZ', 'Asia/Tokyo');
    const first = bell([note(7)], 'operator', 'utc');
    fireEvent.click(trigger());
    expect(screen.getByText('09:00:07 UTC')).toBeInTheDocument();
    first.unmount();
    bell([note(7)], 'operator', 'local');
    fireEvent.click(trigger());
    expect(screen.queryByText(/UTC/)).not.toBeInTheDocument();
    expect(screen.getByText(/^\d\d:00:07$/)).toBeInTheDocument();
  });

  it('tells an operator what is not an alert too, on a source with no action', () => {
    bell([{ ...note(1), kind: 'job', title: 'Drain c001' }], 'operator', 'local', CAN_NOTHING);
    fireEvent.click(trigger());
    expect(screen.getByText('Drain c001')).toBeInTheDocument();
  });

  it('counts again what arrives after the panel was read, and toasts it once', () => {
    const { push } = bell([note(1)]);
    expect(toast.error).not.toHaveBeenCalled();
    fireEvent.click(trigger());
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    push(note(2, 'warn'));
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toastsOf(toast.warning)).toEqual([['NodeDown 2', 'body 2']]);
    expect(trigger()).toHaveTextContent('1');
    push(note(3, 'ok'));
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it.each<Role>(['operator', 'viewer'])(
    'opens the alert from the toast as from the bell, for a %s',
    (role) => {
      const { push } = bell([note(1)], role);
      push(note(2));
      const { action, duration } = button(toast.error);
      expect(action.label).toBe('See alert');
      // Long enough to reach a button, and longer than Cosmos' 4 s.
      expect(duration).toBe(10_000);
      act(() => action.onClick());
      expect(where()).toBe('/alerts?alert=fp2');
      fireEvent.click(trigger());
      fireEvent.click(screen.getByRole('button', { name: /NodeDown 1/ }));
      expect(where()).toBe('/alerts?alert=fp1');
    }
  );

  it('says that the button opens several alerts', () => {
    const { push } = bell([]);
    push({ ...note(2), count: 32, href: '/alerts?q=NodeDown' });
    const { action } = button(toast.error);
    expect(action.label).toBe('See alerts');
    act(() => action.onClick());
    expect(where()).toBe('/alerts?q=NodeDown');
  });

  it('leaves the focus on the heading when the list was the page already', () => {
    const heading = document.body.appendChild(document.createElement('h1'));
    const { push } = bell([]);
    push({ ...note(2), count: 32, href: '/alerts?q=NodeDown' });
    act(() => button(toast.error).action.onClick());
    expect(heading).toHaveFocus();
    heading.remove();
  });

  it('keeps the alerts and drops the job results for a viewer, in the bell and in the toasts', () => {
    const job: Notification = {
      ...note(2, 'ok'),
      kind: 'job',
      title: 'Operation: power off done',
    };
    const { push } = bell([note(1)], 'viewer');
    push(job);
    push(note(3, 'warn'));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(trigger()).toHaveTextContent('2');
    fireEvent.click(trigger());
    expect(screen.getByText('NodeDown 1')).toBeInTheDocument();
    expect(screen.queryByText('Operation: power off done')).toBeNull();
  });

  it.each<Role>(['operator', 'viewer'])(
    'says that BBUI itself does not answer, with nothing to open, for a %s',
    (role) => {
      const { push } = bell([note(1)], role);
      const nothing = { kind: 'bbui' as const, count: 0, href: null };
      const title = 'BBUI does not answer';
      push({ ...note(2), ...nothing, title, body: 'The page shows what it read before.' });
      push({
        ...note(3, 'ok'),
        ...nothing,
        title: 'BBUI answers again',
        body: 'After 5 minutes without an answer.',
      });
      expect(toastsOf(toast.error)).toEqual([[title, 'The page shows what it read before.']]);
      expect(toastsOf(toast.success)).toEqual([
        ['BBUI answers again', 'After 5 minutes without an answer.'],
      ]);
      for (const show of [toast.error, toast.success]) {
        expect(vi.mocked(show).mock.lastCall![1]).toMatchObject({
          duration: 10_000,
          action: undefined,
        });
      }
      fireEvent.click(trigger());
      expect(screen.getByText('BBUI answers again')).toBeInTheDocument();
      expect(screen.getByText(title)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /BBUI/ })).toBeNull();
      expect(screen.getByRole('button', { name: /NodeDown 1/ })).toBeInTheDocument();
    }
  );

  describe('a service that stops answering', () => {
    it.each<Role>(['operator', 'viewer'])(
      'has a line and a toast, whose button opens the Overview, for a %s',
      (role) => {
        const { push } = bell([note(1)], role);
        fireEvent.click(trigger());
        fireEvent.click(screen.getByRole('button', { name: /NodeDown 1/ }));
        expect(where()).toBe('/alerts?alert=fp1');
        push(serviceNote(2));
        expect(toastsOf(toast.error)).toEqual([['Prometheus does not answer', 'No charts.']]);
        const { action, duration } = button(toast.error);
        expect(action.label).toBe('See services');
        expect(duration).toBe(10_000);
        act(() => action.onClick());
        expect(where()).toBe('/');
        push(serviceNote(3, { state: 'back' }));
        expect(toastsOf(toast.success)).toEqual([
          ['Prometheus answers again', 'After 12 minutes without an answer.'],
        ]);
        expect(button(toast.success).action.label).toBe('See services');
        fireEvent.click(trigger());
        // What a screen reader hears of a line, which a phone cuts on the screen alone.
        for (const name of [
          /Prometheus does not answer.*No charts\./,
          /Prometheus answers again.*After 12 minutes without an answer\./,
        ]) {
          expect(screen.getByRole('button', { name })).toBeInTheDocument();
        }
      }
    );

    it('leaves the focus on the heading when the Overview was the page already', () => {
      const heading = document.body.appendChild(document.createElement('h1'));
      const { push } = bell([]);
      push(serviceNote(1));
      act(() => button(toast.error).action.onClick());
      expect(heading).toHaveFocus();
      heading.remove();
    });

    it('is not told to a viewer when it is Loki, nor named with the others', () => {
      const { push } = bell([], 'viewer');
      push(serviceNote(1, { ids: ['loki'] }, 'Loki does not answer'));
      expect(toast.error).not.toHaveBeenCalled();
      expect(trigger()).not.toHaveTextContent(/\d/);
      push(serviceNote(2, { ids: ['prometheus', 'loki'] }, 'Prometheus and Loki do not answer'));
      expect(toastsOf(toast.error)).toEqual([
        [
          'Prometheus does not answer',
          'No charts, no CPU and GPU numbers, and no new alert can fire.',
        ],
      ]);
      expect(trigger()).toHaveTextContent('1');
    });
  });

  describe('a role that changes', () => {
    const ended = (n: number): Notification => ({
      ...note(n, 'ok'),
      kind: 'job',
      title: `Operation: Power off ${n} done`,
      href: null,
    });

    it('does not say a finished job again to an operator who was a viewer meanwhile', () => {
      const { push, become } = bell([]);
      push(ended(1));
      expect(toast.success).toHaveBeenCalledTimes(1);
      become('viewer');
      become('operator');
      expect(toast.success).toHaveBeenCalledTimes(1);
    });

    it('says the job that ended under the viewer once, when the operator is back', () => {
      const { push, become } = bell([]);
      become('viewer');
      push(ended(1));
      expect(toast.success).not.toHaveBeenCalled();
      become('operator');
      expect(toastsOf(toast.success)).toEqual([['Operation: Power off 1 done', 'body 1']]);
      become('viewer');
      become('operator');
      expect(toast.success).toHaveBeenCalledTimes(1);
    });

    it('says nothing of the jobs that were there at the start, for a viewer too', () => {
      const { become } = bell([ended(1)], 'viewer');
      become('operator');
      expect(toast.success).not.toHaveBeenCalled();
    });
  });

  it('the toast of a finished job writes its id in mono, after the node set', () => {
    const { push } = bell([note(1)]);
    push({
      ...note(2, 'ok'),
      kind: 'job',
      title: 'Operation: Power off done',
      body: 'c[001-004]',
      href: null,
      job: jobOf('4f2a1c', expand('c[001-004]')),
    });
    const { description } = vi.mocked(toast.success).mock.calls[0]![1] as {
      description: ReactNode;
    };
    const { container } = render(<>{description}</>);
    expect(container).toHaveTextContent('c[001-004], job 4f2a1c');
    expect(container.querySelector('.font-mono')).toHaveTextContent('4f2a1c');
  });

  it('a long set is cut in the toast, and whole in the bell', () => {
    const set = fold(Array.from({ length: 147 }, (_, i) => `c${2 * i + 101}`));
    const { push } = bell([]);
    push({ ...note(1), kind: 'job', title: 'Slurm: Drain failed', body: `failed on ${set}` });
    push({ ...note(2), body: `Grouped by Alertmanager: ${set}` });
    expect(toastsOf(toast.error)).toEqual([
      ['Slurm: Drain failed', 'failed on c[101,103,105] and 144 more'],
      ['NodeDown 2', 'Grouped by Alertmanager: c[101,103,105] and 144 more'],
    ]);
    fireEvent.click(trigger());
    expect(screen.getByText(`failed on ${set}`)).toBeInTheDocument();
  });

  it('the bell writes "Job 4f2a1c" as the row\'s caption', () => {
    bell([
      {
        ...note(1, 'ok'),
        kind: 'job',
        title: 'Operation: Power off done',
        body: 'c[001-004]',
        href: null,
        job: jobOf('4f2a1c', expand('c[001-004]')),
      },
    ]);
    fireEvent.click(trigger());
    expect(screen.getByText('c[001-004]')).toBeInTheDocument();
    expect(screen.getByText('Job 4f2a1c')).toBeInTheDocument();
  });

  describe('a finished job', () => {
    const hosts = Array.from({ length: 147 }, (_, i) => `c${2 * i + 101}`);
    const failed = hosts.slice(0, 44);
    const result = (h: string) => ({ ok: !failed.includes(h), detail: 'refused' });
    const ended: Notification = {
      ...note(1),
      kind: 'job',
      title: 'Slurm: Resume failed',
      body: '44 of 147 nodes failed',
      count: 0,
      href: null,
      job: jobOf('4f2a1c', hosts, Object.fromEntries(hosts.map((h) => [h, result(h)])), {
        action: 'resume',
      }),
    };
    const result147 = () => screen.queryByRole('dialog', { name: 'Resume: 44 of 147 failed' });
    const openResult = () => {
      fireEvent.click(trigger());
      fireEvent.click(screen.getByRole('button', { name: /Slurm: Resume failed/ }));
    };

    it('opens its result, with every node that failed, and gives the focus back to the bell', async () => {
      bell([ended]);
      openResult();
      expect(screen.queryByText('Notifications')).toBeNull();
      const nodes = within(result147()!).getAllByRole('link');
      expect(nodes.map((a) => a.textContent)).toEqual(failed);
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      await waitFor(() => expect(result147()).toBeNull());
      expect(trigger()).toHaveFocus();
    });

    it('opens its result from the toast too', () => {
      const { push } = bell([]);
      push(ended);
      const { action } = button(toast.error);
      expect(action.label).toBe('See result');
      // What had the focus gets it back, a window under this one for example, and not the bell.
      const before = document.body.appendChild(document.createElement('button'));
      before.focus();
      act(() => action.onClick());
      expect(result147()).toBeInTheDocument();
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.queryByText(failed[0]!)).toBeNull();
      expect(before).toHaveFocus();
      before.remove();
    });

    it('starts the result of another action afresh, over the one that is open', () => {
      const { push } = bell([ended]);
      openResult();
      fireEvent.click(screen.getByRole('button', { name: /^Show the/ }));
      push({ ...ended, id: 'notification/9', job: { ...ended.job!, id: 'another-job' } });
      act(() => button(toast.error).action.onClick());
      expect(screen.getByRole('button', { name: /^Show the/ })).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
    });

    it('closes its result for a reader who becomes a viewer, and keeps it closed', () => {
      const { become } = bell([ended]);
      openResult();
      expect(result147()).toBeInTheDocument();
      become('viewer');
      expect(screen.queryByText(failed[0]!)).toBeNull();
      become('operator');
      expect(screen.queryByText(failed[0]!)).toBeNull();
    });
  });

  it.each(['ok', 'err'] as const)(
    'a job whose result is open has no toast (%s), and the bell still lists it',
    (tone) => {
      const { push } = bell([], 'operator', 'local', CAN_ALL, [], [], ['shown']);
      const ended = (n: number, id: string): Notification => ({
        ...note(n, tone),
        kind: 'job',
        title: `Drain ${id}`,
        job: jobOf(id, expand('c[001-004]')),
        count: 0,
        href: null,
      });
      push(ended(1, 'shown'));
      expect(toast.success).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
      // Another action keeps its own.
      push(ended(2, 'other'));
      expect(tone === 'ok' ? toast.success : toast.error).toHaveBeenCalledExactlyOnceWith(
        'Drain other',
        expect.anything()
      );
      fireEvent.click(trigger());
      expect(screen.getByText('Drain shown')).toBeInTheDocument();
    }
  );

  it('a job the toast of its power change counts has no toast when it ends well, and keeps one when it fails', () => {
    const { push } = bell([], 'operator', 'local', CAN_ALL, [], ['batch-1', 'batch-2']);
    const ended = (n: number, id: string, tone: 'ok' | 'err'): Notification => ({
      ...note(n, tone),
      kind: 'job',
      title: `Power reset ${id}`,
      job: jobOf(id, expand('c[001-050]')),
      count: 0,
      href: null,
    });
    push(ended(1, 'batch-1', 'ok'));
    expect(toast.success).not.toHaveBeenCalled();
    push(ended(2, 'batch-2', 'err'));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Power reset batch-2', expect.anything());
    push(ended(3, 'another', 'ok'));
    expect(toast.success).toHaveBeenCalledExactlyOnceWith('Power reset another', expect.anything());
    // The bell has the three.
    fireEvent.click(trigger());
    for (const id of ['batch-1', 'batch-2', 'another']) {
      expect(screen.getByText(`Power reset ${id}`)).toBeInTheDocument();
    }
  });

  it('the notifications a step back of the Director replays are listed, read and not toasted again', () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 11, 9, 0, 0));
    const source = createSimulatorSource();
    const { director } = source;
    render(
      <DataSourceProvider source={source}>
        <DirectorProvider director={director}>
          <RoleContext value={roleValue({ user: 'jdoe', role: 'operator' }, CAN_ALL, () => {})}>
            <MemoryRouter>
              <BatchContext value={batches()}>
                <Notifications />
              </BatchContext>
            </MemoryRouter>
          </RoleContext>
        </DirectorProvider>
      </DataSourceProvider>
    );
    const wait = (seconds: number) => act(() => vi.advanceTimersByTime(seconds * 1000));
    act(() => director.select('gpu'));
    for (let i = 0; i < 4; i++) {
      act(() => director.next());
      wait(20);
    }
    expect(toast.error).toHaveBeenCalled();
    const title = 'GPUXidError firing';
    expect(source.getSnapshot().notifications.map((n) => n.title)).toContain(title);
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.warning).mockClear();
    vi.mocked(toast.dismiss).mockClear();
    act(() => director.previous());
    expect(toast.dismiss).toHaveBeenCalledWith('the toast');
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    expect(trigger()).not.toHaveTextContent(/\d/);
    expect(source.getSnapshot().notifications.map((n) => n.title)).toContain(title);
    // What happens next is news again: the probe of step 4 fails.
    act(() => director.next());
    wait(20);
    expect(trigger()).toHaveTextContent(/\d/);
  });

  it('says an empty panel is empty', () => {
    bell([]);
    fireEvent.click(trigger());
    expect(screen.getByText('No notification')).toBeInTheDocument();
    expect(
      screen.getByText('Alerts, finished jobs and services that stop answering show up here.')
    ).toBeInTheDocument();
  });

  it('promises no job to a viewer, whose packs have given theirs all the same', () => {
    bell([], 'viewer');
    fireEvent.click(trigger());
    expect(
      screen.getByText('Alerts and services that stop answering show up here.')
    ).toBeInTheDocument();
  });

  it('promises the jobs as soon as one pack has given its own', () => {
    const one = bell([], 'operator', 'local', CAN_ALL, ['operationJobs']);
    fireEvent.click(trigger());
    expect(
      screen.getByText('Alerts, finished jobs and services that stop answering show up here.')
    ).toBeInTheDocument();
    one.unmount();
    bell([], 'operator', 'local', CAN_ALL, ['operationJobs', 'slurmJobs']);
    fireEvent.click(trigger());
    expect(
      screen.getByText('Alerts and services that stop answering show up here.')
    ).toBeInTheDocument();
  });

  describe('the actions that run', () => {
    const NOW = createSimulatorSource().getSnapshot().now;
    const resume = (over: Partial<ActionJob> = {}): ActionJob => ({
      ...jobOf('r1', expand('c[041-064]')),
      ...{ pack: 'slurm', action: 'resume', by: 'mlefevre', reason: 'pump swap done' },
      ...{ state: 'running', started: NOW - 4_000, ended: null, results: {}, done: 0 },
      ...over,
    });
    const line = () => screen.queryByRole('button', { name: /Slurm: Resume/ });

    it('are listed first, with who and on what, and count for nothing', () => {
      const { list } = bell([note(1)]);
      fireEvent.click(trigger());
      fireEvent.click(trigger());
      expect(trigger()).not.toHaveAccessibleDescription();
      list([resume()]);
      expect(trigger()).toHaveAccessibleDescription('1 action running');
      expect(trigger()).toHaveAccessibleName(/^Notifications$/);
      expect(toast.success).not.toHaveBeenCalled();
      fireEvent.click(trigger());
      expect(line()).toHaveTextContent('by mlefevre · 24 nodes: c[041-064]');
      expect(line()).toHaveTextContent('RUNNING');
      const rows = within(screen.getByRole('dialog')).getAllByRole('button');
      expect(rows.indexOf(line()!)).toBeLessThan(
        rows.findIndex((row) => row.textContent?.includes(note(1).title))
      );
    });

    it('are not for a viewer', () => {
      const { list } = bell([], 'viewer');
      list([resume()]);
      expect(trigger()).not.toHaveAccessibleDescription();
      fireEvent.click(trigger());
      expect(line()).toBeNull();
    });

    it('the batches of one send share a line, whose window grows with them until the last', async () => {
      const all = expand('c[041-048]');
      const batch = (n: number, over: Partial<ActionJob> = {}): ActionJob => {
        const hosts = all.slice(2 * n - 2, 2 * n);
        return resume({
          ...{ id: `b-${n}`, pack: 'operation', action: 'power reset', hosts, reason: '' },
          started: NOW - 40_000 + n * 10_000,
          ...over,
        });
      };
      const done = (n: number) =>
        batch(n, {
          ...{ state: 'success', ended: NOW - 35_000 + n * 10_000, done: 2 },
          results: Object.fromEntries(batch(n).hosts.map((h) => [h, { ok: true, detail: '' }])),
        });
      const entry = {
        ...{ id: 'e1', kind: 'action', hosts: all, action: 'Power reset', text: 'new BIOS' },
        ...{ removed: null, part: null, serial: null, ticket: null, batches: 4 },
        ...{ by: 'mlefevre', at: NOW - 30_000 },
      };
      const { list } = bell([], 'operator', 'local', CAN_ALL, [], [], [], [entry]);
      list([batch(1)]);
      fireEvent.click(trigger());
      const reset = await screen.findByRole('button', { name: /2 nodes sent so far/ });
      fireEvent.click(reset);
      const dialog = screen.getByRole('dialog', { name: /^Power reset: / });
      expect(dialog).toHaveAccessibleName('Power reset: running, 2 nodes sent so far');
      list([batch(2), done(1)]);
      expect(dialog).toHaveAccessibleName('Power reset: running, 4 nodes sent so far');
      expect(dialog).toHaveTextContent('mlefevre sends it in batches.');
      expect(dialog).toHaveTextContent('Reason given: "new BIOS"');
      expect(within(dialog).queryByRole('button', { name: 'Stop the rest' })).toBeNull();
      list([done(4), done(3), done(2), done(1)]);
      expect(dialog).toHaveAccessibleName('Power reset: 8 of 8 done');
    });

    it('open their window, which becomes the result, with no toast and nothing to stop', () => {
      const { list } = bell([], 'operator');
      list([resume()]);
      fireEvent.click(trigger());
      fireEvent.click(line()!);
      const dialog = screen.getByRole('dialog', { name: 'Resume: running on 24 nodes' });
      expect(dialog).toHaveAccessibleDescription(/^Slurm · asked by mlefevre · /);
      expect(dialog).toHaveTextContent('Reason given: "pump swap done"');
      expect(within(dialog).queryByRole('button', { name: 'Stop the rest' })).toBeNull();

      const hosts = expand('c[041-064]');
      const results = Object.fromEntries(hosts.map((h) => [h, { ok: true, detail: '' }]));
      list([resume({ state: 'success', ended: NOW, results, done: 24 })]);
      expect(dialog).toHaveAccessibleName('Resume: 24 of 24 done');
      expect(line()).toBeNull();
    });
  });
});
