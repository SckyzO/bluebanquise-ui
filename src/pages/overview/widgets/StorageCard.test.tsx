import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigContext, DEFAULT_CONFIG, type StorageExpressions } from '../../../config';
import type { StorageFree, StorageUse } from '../../../data/storage';
import { NOW, makeSnapshot } from '../../operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../../operations/fixtures/source';
import { OverviewChoicesProvider } from '../overviewChoices';
import { StorageCard } from './StorageCard';
import { WidgetLines } from './WidgetLines';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => void vi.useRealTimers());

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MINUTE = 60_000;
type Form = 'bars' | 'curves';

/** A file system at `now`, which fills by `perDay`; its values stop `silentFor` ago. */
function disk(mountpoint: string, now: number, { perDay = 0, silentFor = 0 } = {}) {
  const points = Array.from({ length: 169 }, (_, i) => NOW - (168 - i) * HOUR)
    .filter((t) => t <= NOW - silentFor)
    .map((t) => ({ t, v: now - (perDay * (NOW - t)) / DAY }));
  return { mountpoint, points };
}
const FOUR = [
  disk('/home', 0.62),
  disk('/scratch', 0.91, { perDay: 0.01 }),
  disk('/software', 0.38),
  disk('/archive', 0.84),
];
const FREE = new Map([
  ['/scratch', 378e12],
  ['/home', 182e12],
]);

interface Site {
  form?: Form;
  kpis?: Partial<StorageExpressions>;
  used?: () => Promise<StorageUse>;
  free?: () => Promise<StorageFree>;
}
async function open(
  fileSystems: StorageUse['fileSystems'],
  { form = 'bars', kpis = {}, used, free = () => Promise.resolve(FREE) }: Site = {}
) {
  const { source } = fakeSource(makeSnapshot());
  const queryStorageUsed = vi.fn(used ?? (() => Promise.resolve({ end: NOW, fileSystems })));
  const queryStorageFree = vi.fn(free);
  const overview = {
    ...DEFAULT_CONFIG.overview,
    forms: { ...DEFAULT_CONFIG.overview.forms, storage: form },
  };
  const config = { ...DEFAULT_CONFIG, overview, kpis: { ...DEFAULT_CONFIG.kpis, ...kpis } };
  render(
    <ConfigContext value={{ config, warning: null }}>
      <OverviewChoicesProvider>
        <StorageCard />
      </OverviewChoicesProvider>
    </ConfigContext>,
    { wrapper: nowWrapper({ ...source, queryStorageUsed, queryStorageFree }, 'viewer') }
  );
  await act(() => vi.advanceTimersByTimeAsync(0));
  return { queryStorageUsed, queryStorageFree };
}
const card = () => screen.getByRole('region', { name: 'Storage' });
const rows = () =>
  within(screen.getByRole('list', { name: 'Storage' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent);

describe('the storage as bars', () => {
  it('has the fullest first, what is left, and when it is full', async () => {
    await open(FOUR);
    expect(rows()).toEqual([
      '/scratchfull in about 9 days91 % 378 TB free',
      '/archive84 %',
      '/home62 % 182 TB free',
      '/software38 %',
    ]);
    expect(card()).toHaveTextContent('Space used, the fullest first');
    expect(card()).not.toHaveTextContent(/more|could not/i);
  });

  it('asks again every 5 minutes', async () => {
    const { queryStorageUsed, queryStorageFree } = await open(FOUR);
    await act(() => vi.advanceTimersByTimeAsync(5 * MINUTE - 1));
    expect(queryStorageUsed).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(queryStorageUsed).toHaveBeenCalledTimes(2);
    expect(queryStorageFree).toHaveBeenCalledTimes(2);
  });

  it('keeps its bars without the space left, and says why when it was asked', async () => {
    await open(FOUR, { free: () => Promise.reject(new Error('parse error')) });
    expect(rows()[0]).toBe('/scratchfull in about 9 days91 %');
    expect(card()).toHaveTextContent('Could not read the space left: parse error');
  });

  it('drops the space left once it cannot be read again', async () => {
    const free = vi
      .fn<() => Promise<StorageFree>>()
      .mockResolvedValueOnce(FREE)
      .mockRejectedValue(new Error('Prometheus does not answer.'));
    await open(FOUR, { free });
    expect(card()).toHaveTextContent('378 TB free');
    await act(() => vi.advanceTimersByTimeAsync(5 * MINUTE));
    expect(card()).not.toHaveTextContent('TB free');
    expect(card()).toHaveTextContent('Could not read the space left: Prometheus does not answer.');
  });

  it('says that the space left is of other file systems', async () => {
    await open(FOUR, { free: () => Promise.resolve(new Map([['', 1e12]])) });
    expect(card()).toHaveTextContent('kpis.storageFree has no value for these');
  });

  it('does not ask what a site without the second expression has left', async () => {
    const { queryStorageFree } = await open(FOUR, { kpis: { storageFree: null } });
    expect(queryStorageFree).not.toHaveBeenCalled();
    expect(rows()[0]).toBe('/scratchfull in about 9 days91 %');
    expect(card()).not.toHaveTextContent(/could not/i);
  });

  it('writes a share over 1 as it is, and its bar stops at the end', async () => {
    await open([disk('/quota', 1.04)]);
    expect(rows()).toEqual(['/quotafull104 %']);
    expect(card().querySelector('[style*="width"]')).toHaveStyle({ width: '100%' });
  });
});

it('draws a curve for each, and does not ask the space left', async () => {
  const { queryStorageFree } = await open(FOUR, { form: 'curves' });
  expect(rows().map((row) => /^\/[a-z]+\d+ %/.exec(row!)?.[0])).toEqual([
    '/scratch91 %',
    '/archive84 %',
    '/home62 %',
    '/software38 %',
  ]);
  expect(card()).toHaveTextContent('Space used, the last 7 days');
  expect(
    screen.getByLabelText('/scratch, space used, the last 7 days, in percent')
  ).toBeInTheDocument();
  expect(queryStorageFree).not.toHaveBeenCalled();
});

describe.each<Form>(['bars', 'curves'])('the storage as %s', (form) => {
  it('asks nothing without the first expression, and names it', async () => {
    const { queryStorageUsed, queryStorageFree } = await open(FOUR, {
      form,
      kpis: { storageUsed: null },
    });
    expect(card()).toHaveTextContent('Not configured');
    expect(card()).toHaveTextContent('kpis.storageUsed');
    expect(queryStorageUsed).not.toHaveBeenCalled();
    expect(queryStorageFree).not.toHaveBeenCalled();
  });

  it('has four at most, and says what the others hide', async () => {
    const many = Array.from({ length: 9 }, (_, i) => disk(`/fs${i}`, 0.6 - i / 100));
    await open(many, { form });
    expect(rows()).toHaveLength(4);
    expect(card()).toHaveTextContent('5 more below 60 %');
  });

  it('says that a full one is among the others', async () => {
    await open(
      Array.from({ length: 6 }, (_, i) => disk(`/fs${i}`, 0.95)),
      { form }
    );
    expect(card()).toHaveTextContent('2 more, 2 from 80 %');
  });

  it('says since when one has no value, and not when it would be full', async () => {
    await open([disk('/scratch', 0.91, { perDay: 0.01, silentFor: 3 * HOUR })], { form });
    expect(card()).toHaveTextContent('no value since 06:00 UTC');
    expect(card()).not.toHaveTextContent(/full in|free|could not/i);
  });

  it('says that nothing has answered yet, then why it could not be read', async () => {
    let fail: (e: Error) => void = () => {};
    await open([], { form, used: () => new Promise((_, reject) => (fail = reject)) });
    expect(card()).toHaveTextContent('No data yet');
    await act(async () => fail(new Error('Prometheus does not answer.')));
    expect(card()).toHaveTextContent('Could not read the storage');
    expect(card()).toHaveTextContent('Prometheus does not answer.');
  });

  it('keeps what it had when a refresh fails, and says since when', async () => {
    const used = vi
      .fn<() => Promise<StorageUse>>()
      .mockResolvedValueOnce({ end: NOW, fileSystems: FOUR })
      .mockRejectedValue(new Error('Prometheus does not answer.'));
    await open([], { form, used });
    await act(() => vi.advanceTimersByTimeAsync(5 * MINUTE));
    expect(rows()).toHaveLength(4);
    expect(card()).toHaveTextContent(
      /Could not refresh since 09:00 UTC: Prometheus does not answer\./
    );
  });

  it('says that the expression gives nothing', async () => {
    await open([], { form });
    expect(card()).toHaveTextContent('No file system');
    expect(card()).toHaveTextContent('Prometheus has no value for kpis.storageUsed');
  });

  it('shows nothing of an expression that gives percentages', async () => {
    await open([disk('/scratch', 91), disk('/home', 1.5)], { form });
    expect(card()).toHaveTextContent('Not a share from 0 to 1');
    expect(card()).toHaveTextContent('kpis.storageUsed gives 91 for /scratch.');
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('names one without the label', async () => {
    await open([disk('', 0.5)], { form });
    expect(rows()[0]).toMatch(/^no mountpoint/);
  });
});

it('asks nothing while it is on no line of the page', async () => {
  const { source } = fakeSource(makeSnapshot());
  const queryStorageUsed = vi.fn(() => Promise.resolve({ end: NOW, fileSystems: FOUR }));
  const queryStorageFree = () => Promise.resolve(FREE);
  const wrapper = nowWrapper({ ...source, queryStorageUsed, queryStorageFree }, 'viewer');
  const lines = (on: boolean) => (
    <OverviewChoicesProvider>
      <WidgetLines lines={on ? [['plans'], ['storage']] : [['plans']]} />
    </OverviewChoicesProvider>
  );
  const { rerender } = render(lines(false), { wrapper });
  await act(() => vi.advanceTimersByTimeAsync(10 * MINUTE));
  expect(queryStorageUsed).not.toHaveBeenCalled();
  rerender(lines(true));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(queryStorageUsed).toHaveBeenCalledTimes(1);
});
