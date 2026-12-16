import { describe, expect, it } from 'vitest';
import { expand } from '../../data/nodeset';
import { HOUR, MINUTE, NOW, makeBoard, makeItem } from './fixtures/ops';
import { makeBack, makeClaim, makeRow, stagesInput } from './fixtures/stages';
import { byDefaultOrder, filterRows, splitRows, whoCounts } from './rows';
import { stagesOf, type Row } from './stages';

const keys = (rows: readonly Row[]) => rows.map((r) => r.key);
const ALL = { who: 'all', stage: null, q: '' } as const;

describe('order', () => {
  it('orders by stage, then rank, then the oldest', () => {
    const row = (key: string, stage: Row['stage'], rank: number, at: number) =>
      makeRow({ key, stage, item: makeItem({ hosts: [key], rank, start: at }), hosts: [key], at });
    const rows = [
      makeRow({ key: 'back', stage: 'back', item: null, back: makeBack(), hosts: ['c088'] }),
      row('maint', 'maintenance', 4, NOW - 5 * HOUR),
      row('taken-warning', 'taken', 2, NOW - 3 * HOUR),
      row('detected-info-old', 'detected', 3, NOW - 9 * HOUR),
      row('taken-error', 'taken', 1, NOW - MINUTE),
      row('detected-critical-new', 'detected', 0, NOW - MINUTE),
      row('detected-critical-old', 'detected', 0, NOW - HOUR),
    ];
    expect(keys([...rows].sort(byDefaultOrder))).toEqual([
      'detected-critical-old',
      'detected-critical-new',
      'detected-info-old',
      'taken-error',
      'taken-warning',
      'maint',
      'back',
    ]);
  });
});

/** Detected, two Taken (mine, alice's), two maintenances (nobody's, mine) and a return of mine. */
function mixed(): Row[] {
  const maintenance = (host: string) =>
    makeItem({
      hosts: [host],
      cause: `maint:mlefevre:${host}`,
      kind: 'maintenance',
      maintenance: { by: 'mlefevre', reason: 'DIMM B2 swap', since: NOW - HOUR },
    });
  return stagesOf(
    stagesInput({
      items: [
        makeItem({ hosts: ['c001'] }),
        makeItem({ hosts: ['c002'], cause: 'check:ssh' }),
        makeItem({ hosts: ['c003'], cause: 'check:drift' }),
        maintenance('c004'),
        maintenance('c005'),
      ],
      board: makeBoard({
        claims: [
          makeClaim('c-1', ['c002'], 'jdoe'),
          makeClaim('c-2', ['c003'], 'alice'),
          makeClaim('c-3', ['c005'], 'jdoe'),
        ],
      }),
      back: [makeBack({ hosts: ['c088'], by: 'jdoe' })],
    })
  ).rows;
}

describe('filters', () => {
  it('Mine and Unclaimed, Back today aside', () => {
    const rows = mixed();
    const hostsOf = (f: Parameters<typeof filterRows>[1]) =>
      filterRows(rows, f, true).map((r) => r.hosts[0]);
    expect(hostsOf({ ...ALL, who: 'mine' })).toEqual(['c002', 'c005']);
    expect(hostsOf({ ...ALL, who: 'unclaimed' })).toEqual(['c001', 'c004']);
    expect(hostsOf(ALL)).toEqual(['c001', 'c002', 'c003', 'c004', 'c005', 'c088']);
    expect(hostsOf({ ...ALL, stage: 'maintenance' })).toEqual(['c004', 'c005']);
    expect(hostsOf({ ...ALL, who: 'mine', stage: 'maintenance' })).toEqual(['c005']);
    expect(whoCounts(rows)).toEqual({ all: 6, mine: 2, unclaimed: 2 });
  });

  it('the search matches c140 inside c[129-160], a title, a name', () => {
    const rows = stagesOf(
      stagesInput({
        items: [
          makeItem({
            hosts: expand('c[129-160]'),
            cause: 'alert:NodeDown',
            title: 'Rack r05 is down',
          }),
          makeItem({ hosts: ['c001'], cause: 'check:dmesg', title: 'Kernel errors (dmesg)' }),
          makeItem({ hosts: ['c002'], cause: 'check:ssh', title: 'SSH (ssh)' }),
        ],
        board: makeBoard({ claims: [makeClaim('c-1', ['c002'], 'alice')] }),
        back: [makeBack({ hosts: ['c088'], by: 'mlefevre', title: 'Fan replaced' })],
      })
    ).rows;
    const search = (q: string) => filterRows(rows, { ...ALL, q }, true).map((r) => r.hosts[0]);
    expect(search('c140')).toEqual(['c129']);
    expect(search(' C[129-1')).toEqual(['c129']);
    expect(search('rack R05')).toEqual(['c129']);
    expect(search('kernel')).toEqual(['c001']);
    expect(search('alice')).toEqual(['c002']);
    expect(search('fan')).toEqual(['c088']);
    expect(search('mlefevre')).toEqual(['c088']);
    expect(search('nothing here')).toEqual([]);
  });

  it("a viewer's search does not match a hidden reason", () => {
    const rows = stagesOf(
      stagesInput({
        items: [
          makeItem({
            hosts: ['c211'],
            cause: 'maint:jdoe:DIMM B2 swap',
            kind: 'maintenance',
            title: 'DIMM B2 swap',
            publicTitle: 'In maintenance',
            maintenance: { by: 'jdoe', reason: 'DIMM B2 swap', since: NOW - HOUR },
          }),
          makeItem({
            hosts: ['c098'],
            cause: 'slurm:drain:IB link flapping',
            title: 'Slurm: drained, IB link flapping',
            publicTitle: 'Slurm: drained',
          }),
        ],
        // A viewer's board has no title on its returns.
        back: [makeBack({ hosts: ['c088'], title: null })],
      })
    ).rows;
    const search = (q: string, canRead: boolean) =>
      filterRows(rows, { ...ALL, q }, canRead).map((r) => r.hosts[0]);
    for (const reason of ['DIMM', 'b2 swap', 'IB link', 'flapping']) {
      expect(search(reason, false)).toEqual([]);
    }
    expect(search('DIMM', true)).toEqual(['c211']);
    expect(search('IB link', true)).toEqual(['c098']);
    expect(search('in maintenance', false)).toEqual(['c211']);
    expect(search('slurm: drained', false)).toEqual(['c098']);
    expect(search('back in production', false)).toEqual(['c088']);
  });
});

describe('group by', () => {
  it('splits a row by person and by rack, with the same cause', () => {
    const item = makeItem({ hosts: expand('c[129-160]'), cause: 'alert:NodeDown' });
    const [row] = stagesOf(
      stagesInput({
        items: [item],
        board: makeBoard({
          claims: [
            makeClaim('c-1', expand('c[129-149]'), 'jdoe'),
            makeClaim('c-2', expand('c[150-155]'), 'alice'),
          ],
        }),
      })
    ).rows;
    const rackOf = (host: string) => (host <= 'c144' ? 'r05' : 'r06');

    const people = splitRows([row], 'person', rackOf);
    expect(people.map((r) => [r.key, r.hosts.length, r.who.holders, r.who.mine, r.action])).toEqual(
      [
        [
          `${item.key}#jdoe`,
          21,
          [{ user: 'jdoe', count: 21, hosts: expand('c[129-149]'), mine: true }],
          true,
          null,
        ],
        [
          `${item.key}#alice`,
          6,
          [{ user: 'alice', count: 6, hosts: expand('c[150-155]'), mine: false }],
          false,
          'takeOver',
        ],
        // Nobody holds the rest.
        [`${item.key}#`, 5, [], false, null],
      ]
    );
    for (const r of people) {
      expect(r).toMatchObject({ item, stage: 'taken', who: { total: r.hosts.length } });
    }

    const racks = splitRows([row], 'rack', rackOf);
    expect(racks.map((r) => [r.key, r.hosts, r.who.holders.map((h) => [h.user, h.count])])).toEqual(
      [
        [`${item.key}#r05`, expand('c[129-144]'), [['jdoe', 16]]],
        [
          `${item.key}#r06`,
          expand('c[145-160]'),
          [
            ['alice', 6],
            ['jdoe', 5],
          ],
        ],
      ]
    );
    expect(racks.every((r) => r.item === item)).toBe(true);

    expect(splitRows([row], 'cause', rackOf)).toEqual([row]);
  });

  it('a row with one person or one rack stays as it is', () => {
    const rows = mixed();
    expect(splitRows(rows, 'person', () => 'r01')).toEqual(rows);
    expect(splitRows(rows, 'rack', () => 'r01')).toEqual(rows);
  });
});
