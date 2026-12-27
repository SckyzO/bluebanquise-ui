import { describe, expect, it } from 'vitest';
import { CAN_ALL, CAN_NOTHING, CAN_STORE } from '../../data/fixtures/can';
import {
  hasBack,
  journalParams,
  nowParams,
  nowStages,
  plannedParams,
  tabOf,
  withTab,
} from './params';

const q = (s: string) => new URLSearchParams(s);

describe('operations params', () => {
  it('the Now tab is the default: an unknown or missing tab opens it', () => {
    expect(tabOf(null)).toBe('now');
    expect(tabOf('nope')).toBe('now');
    expect(tabOf('now')).toBe('now');
    expect(tabOf('journal')).toBe('journal');
    expect(tabOf('planned')).toBe('planned');
  });

  it('withTab keeps the other parameters, and leaves Now out of the URL', () => {
    expect(withTab(q('tab=journal&node=c001&jq=fan'), 'now').toString()).toBe('node=c001&jq=fan');
    expect(withTab(q('stage=taken'), 'journal').toString()).toBe('stage=taken&tab=journal');
  });

  it("withTab closes the plan panel when it leaves Planned, and keeps Planned's week", () => {
    expect(withTab(q('tab=planned&plan=p-3&week=2026-12-14'), 'now').toString()).toBe(
      'week=2026-12-14'
    );
    expect(withTab(q('tab=planned&plan=p-3'), 'journal').toString()).toBe('tab=journal');
    expect(withTab(q('plan=p-3'), 'planned').toString()).toBe('plan=p-3&tab=planned');
  });

  it('withTab drops ?since: the visit on Now, a time on the Journal', () => {
    expect(withTab(q('since=visit&stage=back'), 'journal').toString()).toBe(
      'stage=back&tab=journal'
    );
    expect(
      withTab(q('tab=journal&kind=notes&since=2026-12-15T08:00:00.001Z'), 'now').toString()
    ).toBe('kind=notes');
  });

  it('journalParams reads its parameters', () => {
    expect(
      journalParams(
        q(
          'jq=fan&kind=notes&period=7d&node=c[001-004]&group=rack1&by=jdoe&since=2026-12-15T08:00:00Z'
        )
      )
    ).toEqual({
      text: 'fan',
      chip: 'notes',
      period: '7d',
      node: 'c[001-004]',
      group: 'rack1',
      by: 'jdoe',
      since: Date.UTC(2026, 11, 15, 8),
    });
  });

  it('journalParams falls back to its defaults on ?period=1y, ?kind=foo and ?since=yesterday', () => {
    expect(journalParams(q('period=1y&kind=foo&since=yesterday'))).toEqual({
      text: '',
      chip: null,
      period: '90d',
      node: '',
      group: null,
      by: null,
      since: null,
    });
  });

  it('reads ?since only as an ISO date-time with Z or an offset', () => {
    const since = (v: string) => journalParams(q(`since=${encodeURIComponent(v)}`)).since;
    expect(since('12')).toBeNull();
    expect(since('2026-12-15T10:00')).toBeNull();
    expect(since('2026-12-15')).toBeNull();
    expect(since('2026-12-15T10:00:00Z')).toBe(Date.UTC(2026, 11, 15, 10));
    expect(since('2026-12-15T11:00:00+01:00')).toBe(Date.UTC(2026, 11, 15, 10));
    // A month or an hour out of range reads as no time.
    expect(since('2026-13-15T10:00:00Z')).toBeNull();
    expect(since('2026-12-15T25:00:00Z')).toBeNull();
    // A day past the end of its month reads as no time, not as the next month's first days.
    expect(since('2026-02-30T10:00:00Z')).toBeNull();
    expect(since('2026-04-31T10:00:00Z')).toBeNull();
    expect(since('2025-02-29T10:00:00Z')).toBeNull();
    expect(since('2028-02-29T10:00:00Z')).toBe(Date.UTC(2028, 1, 29, 10));
    // The day is the written one, whatever the offset moves the instant to.
    expect(since('2026-03-01T00:30:00+01:00')).toBe(Date.UTC(2026, 1, 28, 23, 30));
    // An offset with no colon reads as no time.
    expect(since('2026-12-15T11:00:00+0100')).toBeNull();
    // Fractional seconds count.
    expect(since('2026-12-15T10:00:00.5Z')).toBe(Date.UTC(2026, 11, 15, 10, 0, 0, 500));
  });

  it('nowParams reads its parameters', () => {
    expect(nowParams(q('stage=taken&who=mine&groupby=rack&q=c01&since=visit'))).toEqual({
      stage: 'taken',
      who: 'mine',
      groupby: 'rack',
      q: 'c01',
      sinceVisit: true,
      issue: null,
    });
  });

  it('nowParams falls back on ?stage=foo, ?who=bar and ?groupby=baz', () => {
    expect(nowParams(q('stage=foo&who=bar&groupby=baz&since=2026-12-15T08:00:00Z'))).toEqual({
      stage: null,
      who: 'all',
      groupby: 'cause',
      q: '',
      sinceVisit: false,
      issue: null,
    });
    expect(nowParams(q(''))).toEqual({
      stage: null,
      who: 'all',
      groupby: 'cause',
      q: '',
      sinceVisit: false,
      issue: null,
    });
  });

  it('?issue is kept with the other parameters', () => {
    // Whatever it names: the panel says what it finds, "This issue is over" for a node in no item.
    expect(nowParams(q('stage=taken&issue=c330&q=c3'))).toMatchObject({
      stage: 'taken',
      q: 'c3',
      issue: 'c330',
    });
    expect(nowParams(q('issue=nope')).issue).toBe('nope');
    expect(nowParams(q('issue=')).issue).toBeNull();
    // A filter change keeps it: the panel stays open over the table.
    expect(withTab(q('issue=c330&stage=taken'), 'now').toString()).toBe('issue=c330&stage=taken');
  });

  it('withTab closes the issue panel when it leaves Now, as it closes the plan panel', () => {
    expect(withTab(q('issue=c330&stage=taken'), 'journal').toString()).toBe(
      'stage=taken&tab=journal'
    );
    expect(withTab(q('issue=c330'), 'planned').toString()).toBe('tab=planned');
  });

  it('without a store, a link to what needs one opens Now as if it had no parameter', () => {
    const none = CAN_NOTHING;
    for (const tab of ['now', 'journal', 'planned', null]) expect(tabOf(tab, none)).toBe('now');
    const plain = nowParams(q(''), none);
    for (const link of [
      'stage=taken',
      'stage=back',
      'who=mine',
      'who=unclaimed',
      'groupby=person',
      'since=visit',
    ]) {
      expect(nowParams(q(link), none), link).toEqual(plain);
    }
    expect(nowParams(q('stage=maintenance&groupby=rack&q=c01&issue=c017'), none)).toEqual({
      stage: 'maintenance',
      who: 'all',
      groupby: 'rack',
      q: 'c01',
      sinceVisit: false,
      issue: 'c017',
    });
    expect(nowParams(q('stage=detected'), none).stage).toBe('detected');
  });

  it('without plans, a link to Planned opens Now, and the Journal stays', () => {
    expect(tabOf('planned', CAN_STORE)).toBe('now');
    expect(tabOf('journal', CAN_STORE)).toBe('journal');
    expect(tabOf('planned', { ...CAN_STORE, plans: true })).toBe('planned');
  });

  it('Back needs a store and the actions, whose returns it shows', () => {
    expect(hasBack(CAN_ALL)).toBe(true);
    expect(hasBack(CAN_STORE)).toBe(false);
    expect(hasBack({ ...CAN_NOTHING, actions: true })).toBe(false);
    expect(hasBack({ ...CAN_STORE, actions: true })).toBe(true);
  });

  it('the stages are what the source can say, and ?stage picks one of them alone', () => {
    expect(nowStages(CAN_ALL)).toEqual(['detected', 'taken', 'maintenance', 'back']);
    expect(nowStages(CAN_STORE)).toEqual(['detected', 'taken', 'maintenance']);
    expect(nowStages(CAN_NOTHING)).toEqual(['detected', 'maintenance']);
    expect(nowParams(q('stage=back'), CAN_STORE).stage).toBeNull();
    // What the store alone gives stays.
    expect(nowParams(q('stage=taken&who=mine&groupby=person&since=visit'), CAN_STORE)).toEqual({
      stage: 'taken',
      who: 'mine',
      groupby: 'person',
      q: '',
      sinceVisit: true,
      issue: null,
    });
  });

  it("?group= is the Journal's filter and does not set Now's grouping", () => {
    expect(nowParams(q('group=rack')).groupby).toBe('cause');
    expect(nowParams(q('group=person')).groupby).toBe('cause');
  });

  it('plannedParams reads ?week as a date and keeps ?plan', () => {
    expect(plannedParams(q('week=2026-12-16&plan=p-12'))).toEqual({
      week: '2026-12-16',
      plan: 'p-12',
    });
    expect(plannedParams(q(''))).toEqual({ week: null, plan: null });
    expect(plannedParams(q('plan='))).toEqual({ week: null, plan: null });
  });

  it('?week=2026-13-45 is the current week; ?plan=p-999 is kept, and the panel says so', () => {
    expect(plannedParams(q('week=2026-13-45&plan=p-999'))).toEqual({ week: null, plan: 'p-999' });
    // A date has to survive a round trip: 30 February does not.
    const week = (v: string) => plannedParams(q(`week=${encodeURIComponent(v)}`)).week;
    expect(week('2026-02-30')).toBeNull();
    expect(week('2026-12-1')).toBeNull();
    expect(week('2026-12-14T00:00:00Z')).toBeNull();
    expect(week('0026-12-14')).toBeNull();
    expect(week('2028-02-29')).toBe('2028-02-29');
  });
});
