import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, DEFAULT_OPERATIONS } from '../../config';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import { makeReturn } from './fixtures/back';
import {
  HOUR,
  MINUTE,
  NOW,
  makeBoard,
  makeHosts,
  makeItem,
  makeSnapshot,
  seededOps,
} from './fixtures/ops';
import { handoverOf, handoverText, isNewSince, newIssuesOf, type Handover } from './handover';
import { itemsOf } from './issues';

const VISIT = NOW - 16 * HOUR;

describe('handoverOf', () => {
  it('counts the four from a board built by hand', () => {
    const snapshot = makeSnapshot({ hosts: makeHosts('c[001-012]') });
    const items = [
      makeItem({ hosts: ['c010'], start: VISIT + 2 * HOUR }),
      // Started before the visit, or at it: the visit has read it.
      makeItem({ hosts: ['c011'], start: VISIT - HOUR }),
      makeItem({ hosts: ['c012'], start: VISIT }),
      // A maintenance is not an issue.
      makeItem({
        hosts: ['c009'],
        kind: 'maintenance',
        start: VISIT + HOUR,
      }),
    ];
    const board = makeBoard({
      me: { user: 'jdoe', lastVisit: VISIT },
      back: [
        // c010 is in an item: it is not back.
        makeReturn({ id: 'j-9', hosts: ['c010'], at: NOW - 30 * MINUTE }),
        makeReturn({ id: 'j-8', hosts: ['c001', 'c002'], at: NOW - HOUR }),
        // Before the visit: the board holds it, as it is today, but it is not news.
        makeReturn({ id: 'j-7', hosts: ['c003'], at: VISIT - MINUTE }),
      ],
      sinceLastVisit: { notes: 3, maintenances: 1 },
    });
    expect(handoverOf(items, board, snapshot)).toEqual({
      since: VISIT,
      fromVisit: true,
      newIssues: 1,
      returned: 1,
      notes: 3,
      maintenances: 1,
    });
  });

  it('with no record, counts the last 24 hours', () => {
    const snapshot = makeSnapshot({ hosts: makeHosts('c[001-012]') });
    const items = [
      makeItem({ hosts: ['c010'], start: NOW - 23 * HOUR }),
      makeItem({ hosts: ['c011'], start: NOW - 25 * HOUR }),
    ];
    const board = makeBoard({
      me: { user: 'jdoe', lastVisit: null },
      back: [
        // Yesterday, before midnight: in the last 24 hours all the same.
        makeReturn({ id: 'j-8', hosts: ['c001'], at: NOW - 23 * HOUR }),
        makeReturn({ id: 'j-7', hosts: ['c002'], at: NOW - 25 * HOUR }),
      ],
      sinceLastVisit: { notes: 2, maintenances: 0 },
    });
    expect(handoverOf(items, board, snapshot)).toEqual({
      since: NOW - 24 * HOUR,
      fromVisit: false,
      newIssues: 1,
      returned: 1,
      notes: 2,
      maintenances: 0,
    });
  });

  it('an issue with no time of its own yet is not counted new', () => {
    const snapshot = makeSnapshot({ hosts: makeHosts('c[001-002]') });
    // Its start is the snapshot's time, not when it started: a viewer's board keeps no first-seen
    // time, so for a viewer it would be new at every visit.
    const items = [makeItem({ hosts: ['c001'], start: NOW, startIsFallback: true })];
    const board = makeBoard({ me: { user: 'jdoe', lastVisit: VISIT } });
    expect(handoverOf(items, board, snapshot).newIssues).toBe(0);
  });

  it('the seeded world, for jdoe: 7 new issues, 2 returned, 1 note, no maintenance started', () => {
    const { snapshot, board, details } = seededOps();
    const items = itemsOf(
      snapshot,
      board,
      details,
      DEFAULT_OPERATIONS,
      DEFAULT_CONFIG.alerts.hostDown
    );
    // mlefevre's End maintenance on c122 is no maintenance started; jdoe's own note on io11 is not
    // news to jdoe, and mlefevre's on c098 is older than the visit.
    expect(handoverOf(items, board, snapshot)).toEqual({
      since: VISIT,
      fromVisit: true,
      newIssues: 7,
      returned: 2,
      notes: 1,
      maintenances: 0,
    });
  });
});

describe('isNewSince', () => {
  it('an issue is new when it started after the window opens, with a start of its own', () => {
    expect(isNewSince(makeItem({ start: VISIT + MINUTE }), VISIT)).toBe(true);
    // A visit at T has read what started at T.
    expect(isNewSince(makeItem({ start: VISIT }), VISIT)).toBe(false);
    expect(isNewSince(makeItem({ start: VISIT - MINUTE }), VISIT)).toBe(false);
    // A start that is the snapshot's time, for want of one, says nothing of when it started.
    expect(isNewSince(makeItem({ start: NOW, startIsFallback: true }), VISIT)).toBe(false);
    // A node drained long before the visit that goes down after it: old, and news.
    const { signals } = makeItem({ start: VISIT + MINUTE });
    expect(isNewSince(makeItem({ start: VISIT - 20 * HOUR, signals }), VISIT)).toBe(true);
    // A maintenance is planned work, not news.
    expect(isNewSince(makeItem({ kind: 'maintenance', start: VISIT + MINUTE }), VISIT)).toBe(false);
  });
});

describe('newIssuesOf', () => {
  it('has the issues that are counted, the newest first, by when they became news', () => {
    // Out for weeks, down since the visit: the age of what is new.
    const { signals } = makeItem({ hosts: ['c003'], start: VISIT + 3 * HOUR });
    const items = [
      makeItem({ hosts: ['c001'], start: VISIT + MINUTE }),
      makeItem({ hosts: ['c002'], start: VISIT - MINUTE }),
      makeItem({ hosts: ['c003'], start: VISIT - 500 * HOUR, signals }),
      makeItem({ hosts: ['c004'], start: VISIT + HOUR }),
      makeItem({ hosts: ['c005'], start: NOW, startIsFallback: true }),
      makeItem({ hosts: ['c006'], kind: 'maintenance', start: VISIT + HOUR }),
    ];
    expect(newIssuesOf(items, VISIT, true)).toEqual([
      { hosts: ['c003'], title: 'Kernel errors (dmesg)', at: VISIT + 3 * HOUR },
      { hosts: ['c004'], title: 'Kernel errors (dmesg)', at: VISIT + HOUR },
      { hosts: ['c001'], title: 'Kernel errors (dmesg)', at: VISIT + MINUTE },
    ]);
  });

  it('gives a viewer the title with no free text', () => {
    const item = makeItem({ title: 'Slurm: PSU, ask Paul', publicTitle: 'Slurm: drained' });
    const titles = (canRead: boolean) => newIssuesOf([item], VISIT, canRead).map((i) => i.title);
    expect(titles(true)).toEqual(['Slurm: PSU, ask Paul']);
    expect(titles(false)).toEqual(['Slurm: drained']);
  });
});

describe('handoverText', () => {
  const news: Handover = {
    since: VISIT,
    fromVisit: true,
    newIssues: 4,
    returned: 2,
    notes: 3,
    maintenances: 1,
  };
  // The Journal from the visit + 1 ms: since_last_visit counts what comes strictly after it.
  const after = encodeURIComponent(new Date(VISIT + 1).toISOString());

  it('says the window, then each count with its words and its place, in their order', () => {
    expect(handoverText(news, true, NOW, 'UTC', CAN_ALL)).toEqual({
      title: 'New since 10 Dec 17:00 UTC',
      counts: [
        { key: 'issues', count: 4, words: 'new issues', href: '/operations?since=visit' },
        {
          key: 'returned',
          count: 2,
          words: 'back in production',
          href: '/operations?since=visit&stage=back',
        },
        {
          key: 'notes',
          count: 3,
          words: 'notes',
          href: `/operations?tab=journal&kind=notes&since=${after}`,
        },
        {
          key: 'maintenances',
          count: 1,
          words: 'maintenance started',
          href: `/operations?tab=journal&kind=maintenances&since=${after}`,
        },
      ],
    });
  });

  it('words a count of one, and leaves out a count of 0', () => {
    const one = { ...news, newIssues: 1, returned: 0, notes: 1, maintenances: 2 };
    expect(
      handoverText(one, true, NOW, 'UTC', CAN_ALL).counts.map((c) => [c.key, c.count, c.words])
    ).toEqual([
      ['issues', 1, 'new issue'],
      ['notes', 1, 'note'],
      ['maintenances', 2, 'maintenances started'],
    ]);
    const none = { ...news, newIssues: 0, returned: 0, notes: 0, maintenances: 0 };
    expect(handoverText(none, true, NOW, 'UTC', CAN_ALL).counts).toEqual([]);
  });

  it('a viewer gets notes and maintenances with no place: the Journal is locked', () => {
    expect(
      handoverText(news, false, NOW, 'UTC', CAN_ALL).counts.map((c) => [c.key, c.href])
    ).toEqual([
      ['issues', '/operations?since=visit'],
      ['returned', '/operations?since=visit&stage=back'],
      ['notes', null],
      ['maintenances', null],
    ]);
  });

  it('with no visit, names the last 24 hours, and the Journal opens its own period', () => {
    const text = handoverText({ ...news, fromVisit: false }, true, NOW, 'UTC', CAN_ALL);
    expect(text.title).toBe('New in the last 24 hours');
    expect(text.counts.map((c) => c.href)).toEqual([
      '/operations?since=visit',
      '/operations?since=visit&stage=back',
      '/operations?tab=journal&kind=notes&period=24h',
      '/operations?tab=journal&kind=maintenances&period=24h',
    ]);
  });

  it('without the actions, says neither the returns nor the maintenances', () => {
    expect(
      handoverText(news, true, NOW, 'UTC', CAN_NOTHING).counts.map((c) => [c.key, c.count])
    ).toEqual([
      ['issues', 4],
      ['notes', 3],
    ]);
  });
});
