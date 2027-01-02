import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createElement, useLayoutEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { keepChoice, OVERVIEW_CHOICE_KEYS } from '../../app/keptChoice';
import { RoleContext, roleValue, type Role } from '../../app/role';
import type { MapMode } from '../../components/maps/modes';
import { ConfigContext, DEFAULT_CONFIG, type Config } from '../../config';
import type { Alert, Host, InventoryHost, ReadState, Snapshot } from '../../data/model';
import type { DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { setWindowWidth } from '../../test-window';
import {
  HOUR,
  MINUTE,
  NOW,
  makeAlert,
  makeHost,
  makeHosts,
  makeSnapshot,
} from '../operations/fixtures/ops';
import { fakeSource, nowWrapper, storeSource } from '../operations/fixtures/source';
import { NeedsCard } from './NeedsCard';
import { NowDataProvider } from './nowData';
import { OverviewChoicesProvider, useOverviewChoices } from './overviewChoices';

// The seeded world at NOW, held there: only Date is faked, so the source finds no tick due.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  setWindowWidth(2560);
});
afterEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});

const seeded = (role: Role = 'operator') => {
  const source = createSimulatorSource(createWorld(NOW));
  source.director.setIdentity({ user: 'jdoe', role });
  return source;
};

function Address() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
const address = () => screen.getByRole('status').textContent;

const renderCard = (source: DataSource = seeded(), role: Role = 'operator') =>
  render(
    <OverviewChoicesProvider>
      <NowDataProvider>
        <NeedsCard mapMode="marks" />
        {createElement(Address)}
      </NowDataProvider>
    </OverviewChoicesProvider>,
    { wrapper: nowWrapper(source, role) }
  );
const renderOf = (over: Partial<Snapshot>, role?: Role) =>
  renderCard(fakeSource(makeSnapshot(over)).source, role);

/** `n` nodes, each with an alert of its own name: as many rows. */
function causes(n: number): { hosts: Host[]; alerts: Alert[] } {
  const hosts = n === 0 ? [] : makeHosts(`c[001-${String(n).padStart(3, '0')}]`);
  const alerts = hosts.map(({ name }, i) =>
    makeAlert({ name: `Alert${i}`, host: name, since: NOW - (n - i) * MINUTE })
  );
  return { hosts, alerts };
}

const table = () => screen.getByRole('table', { name: 'What needs someone' });
const headers = () =>
  within(table())
    .getAllByRole('columnheader')
    .map((th) => th.textContent);
const bodyRows = () => within(table()).getAllByRole('row').slice(1);
const rowOf = (text: string) => bodyRows().find((row) => row.textContent.includes(text))!;
/** The cell of a row under a header. */
const cell = (row: HTMLElement, header: string) =>
  within(row).getAllByRole('cell')[headers().indexOf(header)]!;
/** The cards that a phone shows in place of the rows. */
const cards = () =>
  within(screen.getByRole('list', { name: 'What needs someone' })).getAllByRole('listitem');

const COLUMNS = ['Stage', 'Nodes', 'Age', 'What', 'Who'];

describe('NeedsCard', () => {
  it.each([
    [2560, [...COLUMNS, 'Last update']],
    [1920, COLUMNS],
    [1440, [...COLUMNS, 'Last update']],
    [1280, COLUMNS],
  ])('at %i px has the columns %j', (px, expected) => {
    setWindowWidth(px);
    renderCard();
    expect(headers()).toEqual(expected);
  });

  it.each([
    [DEFAULT_CONFIG.maps.marksMax, ['c050', 'c[001-004]']],
    [100, ['c[001-004]', 'c050']],
  ])('with a mark per host up to %i, orders 101 hosts as %j', (marksMax, order) => {
    const hosts = [
      ...makeHosts('c[001-004]', { rack: 'r01', slurm: 'drain' }),
      ...makeHosts('c[005-101]', { rack: 'r02' }),
    ];
    const inventory = Array.from({ length: hosts.length }, () => ({}) as InventoryHost);
    const alerts = [makeAlert({ name: 'NodeDown', host: 'c050', severity: 'critical' })];
    const config = { ...DEFAULT_CONFIG, maps: { ...DEFAULT_CONFIG.maps, marksMax } };
    render(
      <ConfigContext value={{ config, warning: null }}>
        <OverviewChoicesProvider>
          <NowDataProvider>
            <NeedsCard mapMode="marks" />
          </NowDataProvider>
        </OverviewChoicesProvider>
      </ConfigContext>,
      { wrapper: nowWrapper(fakeSource(makeSnapshot({ hosts, inventory, alerts })).source) }
    );
    expect(bodyRows().map((row) => cell(row, 'Nodes').textContent)).toEqual([
      expect.stringContaining(order[0]!),
      expect.stringContaining(order[1]!),
    ]);
  });

  it('gives ten rows, how many more there are, and how many in all', () => {
    renderOf(causes(12));
    expect(bodyRows()).toHaveLength(10);
    expect(screen.getByRole('link', { name: '2 more in Operations' })).toHaveAttribute(
      'href',
      '/operations'
    );
    expect(screen.getByRole('link', { name: 'All 12 in Operations' })).toHaveAttribute(
      'href',
      '/operations'
    );
  });

  it('says of no more rows when ten are all there are', () => {
    renderOf(causes(10));
    expect(bodyRows()).toHaveLength(10);
    expect(screen.queryByText(/more in Operations/)).toBeNull();
    expect(screen.getByRole('link', { name: 'All 10 in Operations' })).toBeInTheDocument();
  });

  describe('while the maintenances are not read', () => {
    const inMaintenance = (n: number) =>
      makeHosts(`g[01-${String(n).padStart(2, '0')}]`, {
        packs: { supervision: 'maintenance' },
        fed: 'maintenance',
      });

    it('does not count the rows of Now, which may have one for each', () => {
      const { hosts, alerts } = causes(12);
      renderOf({ hosts: [...hosts, ...inMaintenance(2)], alerts });
      expect(bodyRows()).toHaveLength(10);
      expect(screen.getByRole('link', { name: 'Operations' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'More in Operations' })).toBeInTheDocument();
    });

    it('leads to all of them in Now', () => {
      renderOf({ hosts: inMaintenance(2) });
      fireEvent.click(rowOf('g[01-02]'));
      expect(address()).toBe('/operations?stage=maintenance');
    });

    it('counts and opens the one that is alone', () => {
      renderOf({ hosts: inMaintenance(1) });
      expect(screen.getByRole('link', { name: 'All 1 in Operations' })).toBeInTheDocument();
      fireEvent.click(rowOf('g01'));
      expect(address()).toBe('/operations?issue=g01');
    });
  });

  it('gives six cards on a phone', () => {
    setWindowWidth(390);
    renderOf(causes(12));
    expect(cards()).toHaveLength(6);
    expect(screen.getByRole('link', { name: '6 more in Operations' })).toBeInTheDocument();
  });

  it.each([2560, 390])('gives five at %i px when that is the choice', (px) => {
    setWindowWidth(px);
    keepChoice(OVERVIEW_CHOICE_KEYS.needsRows, '5', 'auto');
    renderOf(causes(12));
    expect(px === 390 ? cards() : bodyRows()).toHaveLength(5);
    expect(screen.getByRole('link', { name: '7 more in Operations' })).toBeInTheDocument();
  });

  describe('with as many rows as the window holds', () => {
    const ROW = 50;
    /** What is above the rows, the title of the page included, and the line of links under them. */
    const ABOVE = 400;
    const LINKS = 50;
    /** In two columns, what is under the list and the map. */
    const CHARTS = 300;
    let windowHeight: number;
    let mapHeight: number;
    /** Each number of rows that was measured, in order. */
    let measured: number[];

    const listed = () => document.querySelectorAll('tbody tr').length;
    /** The rows that the list keeps room for while it is measured. */
    const kept = () =>
      Number(
        document
          .querySelector<HTMLElement>('[style*="--rows"]')
          ?.style.getPropertyValue('--rows') ?? 0
      );
    const linksHeight = () => (document.querySelector('section ul') === null ? 0 : LINKS);
    const listBottom = () => ABOVE + Math.max(listed(), kept()) * ROW + linksHeight();
    const scroller = () => document.querySelector<HTMLElement>('[data-testid="page"]')!;

    beforeEach(() => {
      windowHeight = 1100;
      mapHeight = 0;
      measured = [];
      // jsdom lays nothing out: the page is the element that scrolls.
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => windowHeight);
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => {
        measured.push(listed());
        return Math.max(listBottom(), ABOVE + mapHeight) + CHARTS;
      });
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element
      ) {
        const isList = this.tagName === 'SECTION';
        if (isList) measured.push(listed());
        return new DOMRect(
          0,
          isList ? -scroller().scrollTop : 0,
          1000,
          isList ? listBottom() : windowHeight
        );
      });
    });
    afterEach(() => vi.restoreAllMocks());

    const openPage = (source: DataSource, role: Role = 'operator', beside?: ReactNode) =>
      render(
        <div style={{ overflowY: 'auto' }} data-testid="page">
          <OverviewChoicesProvider>
            <NowDataProvider>
              <WithMap />
              {beside}
            </NowDataProvider>
            {createElement(Rows)}
          </OverviewChoicesProvider>
        </div>,
        { wrapper: nowWrapper(source, role) }
      );
    /** The card, and the view of the map beside it, which a click changes. */
    function WithMap() {
      const [mapMode, setMapMode] = useState<MapMode>('marks');
      return (
        <>
          <NeedsCard mapMode={mapMode} />
          <button type="button" onClick={() => setMapMode('racks')}>
            Racks
          </button>
        </>
      );
    }
    /** Picks a number of rows, as the Display button does. */
    function Rows() {
      const { set } = useOverviewChoices();
      return ([5, 10, 'auto'] as const).map((n) => (
        <button key={n} type="button" onClick={() => set({ needsRows: n })}>
          {`Rows ${n}`}
        </button>
      ));
    }
    const open = (n = 12) => openPage(fakeSource(makeSnapshot(causes(n))).source);
    const resize = (height: number) => {
      windowHeight = height;
      window.innerHeight = height;
      fireEvent(window, new Event('resize'));
    };

    it.each([
      [1250, 10],
      [1249, 9],
      [1100, 7],
      [1000, 5],
      // It does not fit, with 5 rows either.
      [700, 5],
    ])('in a window of %i px has %i rows', (height, rows) => {
      windowHeight = height;
      open();
      expect(bodyRows()).toHaveLength(rows);
      expect(
        screen.getByRole('link', { name: `${12 - rows} more in Operations` })
      ).toBeInTheDocument();
    });

    it('has the most rows of the height that the map gives, when the page cannot fit', () => {
      mapHeight = 430;
      open();
      // The map ends at 830 px, and the list at 800 with 7 rows, at 850 with 8.
      expect(bodyRows()).toHaveLength(7);
    });

    it.each([
      [1440, 800, 7],
      [1440, 1000, 10],
      [1440, 600, 5],
    ])('in one column of %i by %i px ends in the window, with %i rows', (px, height, rows) => {
      setWindowWidth(px);
      windowHeight = height;
      open();
      expect(bodyRows()).toHaveLength(rows);
    });

    it('keeps the six cards of a phone, whatever its height', () => {
      setWindowWidth(390);
      windowHeight = 500;
      open();
      expect(cards()).toHaveLength(6);
    });

    it('follows the window when its size changes', () => {
      open();
      resize(1200);
      expect(bodyRows()).toHaveLength(9);
      resize(1050);
      expect(bodyRows()).toHaveLength(6);
    });

    it('takes the number chosen, then follows the window again', () => {
      open();
      fireEvent.click(screen.getByRole('button', { name: 'Rows 10' }));
      expect(bodyRows()).toHaveLength(10);
      windowHeight = 1200;
      fireEvent.click(screen.getByRole('button', { name: 'Rows auto' }));
      expect(bodyRows()).toHaveLength(9);
    });

    it('ends in the window in one column, on a page already scrolled', () => {
      setWindowWidth(1440);
      windowHeight = 1000;
      open();
      scroller().scrollTop = 200;
      resize(800);
      expect(bodyRows()).toHaveLength(7);
    });

    it.each([0, 3])('with %i rows at first, keeps room for the ones to come', (n) => {
      const { source, publish } = fakeSource(makeSnapshot(causes(n)));
      openPage(source);
      const before = measured.length;
      act(() => publish(makeSnapshot(causes(12))));
      expect(bodyRows()).toHaveLength(7);
      act(() => publish(makeSnapshot(causes(3))));
      expect(bodyRows()).toHaveLength(3);
      expect(measured).toHaveLength(before);
      expect(kept()).toBe(0);
    });

    it('settles again for the view of the map that the reader picks', () => {
      mapHeight = 430;
      open();
      expect(bodyRows()).toHaveLength(7);
      mapHeight = 530;
      fireEvent.click(screen.getByRole('button', { name: 'Racks' }));
      expect(bodyRows()).toHaveLength(9);
    });

    it('settles again when the map or the lines of widgets change', () => {
      mapHeight = 430;
      const page = (over: Partial<Config['overview']>) => (
        <ConfigContext
          value={{
            config: { ...DEFAULT_CONFIG, overview: { ...DEFAULT_CONFIG.overview, ...over } },
            warning: null,
          }}
        >
          <div style={{ overflowY: 'auto' }} data-testid="page">
            <OverviewChoicesProvider>
              <NowDataProvider>
                <NeedsCard mapMode="marks" />
              </NowDataProvider>
            </OverviewChoicesProvider>
          </div>
        </ConfigContext>
      );
      const { rerender } = render(page({}), {
        wrapper: nowWrapper(fakeSource(makeSnapshot(causes(12))).source),
      });
      expect(bodyRows()).toHaveLength(7);
      // Without the map, only the list sets the height of its line.
      mapHeight = 0;
      windowHeight = 1150;
      rerender(page({ map: false }));
      expect(bodyRows()).toHaveLength(8);
      windowHeight = 1250;
      rerender(page({ map: false, widgets: [] }));
      expect(bodyRows()).toHaveLength(10);
    });

    it('settles again for another role, which may not have every line of widgets', () => {
      const source = fakeSource(makeSnapshot(causes(12))).source;
      const page = (role: Role) => (
        <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, () => {})}>
          <div style={{ overflowY: 'auto' }} data-testid="page">
            <OverviewChoicesProvider>
              <NowDataProvider>
                <NeedsCard mapMode="marks" />
              </NowDataProvider>
            </OverviewChoicesProvider>
          </div>
        </RoleContext>
      );
      const { rerender } = render(page('operator'), { wrapper: nowWrapper(source) });
      expect(bodyRows()).toHaveLength(7);
      // "What happened" goes: as much room as a higher window gives.
      windowHeight = 1250;
      rerender(page('viewer'));
      expect(bodyRows()).toHaveLength(10);
      windowHeight = 1100;
      rerender(page('operator'));
      expect(bodyRows()).toHaveLength(7);
    });

    it('waits for what sets its own height once it is on the page, as the map in Dots', () => {
      windowHeight = 1250;
      mapHeight = 2000;
      function Dots() {
        const [, setWidth] = useState(0);
        useLayoutEffect(() => {
          const draw = () => {
            mapHeight = 0;
            setWidth(1);
          };
          draw();
        }, []);
        return null;
      }
      openPage(fakeSource(makeSnapshot(causes(12))).source, 'operator', <Dots />);
      expect(bodyRows()).toHaveLength(10);
    });

    describe('while the first data comes', () => {
      const NONE: ReadState = { asOf: null, failure: null };
      const SILENT: ReadState = {
        asOf: null,
        failure: { kind: 'down', message: '', since: NOW, count: 2, refusedLogin: false },
      };
      const withReads = (n: number, reads: Partial<Snapshot['reads']>) => {
        const s = makeSnapshot(causes(n));
        return { ...s, reads: { ...s.reads, ...reads } };
      };

      it('measures again once, when it is there', () => {
        const { source, publish } = fakeSource(withReads(0, { alerts: NONE }));
        openPage(source);
        // What has come since is higher: the tiles, and the banner of an outage.
        windowHeight = 1050;
        act(() => publish(makeSnapshot(causes(12))));
        expect(bodyRows()).toHaveLength(6);
        windowHeight = 1100;
        act(() => publish(makeSnapshot(causes(11))));
        expect(bodyRows()).toHaveLength(6);
      });

      it('does it for a viewer too, who does not read the lists of the packs', () => {
        const lists = { supervisionHosts: NONE, slurmHosts: NONE };
        const { source, publish } = fakeSource(withReads(0, { ...lists, alerts: NONE }));
        openPage(source, 'viewer');
        windowHeight = 1050;
        act(() => publish(withReads(12, lists)));
        expect(bodyRows()).toHaveLength(6);
      });

      it('measures once more when a source that was silent at first answers', () => {
        const silent = { supervisionSummary: SILENT, supervisionHosts: NONE };
        const { source, publish } = fakeSource(withReads(12, silent));
        openPage(source);
        expect(bodyRows()).toHaveLength(7);
        windowHeight = 1050;
        // Its summary first: the page is not full yet.
        act(() => publish(withReads(12, { supervisionHosts: NONE })));
        expect(bodyRows()).toHaveLength(7);
        act(() => publish(makeSnapshot(causes(12))));
        expect(bodyRows()).toHaveLength(6);
        // Another outage changes nothing.
        windowHeight = 1100;
        act(() => publish(withReads(12, { supervisionSummary: SILENT })));
        act(() => publish(makeSnapshot(causes(12))));
        expect(bodyRows()).toHaveLength(6);
      });
    });

    it.each(['data-text-size', 'data-density', 'data-font'])(
      'measures again when Customize changes %s',
      async (attribute) => {
        open();
        onTestFinished(() => document.documentElement.removeAttribute(attribute));
        windowHeight = 1050;
        await act(async () => document.documentElement.setAttribute(attribute, 'x'));
        expect(bodyRows()).toHaveLength(6);
      }
    );

    it('measures again once the sidebar has folded, and not at each step of it', () => {
      vi.useFakeTimers();
      onTestFinished(() => void vi.useRealTimers());
      let width = 2000;
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => width);
      const observers: (() => void)[] = [];
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            observers.push(callback);
          }
          observe() {}
          unobserve() {}
          disconnect() {}
        }
      );
      onTestFinished(() => void vi.unstubAllGlobals());
      const step = (px: number) => {
        width = px;
        act(() => observers.forEach((observer) => observer()));
        act(() => vi.advanceTimersByTime(16));
      };
      open();
      step(2000);
      act(() => vi.advanceTimersByTime(1000));
      windowHeight = 1050;
      for (const px of [2050, 2100, 2190]) step(px);
      expect(bodyRows()).toHaveLength(7);
      act(() => vi.advanceTimersByTime(1000));
      expect(bodyRows()).toHaveLength(6);
    });

    describe('with fonts that come late', () => {
      let come: () => void;
      const fonts = { status: 'loading', ready: Promise.resolve() };
      const load = () => {
        fonts.status = 'loading';
        fonts.ready = new Promise<void>((resolve) => (come = resolve));
      };
      const loaded = () =>
        act(async () => {
          fonts.status = 'loaded';
          come();
          await fonts.ready;
        });
      beforeEach(() => {
        load();
        Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
      });
      afterEach(() => void Reflect.deleteProperty(document, 'fonts'));

      it('measures again when they are there', async () => {
        open();
        expect(bodyRows()).toHaveLength(7);
        // Their lines are higher.
        windowHeight = 1050;
        await loaded();
        expect(bodyRows()).toHaveLength(6);
      });

      it('does it again for a font that only the first rows ask for', async () => {
        const first = makeSnapshot(causes(0));
        const { source, publish } = fakeSource({
          ...first,
          reads: { ...first.reads, alerts: { asOf: null, failure: null } },
        });
        openPage(source);
        await loaded();
        load();
        act(() => publish(makeSnapshot(causes(12))));
        expect(bodyRows()).toHaveLength(7);
        windowHeight = 1050;
        await loaded();
        expect(bodyRows()).toHaveLength(6);
      });
    });
  });

  it('says a row in the two lines of its card on a phone', () => {
    setWindowWidth(390);
    renderCard();
    expect(cards()[0]).toHaveTextContent(
      /^Error\s*BMC answers \(bmc\)\s*Detected · c330 · 2 h 12 · unassigned/
    );
  });

  it('counts a long set, a link to its nodes, on one line', () => {
    // Every other node, so that the set does not fold: 29 nodes in each of two racks.
    const hosts = [
      ...makeHosts('c[001-100]', { rack: 'r01' }),
      ...makeHosts('c[101-200]', { rack: 'r02' }),
    ];
    const down = hosts.filter((_, i) => i % 100 < 58 && i % 2 === 0).map((h) => h.name);
    const alerts = down.map((host) => makeAlert({ name: 'NodeHighLoad', host }));
    renderOf({ hosts, alerts });
    const nodes = cell(rowOf('NodeHighLoad'), 'Nodes');
    expect(nodes).toHaveTextContent('58 nodes in 2 racks');
    const link = within(nodes).getByRole('link', { name: '58 nodes' });
    expect(link.getAttribute('href')).toMatch(/^\/hosts\?nodes=c%5B001%2C003/);
    expect(link.closest('.truncate')).not.toBeNull();
  });

  it('opens the issue of a row in Operations on a click', () => {
    renderCard();
    fireEvent.click(rowOf('c330'));
    expect(address()).toBe('/operations?issue=c330');
  });

  it('opens it on Enter too', () => {
    renderCard();
    fireEvent.keyDown(rowOf('c330'), { key: 'Enter' });
    expect(address()).toBe('/operations?issue=c330');
  });

  it("goes to the nodes' own page from their link, and nowhere else", () => {
    renderCard();
    fireEvent.click(within(rowOf('c330')).getByRole('link', { name: 'c330' }));
    expect(address()).toBe('/hosts/c330');
  });

  it("goes to the list of Hosts for a viewer, who has no host's page", () => {
    renderCard(seeded('viewer'), 'viewer');
    // One node leads a viewer nowhere, a set to its list.
    expect(within(rowOf('c330')).queryByRole('link')).toBeNull();
    fireEvent.click(within(rowOf('c[211-212]')).getByRole('link', { name: 'c[211-212]' }));
    expect(address()).toBe('/hosts?nodes=c%5B211-212%5D');
  });

  it('has nothing to sort, and no button in a row', () => {
    renderCard();
    expect(within(table()).queryAllByRole('button')).toEqual([]);
  });

  it('cuts a long cause on its line, whole in its title', () => {
    const reason = 'x'.repeat(173);
    const host = makeHost('c001', {
      slurm: 'drain',
      slurmReason: `[jdoe] ${reason}`,
      slurmReasonAt: NOW - HOUR,
    });
    renderOf({ hosts: [host] });
    const title = screen.getByTitle(`Slurm: drained, ${reason}`);
    expect(title).toHaveClass('truncate');
    expect(title.closest('td')).toBe(cell(rowOf('c001'), 'What'));
  });

  it('gives a viewer no reason', () => {
    const { container } = renderCard(seeded('viewer'), 'viewer');
    expect(cell(rowOf('c098'), 'What')).toHaveTextContent(/Slurm: drained$/);
    expect(container.innerHTML).not.toContain('IB link flapping');
    expect(container.innerHTML).not.toContain('rack r02 firmware');
  });

  it('says unassigned only once the store has answered', () => {
    const { unmount } = renderCard();
    expect(cell(rowOf('c330'), 'Who')).toHaveTextContent('unassigned');
    unmount();
    renderCard(storeSource(seeded()));
    expect(bodyRows().length).toBeGreaterThan(0);
    expect(screen.queryByText('unassigned')).toBeNull();
  });

  describe('with no row', () => {
    const never: ReadState = { asOf: null, failure: null };

    it('says that nothing needs anyone', () => {
      renderOf({ hosts: [makeHost('c001')] });
      expect(screen.getByText('Nothing needs anyone')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Operations' })).toBeInTheDocument();
    });

    it('names a source that is old instead', () => {
      const { sources } = makeSnapshot();
      const slurm = { ...sources.slurm, asOf: NOW - 10 * MINUTE };
      renderOf({ hosts: [makeHost('c001')], sources: { ...sources, slurm } });
      expect(screen.getByText('Slurm has no fresh data since 08:50 UTC')).toBeInTheDocument();
      expect(screen.queryByText('Nothing needs anyone')).toBeNull();
    });

    it('names the host list before any answer, and Supervision when it alone is missing', () => {
      const { reads, sources } = makeSnapshot();
      const { source, publish } = fakeSource(
        makeSnapshot({ reads: { ...reads, inventory: never, supervisionSummary: never } })
      );
      renderCard(source);
      expect(screen.getByText('No data yet from the host list')).toBeInTheDocument();
      act(() =>
        publish(
          makeSnapshot({
            hosts: [makeHost('c001')],
            reads: { ...reads, supervisionSummary: never },
            sources: { ...sources, supervision: { ...sources.supervision, asOf: 0 } },
          })
        )
      );
      expect(screen.getByText('No data yet from Supervision')).toBeInTheDocument();
      expect(screen.queryByText('Nothing needs anyone')).toBeNull();
    });
  });

  it('has the links under the list, each with why it is old', () => {
    const { source, publish } = fakeSource(seeded().getSnapshot());
    renderCard(source);
    const names = [
      '9 alerts fire, 1 of them about no host',
      '3 nodes in an unknown state: c[301-303]',
      'Next plan: Sat 08:00 UTC, rack r02 firmware (32 nodes)',
    ];
    for (const name of names) expect(screen.getByRole('link', { name })).toBeInTheDocument();
    const first = source.getSnapshot();
    const failure = {
      kind: 'refused',
      message: 'Forbidden',
      since: NOW,
      count: 3,
      refusedLogin: false,
    } as const;
    act(() => publish({ ...first, reads: { ...first.reads, alerts: { asOf: NOW, failure } } }));
    expect(screen.getByRole('link', { name: names[0] }).closest('li')).toHaveTextContent(
      'Could not refresh: Your account cannot read Alertmanager.'
    );
  });
});
