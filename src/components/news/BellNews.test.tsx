import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BatchContext, type Batches } from '../actions/useBatches';
import { Notifications } from '../../app/Notifications';
import { DEFAULT_PREFERENCES, type NewsPlace } from '../../app/preferences';
import { PreferencesContext, usePreferences } from '../../app/preferencesContext';
import type { Role } from '../../app/role';
import type { Notification, Snapshot } from '../../data/model';
import type { DataSource } from '../../data/source';
import * as issuesOf from '../../pages/operations/issues';
import { MINUTE, NOW } from '../../pages/operations/fixtures/ops';
import { fakeSource, nowWrapper } from '../../pages/operations/fixtures/source';
import { NowDataProvider, SharedNowProvider, useNowData } from '../../pages/overview/nowData';
import { AFTER, OTHERS, down, newsOf, withReads } from './fixtures/news';

vi.mock('../../pages/operations/issues', { spy: true });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.mocked(issuesOf.itemsOf).mockClear();
});
afterEach(() => vi.useRealTimers());

const alert: Notification = {
  id: 'notification/1',
  ts: NOW,
  kind: 'alert',
  tone: 'err',
  title: 'NodeDown',
  body: 'c001',
  count: 1,
  href: '/alerts?alert=fp1',
  job: null,
  service: null,
};

/** The Shell's batches: none. */
const BATCHES: Batches = {
  start: () => null,
  follow: () => {},
  open: () => () => {},
  stop: () => {},
  resume: () => {},
  get: () => undefined,
  of: () => undefined,
  seen: () => [],
  isOpen: () => false,
  counts: () => false,
};

function Count() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <button onClick={() => setIsOpen(true)}>
      {useNowData().items.length} issues{isOpen && ', open'}
    </button>
  );
}

function Site({ place, overview }: { place: NewsPlace; overview: boolean }) {
  const preferences = { ...DEFAULT_PREFERENCES, times: 'utc' as const, news: place };
  return (
    <PreferencesContext value={{ ...usePreferences(), preferences }}>
      <SharedNowProvider>
        <BatchContext value={BATCHES}>
          <Notifications />
        </BatchContext>
        {overview && (
          <NowDataProvider>
            <Count />
          </NowDataProvider>
        )}
      </SharedNowProvider>
    </PreferencesContext>
  );
}

function renderBell(
  first: Snapshot,
  {
    place = 'bell',
    role = 'operator',
    overview = false,
  }: { place?: NewsPlace; role?: Role; overview?: boolean } = {}
) {
  const { source, publish, watchHosts } = fakeSource(first);
  const markRead = vi.fn<DataSource['store']['markRead']>(() => Promise.resolve(NOW));
  const store = { ...source.store, markRead };
  const site = (at: NewsPlace) => <Site place={at} overview={overview} />;
  const view = render(site(place), {
    wrapper: nowWrapper({ ...source, store } as DataSource, role),
  });
  return {
    publish: (next: Snapshot) => act(() => publish(next)),
    choose: (at: NewsPlace) => view.rerender(site(at)),
    markRead,
    watchHosts,
  };
}
const trigger = () => screen.getByRole('button', { name: /notifications/i });
const panel = () => screen.getByRole('dialog', { name: /notifications/i });
const query = () =>
  screen.queryByRole('region', { name: /^(Since your visit|In the last 24 hours)$/ });
const part = () => screen.getByRole('region', { name: 'Since your visit' });
const links = () =>
  within(part())
    .getAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href')]);

describe('the news in the bell', () => {
  it('adds its counts to the number, which the open panel keeps', () => {
    renderBell(newsOf(7, OTHERS, { notifications: [alert] }));
    expect(trigger()).toHaveTextContent('14');
    fireEvent.click(trigger());
    // The notification is read, the news is not.
    expect(trigger()).toHaveTextContent('13');
  });

  it('has a line for each count, and the three newest issues by name', () => {
    renderBell(newsOf(7, OTHERS));
    fireEvent.click(trigger());
    expect(links()).toEqual([
      ['7 new issues', '/operations?since=visit'],
      ['c001', '/operations?issue=c001'],
      ['c002', '/operations?issue=c002'],
      ['c003', '/operations?issue=c003'],
      ['2 back in production', '/operations?since=visit&stage=back'],
      ['3 notes', `/operations?tab=journal&kind=notes&since=${AFTER}`],
      ['1 maintenance started', `/operations?tab=journal&kind=maintenances&since=${AFTER}`],
    ]);
    const newest = within(part()).getByRole('list', { name: 'The newest' });
    expect(
      within(newest)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    ).toEqual(['c001Alert1', 'c002Alert2', 'c003Alert3']);
    // Above what the bell has of its own.
    const empty = within(panel()).getByText('No notification');
    expect(part().compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('closes the panel when a link of it is followed', () => {
    renderBell(newsOf(1));
    fireEvent.click(trigger());
    fireEvent.click(within(part()).getByRole('link', { name: 'c001' }));
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
  });

  it('gives a viewer the notes with no link', () => {
    renderBell(newsOf(0, OTHERS), { role: 'viewer' });
    fireEvent.click(trigger());
    expect(part()).toHaveTextContent('3 notes');
    expect(links().map(([text]) => text)).toEqual(['2 back in production']);
  });

  it('with no visit yet, has the last 24 hours', () => {
    renderBell(newsOf(1, { me: { user: 'jdoe', lastVisit: null } }));
    fireEvent.click(trigger());
    expect(query()).toHaveAccessibleName('In the last 24 hours');
  });

  it('empties on "Mark as seen", and keeps the focus in the panel', async () => {
    const { publish, markRead } = renderBell(newsOf(2));
    fireEvent.click(trigger());
    const button = within(part()).getByRole('button', { name: 'Mark as seen' });
    button.focus();
    await act(async () => void fireEvent.click(button));
    expect(markRead).toHaveBeenCalledExactlyOnceWith('jdoe');
    publish(newsOf(2, { me: { user: 'jdoe', lastVisit: NOW } }));
    expect(query()).toBeNull();
    expect(trigger()).not.toHaveTextContent(/\d/);
    expect(panel()).toHaveFocus();
  });

  it('keeps the focus in the panel when a source is silent once all is seen', async () => {
    const slurmSummary = { asOf: NOW - MINUTE, failure: down() };
    const { publish } = renderBell(withReads(newsOf(2), { slurmSummary }));
    fireEvent.click(trigger());
    const button = within(part()).getByRole('button', { name: 'Mark as seen' });
    button.focus();
    await act(async () => void fireEvent.click(button));
    const seen = newsOf(2, { me: { user: 'jdoe', lastVisit: NOW } });
    publish(withReads(seen, { slurmSummary }));
    expect(part()).toHaveTextContent('What is new is not known');
    expect(panel()).toHaveFocus();
  });

  it('beats for a notification not read yet, and not for the news', () => {
    renderBell(newsOf(3, {}, { notifications: [alert] }));
    const beats = () => trigger().querySelector('.animate-ping') !== null;
    expect(beats()).toBe(true);
    fireEvent.click(trigger());
    expect(trigger()).toHaveTextContent('3');
    expect(beats()).toBe(false);
    fireEvent.click(trigger());
    expect(beats()).toBe(false);
  });

  it('makes the panel higher only for the news', () => {
    const { publish } = renderBell(newsOf(3));
    fireEvent.click(trigger());
    const isHigher = () => panel().querySelector('[class*="38rem"]') !== null;
    expect(isHigher()).toBe(true);
    publish(newsOf(0));
    expect(isHigher()).toBe(false);
  });

  it('draws nothing anew on the Overview when the choice changes', () => {
    const { choose } = renderBell(newsOf(3), { overview: true });
    fireEvent.click(screen.getByRole('button', { name: '3 issues' }));
    for (const place of ['counter', 'bell'] as const) {
      choose(place);
      expect(screen.getByRole('button', { name: '3 issues, open' })).toBeInTheDocument();
    }
  });

  it('has nothing when nothing is new', () => {
    renderBell(newsOf(0));
    expect(trigger()).not.toHaveTextContent(/\d/);
    fireEvent.click(trigger());
    expect(query()).toBeNull();
  });

  it('says that the news is not known, with no number on the bell', () => {
    const since = NOW - 12 * MINUTE;
    const slurmSummary = { asOf: since, failure: down({ since }) };
    renderBell(withReads(newsOf(0), { slurmSummary }));
    expect(trigger()).not.toHaveTextContent(/\d/);
    fireEvent.click(trigger());
    expect(part()).toHaveTextContent(
      /^Since your visitWhat is new is not known: Slurm has not answered for 12 min\.$/
    );
    expect(within(part()).queryByRole('button')).toBeNull();
  });

  it('reads no host for it, and makes the issues once for the bell and the Overview', () => {
    const { publish, watchHosts } = renderBell(newsOf(3), { overview: true });
    expect(screen.getByText('3 issues')).toBeInTheDocument();
    expect(issuesOf.itemsOf).toHaveBeenCalledTimes(1);
    publish(newsOf(4));
    expect(screen.getByText('4 issues')).toBeInTheDocument();
    expect(issuesOf.itemsOf).toHaveBeenCalledTimes(2);
    expect(watchHosts).not.toHaveBeenCalled();
  });

  it.each<NewsPlace>(['counter', 'banner'])('makes nothing with the choice %s', (place) => {
    const { publish, choose } = renderBell(newsOf(3), { place });
    publish(newsOf(4));
    expect(issuesOf.itemsOf).not.toHaveBeenCalled();
    expect(trigger()).not.toHaveTextContent(/\d/);
    // The bell is the same one after the choice: what was read stays read.
    const before = trigger();
    choose('bell');
    expect(trigger()).toBe(before);
    expect(trigger()).toHaveTextContent('4');
  });
});
