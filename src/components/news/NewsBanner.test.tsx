import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFERENCES, type NewsPlace } from '../../app/preferences';
import { usePreferences, PreferencesContext } from '../../app/preferencesContext';
import type { Role } from '../../app/role';
import type { Snapshot } from '../../data/model';
import type { DataSource } from '../../data/source';
import { HOUR, MINUTE, NOW, makeAlert, makeHosts } from '../../pages/operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../../pages/operations/fixtures/source';
import { useOperations } from '../../pages/operations/useOperations';
import {
  AFTER,
  OTHERS,
  down,
  newsOf,
  queryCounter,
  withOldSlurm,
  withReads,
} from './fixtures/news';
import { NewsBanner } from './NewsBanner';
import { NewsCounter } from './NewsCounter';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const onHeight = vi.fn();
/** jsdom lays nothing out: the height of the banner. */
let height = 46;
const isBanner = (el: HTMLElement) => el.getAttribute('aria-label') === 'What is new';
beforeEach(() => {
  height = 46;
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isBanner(this) ? height : 0;
  });
});
afterEach(() => vi.restoreAllMocks());

function Page({ place }: { place: NewsPlace }) {
  const now = useOperations('today', 'cause');
  const preferences = { ...DEFAULT_PREFERENCES, times: 'utc' as const, news: place };
  return (
    <PreferencesContext value={{ ...usePreferences(), preferences }}>
      <main>
        <h1>Cluster overview</h1>
        <NewsCounter now={now} />
        <NewsBanner now={now} onHeight={onHeight} />
      </main>
    </PreferencesContext>
  );
}

function renderBanner(first: Snapshot, place: NewsPlace = 'banner', role: Role = 'operator') {
  const { source, publish } = fakeSource(first);
  const markRead = vi.fn<DataSource['store']['markRead']>(() => Promise.resolve(NOW));
  const store = { ...source.store, markRead };
  render(<Page place={place} />, {
    wrapper: nowWrapper({ ...source, store } as DataSource, role),
  });
  return { publish: (next: Snapshot) => act(() => publish(next)), markRead };
}
const query = () => screen.queryByRole('region', { name: 'What is new' });
const banner = () => screen.getByRole('region', { name: 'What is new' });
const links = () =>
  within(banner())
    .queryAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href')]);
const cross = () => within(banner()).getByRole('button', { name: 'Mark as seen' });

describe('NewsBanner', () => {
  it('names the three newest, and counts the rest with a link each', () => {
    renderBanner(newsOf(7, OTHERS));
    expect(banner()).toHaveTextContent(
      /^New since 10 Dec 17:00 UTC: c001 Alert1, c002 Alert2, c003 Alert3 and 4 more issues; 2 back in production; 3 notes; 1 maintenance started\.Mark as seen$/
    );
    expect(links()).toEqual([
      ['4 more issues', '/operations?since=visit'],
      ['2 back in production', '/operations?since=visit&stage=back'],
      ['3 notes', `/operations?tab=journal&kind=notes&since=${AFTER}`],
      ['1 maintenance started', `/operations?tab=journal&kind=maintenances&since=${AFTER}`],
    ]);
  });

  it.each([
    [1, 'c001 Alert1.'],
    [3, 'c001 Alert1, c002 Alert2, c003 Alert3.'],
    [4, 'c001 Alert1, c002 Alert2, c003 Alert3 and 1 more issue.'],
    [150, 'c001 Alert1, c002 Alert2, c003 Alert3 and 147 more issues.'],
  ])('with %i new issues, reads "%s"', (issues, words) => {
    renderBanner(newsOf(issues));
    expect(banner()).toHaveTextContent(`New since 10 Dec 17:00 UTC: ${words}`);
  });

  it('starts with the counts when no issue is new', () => {
    renderBanner(newsOf(0, OTHERS));
    expect(banner()).toHaveTextContent(
      'UTC: 2 back in production; 3 notes; 1 maintenance started.'
    );
  });

  it('with no visit yet, says so', () => {
    renderBanner(newsOf(1, { me: { user: 'jdoe', lastVisit: null } }));
    expect(banner()).toHaveTextContent('New in the last 24 hours: c001 Alert1.');
  });

  it('counts the nodes of a long set', () => {
    const hosts = ['c001', 'c003', 'c005', 'c007', 'c009', 'c011', 'c013'];
    const alerts = hosts.map((host) =>
      makeAlert({ name: 'NodeHighLoad', host, since: NOW - HOUR })
    );
    renderBanner({ ...newsOf(0), hosts: hosts.flatMap((h) => makeHosts(h)), alerts });
    expect(banner()).toHaveTextContent('UTC: 7 nodes NodeHighLoad.');
    expect(within(banner()).getByTitle('c[001,003,005,007,009,011,013]')).toBeInTheDocument();
  });

  it('gives a viewer the notes with no link', () => {
    renderBanner(newsOf(0, OTHERS), 'banner', 'viewer');
    expect(banner()).toHaveTextContent('3 notes');
    expect(links().map(([text]) => text)).toEqual(['2 back in production']);
  });

  it('shows nothing when nothing is new', () => {
    renderBanner(newsOf(0));
    expect(query()).toBeNull();
  });

  it('closes on its cross, which ends the visit, and comes back with what is new after', async () => {
    const { publish, markRead } = renderBanner(newsOf(2));
    expect(onHeight).toHaveBeenLastCalledWith(46);
    cross().focus();
    await act(async () => void fireEvent.click(cross()));
    expect(markRead).toHaveBeenCalledExactlyOnceWith('jdoe');
    const seen = { me: { user: 'jdoe', lastVisit: NOW } };
    publish(newsOf(2, seen));
    expect(query()).toBeNull();
    expect(onHeight).toHaveBeenLastCalledWith(0);
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    const alerts = [makeAlert({ name: 'NodeDown', host: 'c001', since: NOW + MINUTE })];
    publish(newsOf(1, seen, { alerts, now: NOW + 2 * MINUTE }));
    expect(banner()).toHaveTextContent('New since 09:00 UTC: c001 Node down.');
  });

  it('says its height again when its text takes another line', () => {
    const { publish } = renderBanner(newsOf(1));
    expect(onHeight).toHaveBeenLastCalledWith(46);
    height = 66;
    publish(newsOf(7, OTHERS));
    expect(onHeight).toHaveBeenLastCalledWith(66);
  });

  it('gives the focus to the title when a source is silent once all is seen, and only then', async () => {
    const slurmSummary = { asOf: NOW - HOUR, failure: down() };
    const { publish } = renderBanner(withReads(newsOf(2), { slurmSummary }));
    cross().focus();
    await act(async () => void fireEvent.click(cross()));
    const seen = newsOf(2, { me: { user: 'jdoe', lastVisit: NOW } });
    publish(withReads(seen, { slurmSummary }));
    expect(banner()).toHaveTextContent('What is new is not known');
    const title = screen.getByRole('heading', { level: 1 });
    expect(title).toHaveFocus();
    title.blur();
    publish(seen);
    expect(query()).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it('says that the news is not known, with no cross, and keeps what it can count', () => {
    const { publish } = renderBanner(newsOf(0));
    publish(withOldSlurm(newsOf(0)));
    expect(banner()).toHaveTextContent(
      /^What is new is not known: Slurm has no fresh data since 08:00 UTC\.$/
    );
    expect(within(banner()).queryByRole('button')).toBeNull();
    const since = NOW - 12 * MINUTE;
    const slurmSummary = { asOf: since, failure: down({ since }) };
    publish(withReads(newsOf(0), { slurmSummary }));
    expect(banner()).toHaveTextContent(
      /^What is new is not known: Slurm has not answered for 12 min\.$/
    );
    publish(withReads(newsOf(1), { slurmSummary }));
    expect(banner()).toHaveTextContent('c001 Alert1.');
    expect(cross()).toBeInTheDocument();
  });

  it.each<[NewsPlace, boolean, boolean]>([
    ['counter', true, false],
    ['banner', false, true],
    ['bell', false, false],
  ])('with the choice %s, the page has the counter: %s, the banner: %s', (place, counter, band) => {
    renderBanner(newsOf(2, OTHERS), place);
    expect(queryCounter() !== null).toBe(counter);
    expect(query() !== null).toBe(band);
  });
});
