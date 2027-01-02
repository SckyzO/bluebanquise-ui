import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Role } from '../../app/role';
import { DEFAULT_CONFIG, DEFAULT_OPERATIONS } from '../../config';
import { CAN_ALL, CAN_NOTHING } from '../../data/fixtures/can';
import type { Snapshot } from '../../data/model';
import { expand, fold } from '../../data/nodeset';
import type { Can } from '../../data/source';
import { setWindowWidth } from '../../test-window';
import {
  HOUR,
  MINUTE,
  NOW,
  makeBoard,
  makeHost,
  makeItem,
  makeSnapshot,
  seededOps,
} from './fixtures/ops';
import { fakeSource, nowWrapper } from './fixtures/source';
import {
  TODAY,
  maintenanceNode,
  makeBack,
  makeClaim,
  makeEntry,
  stagesInput,
} from './fixtures/stages';
import { NO_UPDATE_TONE } from './age';
import { backRowsOf, hostsInItems } from './backToday';
import { itemsOf } from './issues';
import { ItemsTable } from './ItemsTable';
import { stagesOf, type Row, type StagesInput } from './stages';
import type { Item } from './types';

function renderTable(
  rows: Row[],
  {
    snapshot = makeSnapshot(),
    role = 'operator',
    can = CAN_ALL,
  }: { snapshot?: Snapshot; role?: Role; can?: Can } = {}
) {
  const onTake = vi.fn();
  const onTakeOver = vi.fn();
  const onOpen = vi.fn();
  const operator = role !== 'viewer';
  render(
    <ItemsTable
      rows={rows}
      details={new Map()}
      canWrite={operator}
      canRead={operator}
      onTake={onTake}
      onTakeOver={onTakeOver}
      onOpen={onOpen}
      emptyTitle="Nothing to handle"
    />,
    { wrapper: nowWrapper({ ...fakeSource(snapshot).source, can }, role) }
  );
  // The table, not the cards DataTable draws for a phone beside it.
  const table = screen.getByRole('table', { name: 'Items' });
  const columns = within(table)
    .getAllByRole('columnheader')
    .map((th) => th.textContent ?? '');
  /** The row of a node set, as the Nodes column writes it. */
  const rowOf = (nodes: string) =>
    within(table).getByText(nodes, { selector: '.font-mono' }).closest('tr')!;
  /** A cell of that row, by its column's name. */
  const cellOf = (nodes: string, column: string) => {
    const index = columns.findIndex((c) => c.startsWith(column));
    return rowOf(nodes).querySelectorAll('td')[index] as HTMLElement;
  };
  return { onTake, onTakeOver, onOpen, table, rowOf, cellOf };
}

const rowsOf = (input: Partial<StagesInput>) => stagesOf(stagesInput(input)).rows;

/**
 * The px of a length DataTable writes for the table's floor: a sum of px, rem (16 px) and
 * `n * max(…)` terms in `calc(…)`.
 */
function floorPx(css: string): number {
  const length = (term: string): number => {
    const max = /^max\((.*)\)$/.exec(term);
    if (max) return Math.max(...max[1].split(', ').map(length));
    const unit = /^(\d+(?:\.\d+)?)(px|rem)$/.exec(term);
    if (!unit) throw new Error(`Not a length: ${term}`);
    return Number(unit[1]) * (unit[2] === 'rem' ? 16 : 1);
  };
  const inner = /^calc\((.*)\)$/.exec(css)?.[1] ?? css;
  return inner.split(' + ').reduce((sum, written) => {
    // jsdom writes a product in parentheses.
    const term = /^\((.*)\)$/.exec(written)?.[1] ?? written;
    const times = /^(\d+) \* (.*)$/.exec(term);
    return sum + (times ? Number(times[1]) * length(times[2]) : length(term));
  }, 0);
}

/** The seeded world at NOW as Now reads it, for an operator or a viewer. */
function seeded(canRead: boolean) {
  const { snapshot, board, details } = seededOps();
  const items = itemsOf(
    snapshot,
    board,
    details,
    DEFAULT_OPERATIONS,
    DEFAULT_CONFIG.alerts.hostDown
  );
  const back = backRowsOf(board, snapshot, hostsInItems(items), TODAY);
  return { snapshot, rows: rowsOf({ items, back, board, snapshot, details, canRead }) };
}

describe('ItemsTable', () => {
  it('marks my rows "yours"', () => {
    const { cellOf, rowOf } = renderTable(
      rowsOf({
        items: [makeItem({ hosts: ['c001'] }), makeItem({ hosts: ['c002'] })],
        board: makeBoard({
          claims: [makeClaim('c-1', ['c001'], 'jdoe'), makeClaim('c-2', ['c002'], 'alice')],
        }),
      })
    );
    // The band Cosmos draws at the start of a row, in the accent.
    expect(cellOf('c001', 'Stage')).toHaveTextContent('Assigned, yours');
    expect(rowOf('c001').className).toContain('--color-brand');
    expect(cellOf('c002', 'Stage')).toHaveTextContent(/^Assigned$/);
    expect(rowOf('c002').className).not.toContain('--color-brand');
  });

  it('the age dot follows the thresholds and the text carries the value', () => {
    const since = NOW - 2 * HOUR;
    const { cellOf } = renderTable(
      rowsOf({
        items: [
          makeItem({ hosts: ['c001'], start: NOW - 29 * MINUTE }),
          makeItem({ hosts: ['c002'], start: NOW - 30 * MINUTE }),
          makeItem({ hosts: ['c003'], start: NOW - 2 * HOUR }),
          // Found just now, no first-seen time yet: no age to show.
          makeItem({ hosts: ['c004'], start: NOW, startIsFallback: true }),
          makeItem({
            hosts: ['c020'],
            kind: 'maintenance',
            maintenance: { since, by: 'jdoe', reason: 'BIOS update' },
            start: since,
          }),
        ],
        back: [makeBack({ hosts: ['c088'], at: NOW - 40 * MINUTE })],
      })
    );
    const age = (nodes: string) => {
      const cell = cellOf(nodes, 'Age');
      const dot = cell.querySelector('[aria-hidden="true"]');
      return [cell.textContent, /bg-\w+/.exec(dot?.className ?? '')?.[0] ?? null];
    };
    expect(age('c001')).toEqual(['29 min', 'bg-green']);
    expect(age('c002')).toEqual(['30 min', 'bg-amber']);
    expect(age('c003')).toEqual(['2 h', 'bg-red']);
    expect(cellOf('c004', 'Age')).toHaveTextContent(/^—unknown$/);
    // Planned work and returns are not late: no color.
    expect(age('c020')).toEqual(['2 h', null]);
    expect(within(cellOf('c020', 'Age')).getByText('2 h')).toHaveAttribute(
      'title',
      'since 07:00 UTC'
    );
    // A return's is the time its nodes were out, not the time since.
    expect(age('c088')).toEqual(['3 h 12', null]);
    expect(cellOf('c088', 'Last update')).toHaveTextContent(/^back 08:20 UTC$/);
  });

  it('sorts on the age at every stage, the unknown last', () => {
    const since = NOW - 2 * HOUR;
    const { table } = renderTable(
      rowsOf({
        items: [
          makeItem({ hosts: ['c001'], start: NOW - 3 * HOUR }),
          makeItem({ hosts: ['c002'], start: NOW - 5 * MINUTE }),
          makeItem({ hosts: ['c003'], start: NOW, startIsFallback: true }),
          makeItem({
            hosts: ['c020'],
            kind: 'maintenance',
            maintenance: { since, by: 'jdoe', reason: 'BIOS update' },
            start: since,
          }),
        ],
        back: [
          makeBack({ hosts: ['c088'], at: NOW - 40 * MINUTE }),
          makeBack({ hosts: ['c089'], at: NOW - 40 * MINUTE, outSince: null }),
        ],
      })
    );
    const order = () =>
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((tr) => tr.querySelector('.font-mono')?.textContent);
    const age = within(table).getByRole('columnheader', { name: /^Age/ });
    fireEvent.click(within(age).getByRole('button'));
    expect(order().slice(0, 4)).toEqual(['c002', 'c020', 'c001', 'c088']);
    expect(order().slice(4).sort()).toEqual(['c003', 'c089']);
    fireEvent.click(within(age).getByRole('button'));
    expect(order().slice(0, 4)).toEqual(['c088', 'c001', 'c020', 'c002']);
    expect(order().slice(4).sort()).toEqual(['c003', 'c089']);
  });

  it('sorts on Last update by the time it shows, a return like a note, and none last', () => {
    const rows = rowsOf({
      items: [makeItem({ hosts: ['c001'] }), makeItem({ hosts: ['c002'] })],
      board: makeBoard({ lastUpdates: { c001: makeEntry({ at: NOW - 25 * MINUTE }) } }),
      snapshot: makeSnapshot({ hosts: [makeHost('c001'), makeHost('c002')] }),
      details: new Map(),
      canRead: true,
      back: [
        makeBack({ hosts: ['c088'], at: NOW - 40 * MINUTE }),
        makeBack({ hosts: ['c089'], at: NOW - 10 * MINUTE }),
      ],
    });
    const { table } = renderTable(rows);
    const update = within(table).getByRole('columnheader', { name: /^Last update/ });
    const order = () =>
      [...table.querySelectorAll('tbody tr')].map(
        (tr) => tr.querySelectorAll('td')[1]!.textContent
      );
    fireEvent.click(within(update).getByRole('button'));
    expect(order()).toEqual(['c088', 'c001', 'c089', 'c002']);
    fireEvent.click(within(update).getByRole('button'));
    expect(order()).toEqual(['c089', 'c001', 'c088', 'c002']);
  });

  it('Who reads "jdoe, on 21 of 32 nodes", "you", "unassigned"', () => {
    const { cellOf } = renderTable(
      rowsOf({
        items: [
          makeItem({ hosts: expand('c[129-160]') }),
          makeItem({ hosts: ['c001'] }),
          makeItem({ hosts: ['c002'] }),
          makeItem({
            hosts: ['c020'],
            kind: 'maintenance',
            maintenance: { since: NOW - HOUR, by: 'alice', reason: 'BIOS update' },
          }),
        ],
        // mlefevre reads the page.
        board: makeBoard({
          me: { user: 'mlefevre', lastVisit: null },
          claims: [
            makeClaim('c-1', expand('c[129-149]'), 'jdoe'),
            makeClaim('c-2', ['c001'], 'mlefevre'),
          ],
        }),
      })
    );
    expect(cellOf('c[129-160]', 'Who')).toHaveTextContent(/jdoe, on 21 of 32 nodes$/);
    expect(cellOf('c001', 'Who')).toHaveTextContent(/you$/);
    expect(cellOf('c002', 'Who')).toHaveTextContent(/^unassigned$/);
    expect(cellOf('c020', 'Who')).toHaveTextContent(/started by alice$/);
  });

  it('Who never reads "unassigned" on a maintenance whose hosts are not read, and keeps its claims', () => {
    // As `itemsOf` gives one before Supervision has said who started it, and why.
    const notRead = { since: NOW, by: '', reason: '' };
    const unread = (hosts: string[]) =>
      makeItem({ hosts, kind: 'maintenance', maintenance: notRead, startIsFallback: true });
    const input = {
      items: [unread(['c100', 'c101']), unread(['c102', 'c103']), makeItem({ hosts: ['c002'] })],
      board: makeBoard({ claims: [makeClaim('c-1', ['c102'], 'alice')] }),
      can: CAN_NOTHING,
    };
    const { cellOf } = renderTable(rowsOf(input), { can: CAN_NOTHING });
    const cell = cellOf('c[100-101]', 'Who');
    expect(cell).toHaveTextContent(/^—unknown$/);
    expect(within(cell).getByText('unknown')).toHaveClass('sr-only');
    expect(cellOf('c[102-103]', 'Who')).toHaveTextContent(/alice, on 1 of 2 nodes$/);
    // The store does say that nobody is on an issue.
    expect(cellOf('c002', 'Who')).toHaveTextContent(/^unassigned$/);
    cleanup();
    // The part of it that nobody claims, by person.
    const parts = renderTable(rowsOf({ ...input, groupby: 'person' }), { can: CAN_NOTHING });
    expect(parts.cellOf('c103', 'Who')).toHaveTextContent(/^—unknown$/);
  });

  it('Last update reads 25 min ago: "Purging old scratch, 4 TB to go", and 25 min ago: note by jdoe for a viewer', () => {
    const operator = seeded(true);
    expect(
      renderTable(operator.rows, { snapshot: operator.snapshot }).cellOf('io11', 'Last update')
    ).toHaveTextContent(/^25 min ago: "Purging old scratch, 4 TB to go"$/);
    cleanup();
    const viewer = seeded(false);
    expect(
      renderTable(viewer.rows, { snapshot: viewer.snapshot, role: 'viewer' }).cellOf(
        'io11',
        'Last update'
      )
    ).toHaveTextContent(/^25 min ago: note by jdoe$/);
  });

  it('Last update names an entry whose text was removed by its kind and its author', () => {
    const lastUpdates = {
      c001: makeEntry({ at: NOW - 25 * MINUTE, by: 'mlefevre', text: null }),
    };
    const rows = rowsOf({
      items: [makeItem({ hosts: ['c001'], title: 'Kernel errors (dmesg)' })],
      board: makeBoard({ lastUpdates }),
      snapshot: makeSnapshot({ hosts: [makeHost('c001')] }),
      details: new Map(),
      canRead: true,
    });
    expect(renderTable(rows).cellOf('c001', 'Last update')).toHaveTextContent(
      /^25 min ago: note by mlefevre$/
    );
  });

  it('a viewer reads the public title in What, and no free text anywhere', () => {
    const viewer = seeded(false);
    const { cellOf } = renderTable(viewer.rows, { snapshot: viewer.snapshot, role: 'viewer' });
    expect(cellOf('c098', 'What')).toHaveTextContent(/^DrainedSlurm: drained/);
    expect(cellOf('c[211-212]', 'What')).toHaveTextContent(/^MaintenanceIn maintenance/);
    expect(cellOf('c088', 'What')).toHaveTextContent(/^Back in production$/);
    // No free text anywhere in the page: not in a cell, a label, an id or a tooltip.
    for (const text of ['Purging', 'IB link', 'DIMM', 'Fan replaced', 'GPU firmware']) {
      expect(document.body.innerHTML).not.toContain(text);
    }
  });

  it('a viewer reads no free text in the cards of a phone either', () => {
    setWindowWidth(390);
    const viewer = seeded(false);
    renderTable(viewer.rows, { snapshot: viewer.snapshot, role: 'viewer' });
    const list = screen.getByRole('list', { name: 'Items' });
    expect(within(list).getByText('Slurm: drained')).toBeInTheDocument();
    expect(within(list).getAllByText('Back in production')).not.toHaveLength(0);
    for (const text of ['Purging', 'IB link', 'DIMM', 'Fan replaced', 'GPU firmware']) {
      expect(document.body.innerHTML).not.toContain(text);
    }
  });

  it("a viewer's drain and step read no free text, and What sorts on the public title", () => {
    const since = NOW - 2 * HOUR;
    const maintenance = { since, by: 'jdoe', reason: 'Zebra cable swap' };
    const node = maintenanceNode('c211', maintenance);
    const rows = rowsOf({
      items: [
        makeItem({ hosts: ['c001'], title: 'Kernel errors (dmesg)' }),
        makeItem({ hosts: ['c002'], title: 'Kernel errors (dmesg)' }),
        makeItem({
          hosts: ['c098'],
          chip: 'Drained',
          title: 'Slurm: drained, IB link flapping',
          publicTitle: 'Slurm: drained',
          start: NOW - 3 * HOUR,
        }),
        makeItem({
          hosts: ['c211'],
          kind: 'maintenance',
          chip: 'Maintenance',
          title: 'Zebra cable swap',
          publicTitle: 'In maintenance',
          maintenance,
          start: since,
        }),
      ],
      board: makeBoard({
        lastUpdates: {
          c001: makeEntry({ at: NOW - 25 * MINUTE, text: 'rebooting it' }),
          // An action recorded under a name that is not BBUI's own.
          c002: makeEntry({ at: NOW - 25 * MINUTE, kind: 'action', action: null, text: null }),
        },
      }),
      snapshot: makeSnapshot({
        hosts: [
          makeHost('c001'),
          makeHost('c002'),
          makeHost('c098', {
            slurm: 'drain',
            slurmReason: '[mlefevre] IB link flapping',
            slurmReasonAt: NOW - 20 * MINUTE,
          }),
          node.host,
        ],
      }),
      details: new Map([['c211', node.detail]]),
      canRead: false,
    });
    const { cellOf, table } = renderTable(rows, { role: 'viewer' });
    expect(cellOf('c001', 'Last update')).toHaveTextContent(/^25 min ago: note by jdoe$/);
    expect(cellOf('c002', 'Last update')).toHaveTextContent(/^25 min ago: action by jdoe$/);
    expect(cellOf('c098', 'Last update')).toHaveTextContent(/^20 min ago: Drain by mlefevre$/);
    expect(cellOf('c211', 'Last update')).toHaveTextContent(
      /^step 2 of 6: Write down what was done$/
    );
    for (const text of ['rebooting', 'IB link', 'Zebra']) {
      expect(document.body.innerHTML).not.toContain(text);
    }

    const what = within(table).getByRole('columnheader', { name: /^What/ });
    fireEvent.click(within(what).getByRole('button'));
    const order = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((tr) => tr.querySelector('.font-mono')?.textContent);
    // "In maintenance", "Kernel errors", "Slurm: drained": the hidden title would put c211 last.
    expect(order).toEqual(['c211', 'c001', 'c002', 'c098']);
  });

  it('c098 reads "No update for 2 h 40" in amber', () => {
    const { rows, snapshot } = seeded(true);
    const cell = renderTable(rows, { snapshot }).cellOf('c098', 'Last update');
    expect(cell).toHaveTextContent(/^No update for 2 h 40$/);
    expect(within(cell).getByText('No update for 2 h 40')).toHaveClass(NO_UPDATE_TONE);
  });

  it("Assign to me on Detected, Reassign… when every node is someone else's, Finish on a one-node maintenance ready to finish", () => {
    const since = NOW - 2 * HOUR;
    const maintenance = { since, by: 'alice', reason: 'PSU swap' };
    const ready = maintenanceNode('c301', maintenance, {
      record: since + MINUTE,
      probed: since + 2 * MINUTE,
    });
    const rows = rowsOf({
      items: [
        makeItem({ hosts: ['c001', 'c002'] }),
        makeItem({ hosts: ['c010', 'c011'] }),
        makeItem({ hosts: ['c020'] }),
        makeItem({ hosts: ['c301'], kind: 'maintenance', maintenance, start: since }),
      ],
      board: makeBoard({
        claims: [
          makeClaim('c-1', ['c010', 'c011'], 'alice'),
          makeClaim('c-2', ['c020'], 'jdoe'),
          makeClaim('c-3', ['c301'], 'jdoe'),
        ],
      }),
      snapshot: makeSnapshot({ hosts: [ready.host] }),
      details: new Map([['c301', ready.detail]]),
    });
    const { rowOf, onTake, onTakeOver } = renderTable(rows);

    fireEvent.click(
      within(rowOf('c[001-002]')).getByRole('button', { name: 'Assign to me c[001-002]' })
    );
    expect(onTake).toHaveBeenCalledWith(['c001', 'c002']);

    fireEvent.click(
      within(rowOf('c[010-011]')).getByRole('button', { name: 'Reassign… c[010-011]' })
    );
    expect(onTakeOver).toHaveBeenCalledWith(rows.find((r) => r.hosts[0] === 'c010'));

    expect(within(rowOf('c301')).getByRole('link', { name: 'Finish c301' })).toHaveAttribute(
      'href',
      '/hosts/c301'
    );
    // Mine, and not ready: nothing to do from the table.
    expect(within(rowOf('c020')).queryByRole('button')).toBeNull();
    expect(within(rowOf('c020')).getAllByRole('link')).toEqual([
      within(rowOf('c020')).getByRole('link', { name: 'c020' }),
    ]);
  });

  it('a click or Enter on a row opens it, a click on its button does not; its key names its nodes', () => {
    const rows = rowsOf({ items: [makeItem({ hosts: ['c001', 'c002'] })] });
    const { rowOf, onOpen, onTake } = renderTable(rows);
    const row = rowOf('c[001-002]');
    // A tab stop of its own, so Escape on the panel can give it the focus back.
    expect(row).toHaveAttribute('tabindex', '0');
    fireEvent.click(within(row).getByText('Kernel errors (dmesg)'));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(rows[0]);
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledTimes(2);
    fireEvent.click(within(row).getByRole('button', { name: 'Assign to me c[001-002]' }));
    expect(onTake).toHaveBeenCalledOnce();
    expect(onOpen).toHaveBeenCalledTimes(2);
    // The marker the focus finds the row by: node names, never a cause.
    expect(row).toHaveAttribute('data-row-key', 'c[001-002]');
  });

  it('a viewer\'s Assign to me is disabled with "Operator role needed."', () => {
    const { rowOf, onTake } = renderTable(rowsOf({ items: [makeItem({ hosts: ['c145'] })] }), {
      role: 'viewer',
    });
    const button = within(rowOf('c145')).getByRole('button', { name: 'Assign to me c145' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onTake).not.toHaveBeenCalled();
    // The tooltip describes the focusable wrapper of the disabled button.
    expect(button.parentElement).toHaveAccessibleDescription('Operator role needed.');
  });

  it("fits the 933 px it has at 1280 px with the sidebar open and main's scrollbar shown", () => {
    setWindowWidth(1280);
    const { rows, snapshot } = seeded(true);
    const { table } = renderTable(rows, { snapshot });
    // DataTable never draws a row narrower than this floor; past the card's width, it scrolls.
    // 950 px with no scrollbar, less the 15 to 17 px a Windows or Linux one takes.
    expect(floorPx(table.style.getPropertyValue('--cosmos-table-min'))).toBeLessThanOrEqual(933);
  });

  it('has the short facts first, then the texts, at the density of Customize', () => {
    const { rows, snapshot } = seeded(true);
    const { table } = renderTable(rows, { snapshot });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent)
    ).toEqual(['Stage', 'Nodes', 'Age', 'What', 'Who', 'Last update', 'Action']);
    expect(table.closest('[data-density]')).toBeNull();
  });

  it('puts what else is wrong after the title from 1920 px, and leaves it to the panel below', () => {
    const { rows, snapshot } = seeded(true);
    const isNew = rows.map((r) => (r.hosts[0] === 'c330' ? { ...r, isNew: true } : r));
    const { cellOf } = renderTable(isNew, { snapshot });
    const line = within(cellOf('c330', 'What')).getByText('BMC answers (bmc)').parentElement!;
    const facts = 'Also: BlueBanquiseHostError (1), NodeBMCUnreachable (1)';
    expect(line).toHaveTextContent(`ErrorBMC answers (bmc)New${facts}`);
    // Cut before the title is, and whole on hover.
    expect(within(line).getByText(facts)).toHaveClass('truncate');
    expect(within(line).getByText(facts)).toHaveAttribute('title', facts);
    expect(cellOf('svc4', 'What')).toHaveTextContent(/NodeClockSkewSilenced until \d\d:\d\d UTC$/);
    // Under 1920 px the title has the line to itself; under 1600 it wraps.
    for (const [px, oneLine] of [
      [1919, true],
      [1600, true],
      [1440, false],
    ] as const) {
      act(() => setWindowWidth(px));
      expect(cellOf('c330', 'What')).toHaveTextContent(/^ErrorBMC answers \(bmc\)New$/);
      expect(cellOf('svc4', 'What')).toHaveTextContent(/^WarningNodeClockSkew$/);
      const title = within(cellOf('c330', 'What')).getByText('BMC answers (bmc)');
      expect(title.classList.contains('truncate'), `${px} px: cut`).toBe(oneLine);
      expect(title.classList.contains('wrap-anywhere'), `${px} px: wraps`).toBe(!oneLine);
    }
  });

  it.each([
    [1920, '13rem', false],
    [1919, '9rem', true],
    [1600, '9rem', true],
    [1440, '9rem', true],
  ])('at %i px, gives Nodes %s, and room for the count under the set: %s', (px, width, under) => {
    setWindowWidth(px);
    const { table, cellOf } = renderTable(
      rowsOf({ items: [makeItem({ hosts: expand('c[129-160]'), racks: ['r05'] })] })
    );
    expect(table.querySelectorAll('col')[1]!.style.width).toBe(width);
    const line = within(cellOf('c[129-160]', 'Nodes')).getByText('(32, r05)').parentElement!;
    expect(line.classList.contains('flex-wrap')).toBe(under);
  });

  it('gives the count of a set, then the racks that name it', () => {
    const { cellOf } = renderTable(
      rowsOf({
        items: [
          makeItem({ hosts: expand('c[129-160]'), racks: ['r05'] }),
          makeItem({ hosts: ['c010', 'c011'] }),
          makeItem({ hosts: ['c020'] }),
        ],
      })
    );
    expect(cellOf('c[129-160]', 'Nodes')).toHaveTextContent(/^c\[129-160\] \(32, r05\)$/);
    expect(cellOf('c[010-011]', 'Nodes')).toHaveTextContent(/^c\[010-011\] \(2\)$/);
    expect(cellOf('c020', 'Nodes')).toHaveTextContent(/^c020$/);
  });

  describe('a set too long for its cell', () => {
    /** The Nodes cell of an item on `hosts`, all in rack r07. */
    const nodesCell = (hosts: string[], over: Partial<Item> = {}) => {
      const snapshot = makeSnapshot({
        hosts: hosts.map((name) => makeHost(name, { rack: 'r07' })),
      });
      const shown = renderTable(rowsOf({ items: [makeItem({ hosts, ...over })], snapshot }), {
        snapshot,
      });
      return {
        ...shown,
        cell: within(shown.table).getAllByRole('row')[1]!.querySelectorAll('td')[1]!,
      };
    };

    it.each([
      // From 1920 px the column holds 16 characters, under it 13.
      [1920, 'node[101-105]', 'node[101-105] (5)'],
      [1919, 'node[101-105]', 'node[101-105] (5)'],
      [1920, 'nodes[101-105]', 'nodes[101-105] (5)'],
      [1919, 'nodes[101-105]', '5 nodes in rack r07'],
      [1920, 'cpu[101-102,105]', 'cpu[101-102,105] (3)'],
      [1919, 'cpu[101-102,105]', '3 nodes in rack r07'],
      [1920, 'node[101-102,105]', '3 nodes in rack r07'],
      [1919, 'node[101-102,105]', '3 nodes in rack r07'],
      // One host: its name, cut, with no count.
      [1920, 'compute-gpu-island2-rack014-31', 'compute-gpu-island2-rack014-31'],
      [1440, 'compute-gpu-island2-rack014-31', 'compute-gpu-island2-rack014-31'],
    ])('at %i px, %s reads "%s"', (px, set, text) => {
      setWindowWidth(px);
      const { cell } = nodesCell(expand(set));
      expect(cell.textContent).toBe(text);
      expect(within(cell).getByTitle(set)).toBeInTheDocument();
    });

    it.each([1920, 1440])('at %i px, a rack whose set is short keeps it, with its name', (px) => {
      setWindowWidth(px);
      const { cell } = nodesCell(expand('c[129-160]'), { racks: ['r07'] });
      expect(cell.textContent).toBe('c[129-160] (32, r07)');
    });

    it('a click on the count opens Hosts, and not the panel', () => {
      const { cell, onOpen } = nodesCell(expand('node[101-102,105]'));
      const link = within(cell).getByRole('link', { name: '3 nodes' });
      expect(link).toHaveAttribute('href', '/hosts?nodes=node%5B101-102%2C105%5D');
      fireEvent.click(link);
      expect(onOpen).not.toHaveBeenCalled();
    });

    it('a part of a row grouped by rack says its own nodes and its rack', () => {
      const part = expand('c[193-239]').filter((_, i) => i % 2 === 0);
      const hosts = [
        makeHost('c001', { rack: 'r01' }),
        ...part.map((name) => makeHost(name, { rack: 'r07' })),
      ];
      const snapshot = makeSnapshot({ hosts });
      const items = [makeItem({ hosts: hosts.map((h) => h.name) })];
      const { table } = renderTable(rowsOf({ items, snapshot, groupby: 'rack' }), { snapshot });
      expect(within(table).getByTitle(fold(part)).textContent).toBe('24 nodes in rack r07');
    });

    it('on a phone, a card counts it as text, whole in its title', () => {
      setWindowWidth(390);
      const long = expand('node[101-102,105]');
      const short = expand('cpu[101-102,105]');
      const snapshot = makeSnapshot({
        hosts: [...long, ...short].map((name) => makeHost(name, { rack: 'r07' })),
      });
      const items = [short, long].map((hosts) => makeItem({ hosts }));
      renderTable(rowsOf({ items, snapshot }), { snapshot });
      const [second, first] = within(screen.getByRole('list', { name: 'Items' })).getAllByRole(
        'listitem'
      );
      expect(first).toHaveTextContent(/Detected · 3 nodes in rack r07 · 1 h · unassigned/);
      expect(within(first!).queryByRole('link')).toBeNull();
      expect(
        within(first!).getByTitle('Detected · node[101-102,105] (3) · 1 h · unassigned')
      ).toBeInTheDocument();
      expect(second).toHaveTextContent(/Detected · cpu\[101-102,105\] \(3\) · 1 h · unassigned/);
    });
  });

  it.each<Role>(['operator', 'viewer'])(
    'links the nodes to their list for a role of %s',
    (role) => {
      const { rowOf, onOpen } = renderTable(
        rowsOf({ items: [makeItem({ hosts: ['c001', 'c002'] })] }),
        {
          role,
        }
      );
      const link = within(rowOf('c[001-002]')).getByRole('link', { name: 'c[001-002]' });
      expect(link).toHaveAttribute('href', '/hosts?nodes=c%5B001-002%5D');
      fireEvent.click(link);
      expect(onOpen).not.toHaveBeenCalled();
    }
  );

  it('a Back row recedes: all its text in the secondary color, not its Stage', () => {
    const { rows, snapshot } = seeded(true);
    const { cellOf } = renderTable(rows, { snapshot });
    const secondary = 'text-(--color-text-secondary)';
    expect(within(cellOf('c088', 'What')).getByText('Fan replaced')).toHaveClass(secondary);
    expect(within(cellOf('c088', 'Age')).getByText('3 h 12')).toHaveClass(secondary);
    expect(within(cellOf('c088', 'Who')).getByText('alice')).toHaveClass(secondary);
    expect(within(cellOf('c088', 'Last update')).getByText(/^back/)).toHaveClass(secondary);
    expect(within(cellOf('c088', 'Stage')).getByText('Back')).not.toHaveClass(secondary);
    // Its node is a link, with the color of one; for a viewer it is text, and recedes too.
    expect(within(cellOf('c088', 'Nodes')).getByRole('link')).toHaveClass('text-brand-600');
    // An open row keeps the primary color.
    expect(within(cellOf('c145', 'What')).getByText('Services running (services)')).not.toHaveClass(
      secondary
    );
    expect(within(cellOf('c098', 'Who')).getByText('alice')).not.toHaveClass(secondary);
    cleanup();
    const viewer = seeded(false);
    const read = renderTable(viewer.rows, { snapshot: viewer.snapshot, role: 'viewer' });
    expect(within(read.cellOf('c088', 'Nodes')).getByText('c088').parentElement).toHaveClass(
      secondary
    );
    expect(within(read.cellOf('c145', 'Nodes')).getByText('c145').parentElement).not.toHaveClass(
      secondary
    );
  });

  it('an empty Last update reads a muted "—", and "none" to a screen reader', () => {
    const { rows, snapshot } = seeded(true);
    const cell = renderTable(rows, { snapshot }).cellOf('c145', 'Last update');
    expect(cell).toHaveTextContent(/^—none$/);
    expect(within(cell).getByText('—')).toHaveAttribute('aria-hidden', 'true');
    expect(within(cell).getByText('none')).toHaveClass('sr-only');
  });

  it('25 rows a page', () => {
    const items = expand('c[001-030]').map((host) => makeItem({ hosts: [host] }));
    const { table } = renderTable(rowsOf({ items }));
    // The header, then the first page.
    expect(within(table).getAllByRole('row')).toHaveLength(26);
  });

  it('on a phone, a card says "yours" where Who does not come to me', () => {
    setWindowWidth(390);
    const hosts = expand('c[001-003]');
    renderTable(
      rowsOf({
        items: [makeItem({ hosts })],
        board: makeBoard({
          claims: ['alice', 'mlefevre', 'jdoe'].map((by, i) => makeClaim(by, [hosts[i]!], by)),
        }),
      })
    );
    const card = within(screen.getByRole('list', { name: 'Items' })).getByRole('listitem');
    expect(card).toHaveTextContent(/Assigned, yours · c\[001-003\] \(3\) · .+ and 1 more$/);
  });

  it('on a phone, a row is what is wrong and its button, then its stage, nodes, age and who', () => {
    setWindowWidth(390);
    const { rows, snapshot } = seeded(true);
    const { onOpen, onTake } = renderTable(rows, { snapshot });
    const list = screen.getByRole('list', { name: 'Items' });
    const card = (key: string) =>
      list.querySelector<HTMLElement>(`li[data-row-key="${CSS.escape(key)}"]`)!;
    expect(card('c330')).toHaveTextContent(
      /^ErrorBMC answers \(bmc\)Detected · c330 · 2 h 12 · unassigned\s*Assign to me$/
    );
    expect(card('io11')).toHaveTextContent(/Assigned, yours · io11 · 7 h · you$/);
    expect(card('c[211-212]')).toHaveTextContent(
      /Maintenance, yours · c\[211-212\] \(2\) · 2 h · you$/
    );
    expect(card('c088')).toHaveTextContent(/^Fan replaced\s*Back · c088 · 3 h 12 · alice$/);
    // The card opens the panel: its nodes are no link of their own.
    expect(within(card('c330')).queryByRole('link')).toBeNull();
    fireEvent.click(within(card('c330')).getByText('BMC answers (bmc)'));
    expect(onOpen).toHaveBeenCalledOnce();
    fireEvent.click(within(card('c330')).getByRole('button', { name: 'Assign to me c330' }));
    expect(onTake).toHaveBeenCalledExactlyOnceWith(['c330']);
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
