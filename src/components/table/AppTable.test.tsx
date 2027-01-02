import type { ColumnDef } from '@sckyzo/cosmos-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { setWindowWidth } from '../../test-window';
import { AppTable } from './AppTable';

type Node = { name: string; state: string; rack: string };

const node = (n: number): Node => ({
  name: `c${String(n).padStart(3, '0')}`,
  state: n === 2 ? 'Error' : 'OK',
  rack: `r${n}`,
});
const nodes = (count: number) => Array.from({ length: count }, (_, i) => node(i + 1));

const COLUMNS: ColumnDef<Node>[] = [
  { key: 'rack', label: 'Rack', render: (n) => `rack ${n.rack}`, searchValue: (n) => n.rack },
  {
    key: 'name',
    label: 'Node',
    render: (n) => `node ${n.name}`,
    sortable: true,
    sortValue: (n) => n.name,
    // A page's own choice for the cards gives way to the two lines.
    mobile: 'title',
  },
  {
    key: 'state',
    label: 'State',
    render: (n) => `state ${n.state}`,
    filterable: true,
    filterValue: (n) => n.state,
  },
];

const PHONE = (n: Node) => ({
  first: (
    <>
      <span>{n.name}</span>
      <span>{n.state}</span>
    </>
  ),
  second: `41 min in ${n.rack}`,
});

const keyOf = (n: Node) => n.name;

const table = (props: Partial<Parameters<typeof AppTable<Node>>[0]> = {}) => (
  <MemoryRouter>
    <AppTable
      place="page"
      data-testid="table"
      aria-label="Nodes"
      rows={nodes(3)}
      columns={COLUMNS}
      rowKey={keyOf}
      {...props}
    />
  </MemoryRouter>
);

const footer = () => screen.queryByRole('navigation');
/** The table's outermost element, which draws the frame. */
const frame = () => screen.getByTestId('table');
const cards = () => within(screen.getByRole('list')).getAllByRole('listitem');

describe('the place of a table', () => {
  it('has its own frame on a page, and none in a card', () => {
    const { rerender } = render(table({ place: 'page' }));
    expect(frame()).toHaveClass('rounded-2xl', 'border');
    rerender(table({ place: 'card' }));
    expect(frame()).not.toHaveClass('rounded-2xl');
    expect(frame()).not.toHaveClass('border');
  });

  it('leaves the height of its rows to Customize', () => {
    render(table());
    expect(frame()).not.toHaveAttribute('data-density');
  });

  it.each([
    ['page', 50],
    ['card', 10],
  ] as const)('on a %s, shows a footer past %i rows', (place, size) => {
    const { rerender } = render(table({ place, rows: nodes(size) }));
    expect(footer()).not.toBeInTheDocument();
    rerender(table({ place, rows: nodes(size + 1) }));
    expect(footer()).toBeInTheDocument();
    // The header's row, then the page's.
    expect(screen.getAllByRole('row')).toHaveLength(1 + size);
  });

  it('leaves a page its own number of rows, and its own paging', () => {
    const { rerender } = render(table({ rows: nodes(26), pageSize: 25 }));
    expect(screen.getAllByRole('row')).toHaveLength(1 + 25);
    rerender(table({ rows: nodes(51), pagination: false }));
    expect(screen.getAllByRole('row')).toHaveLength(1 + 51);
    expect(footer()).not.toBeInTheDocument();
  });

  it('refuses what the app sets for every table', () => {
    // Spread: JSX would let an extra property through here, were it only left out of the type.
    const density = { density: 'compact' } as const;
    const defaultDensity = { defaultDensity: 'compact' } as const;
    const defaultPageSize = { defaultPageSize: 25 } as const;
    const mobileLayout = { mobileLayout: 'scroll' } as const;
    const card = { card: false } as const;
    const scrollToTopOnChange = { scrollToTopOnChange: false } as const;
    const cardsSelectAll = { cardsSelectAll: false } as const;
    const given = { place: 'page' as const, rows: nodes(1), columns: COLUMNS, rowKey: keyOf };
    // No error without them: each one below is the property's own.
    void (<AppTable {...given} />);
    // @ts-expect-error A table follows Customize's density.
    void (<AppTable {...given} {...density} />);
    // @ts-expect-error Nor does it start with one of its own.
    void (<AppTable {...given} {...defaultDensity} />);
    // @ts-expect-error The place sets the rows per page, or the page's `pageSize`.
    void (<AppTable {...given} {...defaultPageSize} />);
    // @ts-expect-error The window sets the layout.
    void (<AppTable {...given} {...mobileLayout} />);
    // @ts-expect-error The place sets the frame.
    void (<AppTable {...given} {...card} />);
    // @ts-expect-error A change of page, sort or filter shows the first row.
    void (<AppTable {...given} {...scrollToTopOnChange} />);
    // @ts-expect-error The cards of rows that can be selected have the box that selects them all.
    void (<AppTable {...given} {...cardsSelectAll} />);
  });
});

describe('the column names', () => {
  // What makes them stay needs a layout: tests/e2e/table-header.spec.ts.
  const stays = () => screen.getAllByRole('rowgroup')[0]!.className.includes('--cosmos-table-top');

  it('stay with the page on a page, and in the table in a card that does not ask', () => {
    const { rerender } = render(table({ place: 'page' }));
    expect(stays()).toBe(true);
    rerender(table({ place: 'page', stickyHeader: 'box' }));
    expect(stays()).toBe(false);
    rerender(table({ place: 'card' }));
    expect(stays()).toBe(false);
    rerender(table({ place: 'card', stickyHeader: 'page' }));
    expect(stays()).toBe(true);
  });
});

describe('a table that the search of the page empties', () => {
  const clear = () => screen.getByRole('button', { name: 'Clear filters' });
  const filters = { state: new Set(['Error']) };

  it('clears the search and the filters, whichever of them hides the last row', () => {
    const onClear = vi.fn();
    const { rerender } = render(table({ search: 'nothing', onClear }));
    fireEvent.click(clear());
    expect(onClear).toHaveBeenCalledTimes(1);
    // The search finds c003, and the filter on Error hides it.
    rerender(table({ search: 'r3', filters, onFiltersChange: vi.fn(), onClear }));
    fireEvent.click(clear());
    expect(onClear).toHaveBeenCalledTimes(2);
  });

  it('keeps the rows that both leave', () => {
    render(table({ search: 'r2', filters, onFiltersChange: vi.fn(), onClear: vi.fn() }));
    expect(screen.getByText('node c002')).toBeInTheDocument();
    expect(screen.queryByText('node c003')).not.toBeInTheDocument();
  });
});

describe('a row on a phone', () => {
  it('can be selected with all the others, by one box over the cards', () => {
    setWindowWidth(390);
    const onSelectionChange = vi.fn();
    render(table({ phone: PHONE, selectable: true, search: 'r3', onSelectionChange }));
    const all = screen.getAllByRole('checkbox', { name: 'Select all rows' });
    fireEvent.click(all[0]!);
    expect(onSelectionChange).toHaveBeenCalledWith(new Set(['c003']));
  });

  it('is a card of the two lines, and of no other column', () => {
    setWindowWidth(390);
    render(table({ phone: PHONE }));
    expect(cards()).toHaveLength(3);
    const card = within(cards()[1]);
    expect(card.getByText('c002')).toBeInTheDocument();
    expect(card.getByText('Error')).toBeInTheDocument();
    expect(card.getByText('41 min in r2')).toHaveClass('truncate');
    expect(cards()[1]).toHaveTextContent(/^c002\s*Error\s*41 min in r2$/);
  });

  it('has one line when there is nothing to say under it', () => {
    setWindowWidth(390);
    render(table({ phone: (n) => ({ first: n.name, second: null }) }));
    const line = within(cards()[0]).getByText('c001');
    expect(cards()[0]).toHaveTextContent(/^c001$/);
    // Nothing else in the block that holds the lines.
    expect(line.parentElement?.parentElement?.children).toHaveLength(1);
  });

  it('has a first line that goes on, when no other page has its text', () => {
    setWindowWidth(390);
    const phone = (n: Node) => ({ first: <p>{n.name} on fire</p>, wraps: true, second: n.rack });
    render(table({ phone }));
    const first = within(cards()[1]).getByText('c002 on fire');
    expect(first.parentElement).not.toHaveClass('*:first:truncate');
    expect(within(cards()[1]).getByText('r2')).toHaveClass('truncate');
  });

  it('has a text of its own under them, which nothing cuts', () => {
    setWindowWidth(390);
    render(table({ phone: (n) => ({ ...PHONE(n), below: <p>Could not refresh {n.name}</p> }) }));
    const below = within(cards()[1]).getByText('Could not refresh c002');
    expect(below.closest('.truncate')).toBeNull();
    expect(cards()[1]).toHaveTextContent(/41 min in r2\s*Could not refresh c002$/);
  });

  it('has the whole text of each line as its title, and is still named once', () => {
    setWindowWidth(390);
    render(
      table({
        phone: (n) => ({ first: n.name, second: `41 min in ${n.rack}` }),
        rowHref: (n) => `/hosts/${n.name}`,
      })
    );
    const card = within(cards()[1]);
    // An element of its own in the line: a bare text there would not be cut.
    const first = card.getByTitle('c002');
    expect(first).toHaveTextContent(/^c002$/);
    expect(first).toHaveClass('truncate');
    expect(first.parentElement).not.toHaveAttribute('title');
    expect(card.getByTitle('41 min in r2')).toHaveTextContent(/^41 min in r2$/);
    const link = card.getByRole('link', { name: /^c002 41 min in r2$/ });
    expect(link).toHaveAccessibleDescription('');
  });

  it('is a link named by its two lines', () => {
    setWindowWidth(390);
    render(table({ phone: PHONE, rowHref: (n) => `/hosts/${n.name}` }));
    const link = within(cards()[1]).getByRole('link', { name: /^c002\s*Error 41 min in r2$/ });
    expect(link).toHaveAttribute('href', '/hosts/c002');
  });

  it('keeps the search, the sort and the filters of the columns it does not show', () => {
    setWindowWidth(390);
    const { rerender } = render(table({ phone: PHONE, search: 'r3' }));
    expect(cards()).toHaveLength(1);
    expect(cards()[0]).toHaveTextContent('c003');
    rerender(table({ phone: PHONE, search: '' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), {
      target: { value: 'name:desc' },
    });
    expect(cards()[0]).toHaveTextContent('c003');
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('checkbox', { name: 'Error' }));
    expect(screen.getAllByText('41 min in r2')).not.toHaveLength(0);
    expect(screen.queryByText(/^41 min in r[13]$/)).not.toBeInTheDocument();
  });

  it("keeps Cosmos's cards on a page that gives no lines", () => {
    setWindowWidth(390);
    render(table());
    const card = within(cards()[0]);
    expect(card.getByText('node c001')).toBeInTheDocument();
    expect(card.getByText('rack r1')).toBeInTheDocument();
    expect(card.getByText('state OK')).toBeInTheDocument();
  });

  it('goes back to the columns when the window widens', () => {
    setWindowWidth(390);
    render(table({ phone: PHONE }));
    act(() => setWindowWidth(1920));
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText(/41 min/)).not.toBeInTheDocument();
    const first = screen.getAllByRole('row')[1];
    expect(within(first).getAllByRole('cell')[0]).toHaveTextContent(/^rack r1$/);
  });

  it('does not search the rows again when nothing changed', () => {
    setWindowWidth(390);
    const searchValue = vi.fn((n: Node) => n.rack);
    const props = {
      rows: nodes(3),
      columns: COLUMNS.map((c) => (c.key === 'rack' ? { ...c, searchValue } : c)),
      phone: PHONE,
      search: 'r',
    };
    const { rerender } = render(table(props));
    const read = searchValue.mock.calls.length;
    expect(read).toBeGreaterThan(0);
    rerender(table(props));
    expect(searchValue).toHaveBeenCalledTimes(read);
  });
});
