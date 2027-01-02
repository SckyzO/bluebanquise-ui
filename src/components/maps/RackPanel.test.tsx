import { nodeGridStateClass } from '@sckyzo/cosmos-react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../app/preferences';
import { PreferencesContext } from '../../app/preferencesContext';
import { RoleContext, roleValue, type Role } from '../../app/role';
import type { Host, HostDetail, Snapshot } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { unitsOf, type Unit } from '../../data/units';
import {
  makeAlert,
  makeBoard,
  makeHosts,
  makeSnapshot,
  maintenanceDetail,
  NOW,
} from '../../pages/operations/fixtures/ops';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { handTicked } from '../../test-ticks';
import { BatchRunner } from '../actions/BatchRunner';
import type { Layer } from '../mapLayers';
import { RackPanel } from './RackPanel';

const UTC = {
  preferences: { ...DEFAULT_PREFERENCES, times: 'utc' as const },
  setPreference: () => {},
  appearance: DEFAULT_APPEARANCE,
  setAppearance: () => {},
};

const inRack = (nodeset: string, over: Partial<Host> = {}) =>
  makeHosts(nodeset, { rack: 'r202', ...over });

const failing: Partial<Host> = {
  packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
  fed: 'error',
  failed: ['ssh_check_dmesg_errors'],
  latched: true,
};

const drained: Partial<Host> = {
  slurm: 'drain',
  slurmReason: 'IB link flapping [alice]',
  slurmReasonAt: NOW - 3_600_000,
};

const inMaintenance: Partial<Host> = {
  packs: { supervision: 'maintenance', operation: 'ok', slurm: 'ok' },
  fed: 'maintenance',
};

/** What a site gives of the maintenance of each host, once it is watched. */
const records = (hosts: readonly Host[], by: string, reason: string): [string, HostDetail][] =>
  hosts.map((h) => [h.name, maintenanceDetail(h, { by, reason, since: NOW - 3_600_000 })]);

const down = (hosts: readonly Host[]) =>
  hosts.map((h) => makeAlert({ name: 'NodeDown', host: h.name, severity: 'critical' }));

function Location() {
  const { pathname, search } = useLocation();
  return <p data-testid="location">{pathname + search}</p>;
}

function Opener({ unit, layer, onClose }: { unit: Unit; layer: Layer; onClose: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Tile</button>
      {open && (
        <RackPanel
          unit={unit}
          layer={layer}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** Opens the panel on the first rack or slice of `hosts`, from a button that has the focus. */
function open(
  hosts: Host[],
  {
    role = 'operator',
    layer = 'fed',
    over = {},
    details = [],
  }: {
    role?: Role;
    layer?: Layer;
    over?: Partial<Snapshot>;
    details?: [string, HostDetail][];
  } = {}
) {
  const ticked = handTicked(createSimulatorSource(createWorld(NOW)));
  const stop = vi.fn();
  const watchHosts = vi.fn<DataSource['watchHosts']>(() => stop);
  const read = new Map(details);
  const source: DataSource = {
    ...ticked.source,
    watchHosts,
    hostDetail: (name) => read.get(name) ?? ticked.source.hostDetail(name),
  };
  const { tick } = ticked;
  const snapshotOf = (next: Host[]) => makeSnapshot({ hosts: next, ...over });
  tick(() => snapshotOf(hosts));
  const onClose = vi.fn();
  render(
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, source.can, () => {})}>
        <PreferencesContext value={UTC}>
          <MemoryRouter>
            <BatchRunner>
              <Opener unit={unitsOf(hosts)[0]!} layer={layer} onClose={onClose} />
            </BatchRunner>
            <Location />
          </MemoryRouter>
        </PreferencesContext>
      </RoleContext>
    </DataSourceProvider>
  );
  const tile = screen.getByRole('button', { name: 'Tile' });
  act(() => tile.focus());
  fireEvent.click(tile);
  return {
    tile,
    onClose,
    watchHosts,
    stop,
    change: (next: Host[]) => act(() => tick(() => snapshotOf(next))),
  };
}

const panel = () => screen.getByRole('dialog', { name: /^(Rack |c\[)/ });
const nodes = () => within(within(panel()).getByRole('list', { name: 'Nodes' }));
const wrong = () => within(within(panel()).getByRole('region', { name: 'What is wrong' }));
const wrongLines = () =>
  wrong()
    .queryAllByRole('listitem')
    .map((li) => li.textContent);
const button = (name: string) => within(panel()).queryByRole('button', { name });

describe('RackPanel', () => {
  it('names the rack, its nodes, their number and their group', () => {
    open(inRack('c[0033-0064]'));
    expect(screen.getByRole('dialog', { name: 'Rack r202' })).toBeInTheDocument();
    expect(panel()).toHaveTextContent('c[0033-0064], 32 nodes, fn_compute');
  });

  it('names a slice by its names', () => {
    open(makeHosts('c[1313-1344]'));
    expect(screen.getByRole('dialog', { name: 'c[1313-1344]' })).toBeInTheDocument();
  });

  it('has a tile per node with its state, a link to its page', () => {
    open([...inRack('c0033', failing), ...inRack('c[0034-0064]')]);
    expect(nodes().getAllByRole('listitem')).toHaveLength(32);
    expect(nodes().getByRole('link', { name: 'c0033, Error' })).toHaveAttribute(
      'href',
      '/hosts/c0033'
    );
    expect(nodes().getByRole('link', { name: 'c0034, OK' })).toBeInTheDocument();
    expect(within(panel()).getByRole('img')).toHaveAccessibleName('OK 31, Error 1');
  });

  it('gives a viewer the tiles with no link', () => {
    open(inRack('c[0033-0034]', failing), { role: 'viewer' });
    expect(nodes().queryByRole('link')).not.toBeInTheDocument();
    expect(nodes().getAllByRole('listitem')[0]).toHaveTextContent('c0033, Error');
  });

  it('draws a gray disc while the layer waits', () => {
    const reads = makeSnapshot().reads;
    open(inRack('c[0033-0034]'), {
      layer: 'alerts',
      over: { reads: { ...reads, alerts: { asOf: null, failure: null } } },
    });
    const disc = nodes()
      .getByRole('link', { name: 'c0033, No data yet' })
      .querySelector('[aria-hidden] > span')!;
    expect(disc.className).toContain('rounded-full');
    expect(disc.className).toContain(nodeGridStateClass({ intent: 'neutral', fill: 'solid' }));
  });

  it('says the state is not there while the layer waits', () => {
    const reads = makeSnapshot().reads;
    open(inRack('c[0033-0034]'), {
      layer: 'sup',
      over: { reads: { ...reads, supervisionSummary: { asOf: null, failure: null } } },
    });
    expect(nodes().getByRole('link', { name: 'c0033, No data yet' })).toBeInTheDocument();
  });

  it('says what is wrong, a line per cause with how many of these nodes', () => {
    const hosts = makeHosts('c[1313-1344]');
    open(hosts, { over: { alerts: down(hosts) } });
    expect(wrongLines()).toEqual([expect.stringMatching(/Critical.*Node down, 32 nodes$/)]);
  });

  it('gives two lines to a rack with two causes', () => {
    const hosts = [
      ...inRack('c[0033-0034]'),
      ...inRack('c0035', failing),
      ...inRack('c[0036-0064]'),
    ];
    open(hosts, { over: { alerts: down(hosts.slice(0, 2)) } });
    expect(wrongLines()).toEqual([
      expect.stringMatching(/Node down, 2 nodes$/),
      expect.stringMatching(/Kernel errors \(dmesg\), 1 node$/),
    ]);
  });

  it('counts the nodes of this rack alone', () => {
    const here = inRack('c[0033-0034]');
    const there = makeHosts('c[0065-0067]', { rack: 'r203' });
    const hosts = [...here, ...there];
    open(hosts, { over: { alerts: down([here[0]!, ...there]) } });
    expect(wrongLines()).toEqual([expect.stringMatching(/, 1 node$/)]);
  });

  it('says when nothing is wrong', () => {
    open(inRack('c[0033-0064]'));
    expect(wrong().getByText('Nothing is wrong on these nodes.')).toBeInTheDocument();
  });

  it('does not say that nothing is wrong on no data', () => {
    const reads = makeSnapshot().reads;
    open(inRack('c[0033-0034]'), {
      over: { reads: { ...reads, alerts: { asOf: null, failure: null } } },
    });
    expect(wrong().queryByText('Nothing is wrong on these nodes.')).not.toBeInTheDocument();
    expect(wrong().getByText('No data yet from Alertmanager')).toBeInTheDocument();
  });

  it('gives a viewer the public words alone: no reason, no note, no name', () => {
    const hosts = [...inRack('c[0033-0034]', drained), ...inRack('c[0035-0064]')];
    const board = makeBoard({
      claims: [{ id: '1', hosts: ['c0033'], by: 'alice', since: NOW }],
      lastUpdates: {
        c0033: {
          id: '2',
          kind: 'note',
          hosts: ['c0033'],
          action: null,
          by: 'alice',
          at: NOW,
          text: 'swap the cable',
          outSince: null,
        },
      },
    });
    const serviced = inRack('c0035', inMaintenance);
    open([...hosts.slice(0, 2), ...serviced], {
      role: 'viewer',
      over: { board },
      details: records(serviced, 'bob', 'replace the fan'),
    });
    expect(wrongLines()).toEqual([
      expect.stringMatching(/Slurm: drained, 2 nodes$/),
      expect.stringMatching(/In maintenance, 1 node$/),
    ]);
    expect(panel().innerHTML).not.toMatch(/flapping|alice|cable|bob|fan/);
  });

  it('says each maintenance by its reason, as Now does', () => {
    const fan = inRack('c[0033-0034]', inMaintenance);
    const disk = inRack('c0035', inMaintenance);
    open([...fan, ...disk], {
      details: [...records(fan, 'bob', 'replace the fan'), ...records(disk, 'eve', 'new disk')],
    });
    expect(wrongLines()).toEqual([
      expect.stringMatching(/replace the fan, 2 nodes$/),
      expect.stringMatching(/new disk, 1 node$/),
    ]);
  });

  it('watches the maintenances and the errors of these nodes alone, until it closes', () => {
    const here = [
      ...inRack('c[0033-0034]', inMaintenance),
      ...inRack('c0035', failing),
      ...inRack('c0036'),
    ];
    const there = makeHosts('c0065', { rack: 'r203', ...inMaintenance });
    const { watchHosts, stop, change } = open([...here, ...there]);
    const asked = [
      [['c0033', 'c0034'], 'maintenance'],
      [['c0035'], 'error'],
    ];
    expect(watchHosts.mock.calls).toEqual(asked);
    change([...here, ...there]);
    expect(watchHosts.mock.calls).toEqual(asked);
    expect(stop).not.toHaveBeenCalled();
    fireEvent.click(button('Close drawer')!);
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('watches nothing for a rack with no maintenance nor error', () => {
    const there = makeHosts('c0065', { rack: 'r203', ...inMaintenance });
    const { watchHosts } = open([...inRack('c[0033-0034]'), ...there]);
    expect(watchHosts).not.toHaveBeenCalled();
  });

  it('gives a viewer the way to Hosts, and no foot', () => {
    open(inRack('c[0033-0064]'), { role: 'viewer' });
    expect(screen.getByRole('link', { name: 'Show these hosts' })).toBeInTheDocument();
    expect(button('Drain…')).not.toBeInTheDocument();
    expect(button('Start maintenance…')).not.toBeInTheDocument();
    // The line of the buttons, which an operator has.
    const foot = () => screen.getByRole('dialog').querySelector('.flex-nowrap');
    expect(foot()).toBeNull();
    cleanup();
    open(inRack('c[0033-0064]'));
    expect(foot()).not.toBeNull();
  });

  it('leads to the list of these nodes', () => {
    open(inRack('c[0033-0064]'));
    expect(screen.getByRole('link', { name: 'Show these hosts' })).toHaveAttribute(
      'href',
      `/hosts?nodes=${encodeURIComponent('c[0033-0064]')}`
    );
  });

  it.each(['Drain…', 'Start maintenance…'])(
    'opens the dialog of %s on the nodes of the rack, and gives the focus back',
    (label) => {
      open(inRack('c[0033-0064]'));
      const opener = button(label)!;
      act(() => opener.focus());
      fireEvent.click(opener);
      const dialog = screen
        .getAllByRole('dialog')
        .find((d) => !d.textContent.includes('What is wrong'))!;
      expect(dialog).toHaveTextContent('c[0033-0064]');
      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      expect(screen.getByRole('dialog', { name: 'Rack r202' })).toBeInTheDocument();
      expect(opener).toHaveFocus();
    }
  );

  it('disables an item that acts on none of the nodes, and says why', () => {
    open(inRack('c[0033-0034]', drained));
    expect(button('Drain…')).toBeDisabled();
    expect(button('Start maintenance…')).toBeEnabled();
    fireEvent.focus(button('Drain…')!.parentElement!);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Both are drained already.');
  });

  it.each([
    ['slurm', 'Drain…', 'Start maintenance…'],
    ['supervision', 'Start maintenance…', 'Drain…'],
  ] as const)('has no button of the %s pack where it is not installed', (pack, gone, kept) => {
    const sources = makeSnapshot().sources;
    open(inRack('c[0033-0034]'), {
      over: {
        sources: {
          ...sources,
          [pack]: { ...sources[pack], asOf: 0, failure: { kind: 'absent', message: '' } },
        },
      },
    });
    expect(button(gone)).not.toBeInTheDocument();
    expect(button(kept)).toBeInTheDocument();
  });

  it('says of a tile what the map counts, the error a maintenance hides too', () => {
    const hidden: Partial<Host> = { fed: 'maintenance', hiddenError: true };
    open(inRack('c0033', hidden));
    expect(
      nodes().getByRole('link', { name: 'c0033, Maintenance, error under maintenance' })
    ).toBeInTheDocument();
  });

  it('calls a node down where Slurm drains it and hears nothing from it', () => {
    open(inRack('c0033', { ...drained, notResponding: true }), { layer: 'slurm' });
    expect(nodes().getByRole('link', { name: 'c0033, Down' })).toBeInTheDocument();
  });

  it('gives the focus to the title when the button of the dialog is now disabled', () => {
    const { change } = open(inRack('c[0033-0034]'));
    const opener = button('Drain…')!;
    act(() => opener.focus());
    fireEvent.click(opener);
    change(inRack('c[0033-0034]', drained));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(button('Drain…')).toBeDisabled();
    expect(screen.getByRole('dialog').querySelector('h2')).toHaveFocus();
  });

  it.each(['click', 'Escape'])('closes on %s and gives the focus back to the tile', (how) => {
    const { tile, onClose } = open(inRack('c[0033-0064]'));
    if (how === 'click') fireEvent.click(button('Close drawer')!);
    else fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(tile).toHaveFocus();
  });

  it('shows a node that recovers', () => {
    const rest = inRack('c[0034-0064]');
    const { change } = open([...inRack('c0033', failing), ...rest]);
    change([...inRack('c0033'), ...rest]);
    expect(nodes().getByRole('link', { name: 'c0033, OK' })).toBeInTheDocument();
    expect(wrong().getByText('Nothing is wrong on these nodes.')).toBeInTheDocument();
  });

  it.each([
    ['rack', inRack('c[0033-0034]'), makeHosts('c[0033-0034]', { rack: 'r203' })],
    ['slice', makeHosts('c[1313-1314]'), makeHosts('c[001-002]')],
  ])('closes once the cluster no longer has the %s', (_, before, after) => {
    const { change, onClose } = open(before);
    expect(onClose).not.toHaveBeenCalled();
    change(after);
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
