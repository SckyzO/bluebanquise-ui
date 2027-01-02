import { Button } from '@sckyzo/cosmos-react';
import {
  act as reactAct,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { RefreshCw } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../../app/role';
import { CAN_NOTHING } from '../../data/fixtures/can';
import type { Host } from '../../data/model';
import type { Can } from '../../data/source';
import { setWindowWidth } from '../../test-window';
import { PROBE_TOOLTIP } from '../actionAsks';
import { dialogSource, jobOf } from './fixtures/dialog';
import { ADMIN_ONLY, NO_NODE_CHECKED, OPERATOR_NEEDED } from './guards';
import type { MenuItem } from './menuItems';
import { NodeMenus } from './NodeMenus';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}));

afterEach(() => vi.clearAllMocks());

/** The menus on `pick`'s hosts of the seeded cluster, with `onOpen` spied on. */
function mount(
  pick: (byName: (name: string) => Host) => Host[],
  role: Role = 'operator',
  probeVariant?: 'primary' | 'secondary',
  can?: Can,
  isInFoot = false
) {
  const harness = dialogSource(undefined, can);
  const { hosts } = harness.source.getSnapshot();
  const byName = (name: string) => hosts.find((h) => h.name === name)!;
  const onOpen = vi.fn<(item: MenuItem, returnFocus: { current: HTMLElement | null }) => void>();
  render(
    harness.wrap(
      <>
        <h1>Nodes</h1>
        <NodeMenus
          hosts={pick(byName)}
          onOpen={onOpen}
          probeVariant={probeVariant}
          isInFoot={isInFoot}
        />
      </>,
      role
    )
  );
  return { ...harness, onOpen };
}

const openActions = () => {
  fireEvent.click(screen.getByRole('button', { name: /^Actions/ }));
  return within(screen.getByRole('menu', { name: 'Host actions' }));
};
const openPower = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Power' }));
  return within(screen.getByRole('menu', { name: 'Power actions' }));
};
/** The items of a menu are named in this order; a dotted one says "to handle" after its name. */
function expectItems(menu: ReturnType<typeof openActions>, names: string[]) {
  const items = menu.getAllByRole('menuitem');
  expect(items).toHaveLength(names.length);
  items.forEach((el, i) =>
    expect(el).toHaveAccessibleName(new RegExp(`^${names[i]}(to handle)?$`))
  );
}

/** The classes Cosmos gives a `Button` of `variant` with Probe now's icon. */
function buttonClass(variant: 'primary' | 'secondary') {
  const { getByRole, unmount } = render(
    <Button variant={variant} icon={RefreshCw}>
      Reference
    </Button>
  );
  const className = getByRole('button', { name: 'Reference' }).className;
  unmount();
  return className;
}

describe('NodeMenus', () => {
  it('Probe now is primary, as on the host page; the issue panel asks for it secondary', () => {
    mount((host) => [host('c017')]);
    expect(screen.getByRole('button', { name: 'Probe now' }).className).toBe(
      buttonClass('primary')
    );
    cleanup();
    mount((host) => [host('c017'), host('c018')], 'operator', 'secondary');
    expect(screen.getByRole('button', { name: 'Probe now' }).className).toBe(
      buttonClass('secondary')
    );
  });

  it("on c017, the same items, dots and N as the host page's menu", () => {
    const { onOpen, packs } = mount((host) => [host('c017')]);
    // The host page's three controls, each with its tooltip.
    expect(screen.getByRole('button', { name: 'Probe now' })).toHaveAccessibleDescription(
      PROBE_TOOLTIP
    );
    expect(screen.getByRole('button', { name: 'Power' })).toHaveAccessibleDescription(
      'Operation runs bluebanquise-power through the BMC. Off and reset kill the running jobs.'
    );
    const trigger = screen.getByRole('button', { name: 'Actions, 2 to handle' });
    expect(trigger).toHaveAccessibleDescription(
      'Alertmanager, Supervision, Slurm and inventory actions on this host. 2 to handle: their items carry a dot.'
    );
    expect(within(trigger).getByText('2')).toBeInTheDocument();

    // c017 is latched and drained: Alertmanager, Supervision, then Slurm with Resume, a dot on
    // each to handle.
    const menu = openActions();
    expect(menu.getAllByRole('group')).toHaveLength(3);
    expect(menu.getByRole('group', { name: 'Alertmanager' })).toBeInTheDocument();
    expect(menu.getByRole('group', { name: 'Supervision' })).toBeInTheDocument();
    expect(menu.getByRole('group', { name: 'Slurm' })).toBeInTheDocument();
    for (const name of ['Alertmanager', 'Supervision', 'Slurm']) {
      expect(
        menu.getByText(name, { exact: true }).parentElement?.querySelector('svg')
      ).not.toBeNull();
    }
    expect(menu.getAllByRole('separator')).toHaveLength(2);
    expectItems(menu, [
      'Silence…',
      'Expire silence…',
      'Acknowledge error…',
      'Start maintenance…',
      'Add note…',
      'Resume…',
    ]);
    expect(menu.getAllByRole('img', { name: 'to handle' })).toHaveLength(2);
    expect(menu.getByRole('menuitem', { name: /^Acknowledge error….*to handle/ })).toBeEnabled();
    const resume = menu.getByRole('menuitem', { name: /^Resume….*to handle/ });
    expect(resume).toHaveAccessibleDescription('The node takes jobs again.');

    // Resume now asks a reason: the item hands itself over, with the trigger to give the focus to.
    fireEvent.click(resume);
    expect(onOpen).toHaveBeenCalledOnce();
    const [item, returnFocus] = onOpen.mock.calls[0]!;
    expect(item).toMatchObject({ key: 'resume', hosts: ['c017'], disabled: null, dot: true });
    expect(returnFocus.current).toBe(screen.getByRole('button', { name: /^Actions/ }));

    // Power: on, off and reset through the BMC, then the next boot device, each with its "…".
    const power = openPower();
    expect(
      power.getByRole('group', { name: 'Through bluebanquise-power (BMC)' })
    ).toBeInTheDocument();
    expect(power.getByRole('group', { name: 'Next boot device' })).toBeInTheDocument();
    expectItems(power, [
      'Power on…',
      'Power off…',
      'Power reset…',
      'Network \\(PXE\\)…',
      'Disk…',
      'BIOS setup…',
    ]);
    const on = power.getByRole('menuitem', { name: 'Power on…' });
    expect(on).toBeDisabled();
    expect(on).toHaveAccessibleDescription('Already on.');
    fireEvent.click(power.getByRole('menuitem', { name: 'Network (PXE)…' }));
    expect(onOpen).toHaveBeenLastCalledWith(
      expect.objectContaining({ key: 'bootPxe', hosts: ['c017'] }),
      expect.anything()
    );
    expect(onOpen.mock.lastCall![1].current).toBe(screen.getByRole('button', { name: 'Power' }));
    // Nothing went to a pack: the dialog sends.
    expect(packs.resume).not.toHaveBeenCalled();
    expect(packs.power).not.toHaveBeenCalled();
  });

  it('on four nodes, each item says its count or why it is disabled', () => {
    // c301 in production; c302 latched and drained; c303 off and down; c304 an I/O node.
    const four = (host: (name: string) => Host): Host[] => {
      const base = host('c001');
      return [
        { ...base, name: 'c301' },
        {
          ...base,
          name: 'c302',
          latched: true,
          slurm: 'drain',
          packs: { ...base.packs, supervision: 'error', slurm: 'maintenance' },
        },
        {
          ...base,
          name: 'c303',
          power: 'off',
          slurm: 'down',
          packs: { ...base.packs, slurm: 'error' },
        },
        {
          ...base,
          name: 'c304',
          slurm: null,
          packs: { supervision: base.packs.supervision!, operation: base.packs.operation! },
        },
      ];
    };
    mount(four, 'admin');
    const trigger = screen.getByRole('button', { name: 'Actions, 2 to handle' });
    expect(trigger).toHaveAccessibleDescription(
      'Alertmanager, Supervision and Slurm actions on these 4 nodes. 2 to handle: their items carry a dot.'
    );
    expect(screen.getByRole('button', { name: 'Probe now' })).toHaveAccessibleDescription(
      'Runs the probes of these 4 nodes now, outside the regular loop.'
    );

    const menu = openActions();
    const item = (name: RegExp) => menu.getByRole('menuitem', { name });
    // An item on all four says what it does.
    expect(item(/^Add note…/)).toHaveAccessibleDescription('A note for the team, kept by BBUI.');
    expect(item(/^Start maintenance…/)).toHaveAccessibleDescription(
      'The probe loop skips these nodes: no event and no action until it ends.'
    );
    // An item that leaves nodes out says on how many it acts.
    expect(item(/^Drain…/)).toHaveAccessibleDescription(
      'Running jobs finish, no new job starts. On 2 of the 4.'
    );
    // In the plural on the nodes it acts on, in the singular on one.
    expect(item(/^Resume…/)).toHaveAccessibleDescription(
      'These nodes take jobs again. On 2 of the 4.'
    );
    expect(item(/^Acknowledge error…/)).toHaveAccessibleDescription(
      'Clears the latched error. If the problem is still there, the next pass writes a new one. On 1 of the 4.'
    );
    expect(item(/^Take out of production…/)).toHaveAccessibleDescription(
      'Drains it in Slurm, then starts maintenance. Asks a reason first. On 1 of the 4.'
    );
    // An item that acts on none is disabled, and says why.
    const end = item(/^End maintenance…/);
    expect(end).toBeDisabled();
    expect(end).toHaveAccessibleDescription('None of them is in maintenance.');
    // No inventory on a set.
    expect(menu.queryByRole('group', { name: 'Inventory' })).toBeNull();

    const power = openPower();
    expect(power.getByRole('menuitem', { name: 'Power on…' })).toHaveAccessibleDescription(
      'Powers the node on through its BMC. On 1 of the 4.'
    );
    expect(power.getByRole('menuitem', { name: 'Network (PXE)…' })).toHaveAccessibleDescription(
      'Reinstalls these nodes at their next boot.'
    );
  });

  it("the host page's menu has the Alertmanager group, and its N does not change", () => {
    // c017 has no silence: Silence… is there, Expire silence… says why it is not.
    const { onOpen } = mount((host) => [host('c017')]);
    expect(screen.getByRole('button', { name: 'Actions, 2 to handle' })).toBeInTheDocument();
    const group = within(openActions().getByRole('group', { name: 'Alertmanager' }));
    expectItems(group as ReturnType<typeof openActions>, ['Silence…', 'Expire silence…']);
    const silence = group.getByRole('menuitem', { name: 'Silence…' });
    expect(silence).toBeEnabled();
    expect(silence).toHaveAccessibleDescription(
      'Mutes an alert, or every alert, for a while or until the maintenance ends.'
    );
    const expire = group.getByRole('menuitem', { name: 'Expire silence…' });
    expect(expire).toBeDisabled();
    expect(expire).toHaveAccessibleDescription('No silence on this node.');
    // Neither carries a dot.
    expect(group.queryByRole('img', { name: 'to handle' })).toBeNull();
    fireEvent.click(silence);
    expect(onOpen).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ key: 'silence', hosts: ['c017'], disabled: null }),
      expect.anything()
    );
  });

  it("reads the snapshot's silences: svc4's seeded one can be expired", () => {
    mount((host) => [host('svc4')]);
    const expire = openActions().getByRole('menuitem', { name: 'Expire silence…' });
    expect(expire).toBeEnabled();
    expect(expire).toHaveAccessibleDescription(
      'Ends the silences on it: their alerts notify again.'
    );
  });

  it('on two nodes, the power changes are disabled for an operator, and Next boot is not', () => {
    mount((host) => [host('c001'), host('c002')]);
    const power = openPower();
    for (const name of ['Power on…', 'Power off…', 'Power reset…']) {
      const el = power.getByRole('menuitem', { name });
      expect(el).toBeDisabled();
      expect(el).toHaveAccessibleDescription(ADMIN_ONLY);
    }
    expect(power.getByRole('menuitem', { name: 'Network (PXE)…' })).toBeEnabled();
  });

  it("keeps a trigger's tooltip shut when the focus only passes through it, as a dialog opens", () => {
    vi.useFakeTimers();
    try {
      mount((host) => [host('c017')]);
      const tooltipOf = (trigger: HTMLElement) =>
        document.getElementById(trigger.getAttribute('aria-describedby')!)!;
      const field = document.createElement('input');
      document.body.append(field);
      for (const trigger of [
        screen.getByRole('button', { name: 'Power' }),
        screen.getByRole('button', { name: /^Actions/ }),
      ]) {
        // The menu gives the focus back to its trigger as the dialog takes it, in the same task.
        reactAct(() => {
          trigger.focus();
          field.focus();
        });
        reactAct(() => void vi.runAllTimers());
        expect(tooltipOf(trigger)).toHaveClass('opacity-0');
        // A real visit still opens it.
        reactAct(() => trigger.focus());
        reactAct(() => void vi.runAllTimers());
        expect(tooltipOf(trigger)).toHaveClass('opacity-100');
        reactAct(() => field.focus());
      }
      field.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a viewer gets Probe now disabled with its reason, as every item, its wrapper a tab stop', () => {
    const { packs } = mount((host) => [host('c017')], 'viewer');
    const probe = screen.getByRole('button', { name: 'Probe now' });
    expect(probe).toBeDisabled();
    // A disabled button takes no focus: its wrapper does, and the tooltip describes it.
    const wrapper = probe.parentElement!;
    expect(wrapper).toHaveAttribute('tabindex', '0');
    expect(wrapper).toHaveAccessibleDescription(OPERATOR_NEEDED);
    reactAct(() => wrapper.focus());
    expect(wrapper).toHaveFocus();
    fireEvent.click(probe);
    expect(packs.probe).not.toHaveBeenCalled();
    const resume = openActions().getByRole('menuitem', { name: /^Resume…/ });
    expect(resume).toBeDisabled();
    expect(resume).toHaveAccessibleDescription(OPERATOR_NEEDED);
  });

  it('with no node checked, Probe now and both menus are disabled with "Check a node to act on it."', () => {
    const { packs } = mount(() => []);
    const controls = [
      screen.getByRole('button', { name: 'Probe now' }),
      screen.getByRole('button', { name: 'Power' }),
      screen.getByRole('button', { name: 'Actions' }),
    ];
    for (const control of controls) {
      expect(control).toBeDisabled();
      expect(control.parentElement).toHaveAttribute('tabindex', '0');
      expect(control.parentElement).toHaveAccessibleDescription(NO_NODE_CHECKED);
      fireEvent.click(control);
    }
    expect(screen.queryByRole('menu')).toBeNull();
    expect(packs.probe).not.toHaveBeenCalled();
  });

  it.each([
    [['c017'], 'Writes in the journal of this host.'],
    [['c017', 'c018'], 'Writes in the journal of these 2 nodes.'],
  ])(
    'says of %s that Actions writes in the journal when the source has no action',
    (names, said) => {
      mount((host) => names.map(host), 'operator', undefined, CAN_NOTHING);
      expect(screen.getByRole('button')).toHaveAccessibleName('Actions');
      expect(screen.getByRole('button')).toHaveAccessibleDescription(said);
    }
  );

  it('keeps the Actions menu alone on a source with the silences and no action, disabled with no node', () => {
    const can = { ...CAN_NOTHING, silences: true };
    mount((host) => [host('c017')], 'operator', undefined, can);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expectItems(openActions(), ['Silence…', 'Expire silence…', 'Add note…']);
    cleanup();
    mount(() => [], 'operator', undefined, can);
    expect(screen.getAllByRole('button')).toEqual([
      screen.getByRole('button', { name: 'Actions' }),
    ]);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('Probe now sends at once, with no dialog, and reads Probing… while its job runs', () => {
    const { onOpen, packs, publish } = mount((host) => [host('c017')]);
    const probe = screen.getByRole('button', { name: 'Probe now' });
    reactAct(() => probe.focus());
    fireEvent.click(probe);
    expect(packs.probe).toHaveBeenCalledWith(['c017'], 'jdoe');
    expect(onOpen).not.toHaveBeenCalled();
    reactAct(() =>
      publish([jobOf('j-probe-1', ['c017'], {}, { pack: 'supervision', action: 'probe' })])
    );
    expect(screen.getByRole('button', { name: 'Probing…' })).toBeDisabled();
    // The button that had the focus is disabled: the page heading takes it, not <body>.
    expect(screen.getByRole('heading', { name: 'Nodes' })).toHaveFocus();
  });

  describe('in the foot of a drawer', () => {
    const inFoot = (role?: Role, can?: Can) =>
      mount((host) => [host('c017')], role, 'secondary', can, true);

    it('has its three buttons, without an icon', () => {
      inFoot();
      const buttons = screen.getAllByRole('button');
      expect(buttons.map((b) => b.textContent?.trim())).toEqual([
        'Probe now',
        'Power',
        expect.stringMatching(/^Actions/),
      ]);
      // The arrow of a menu is the only drawing left.
      expect(buttons.map((b) => b.querySelectorAll('svg').length)).toEqual([0, 1, 1]);
    });

    it('is one menu on a phone, with Probe now and the power actions first', () => {
      setWindowWidth(390);
      const { onOpen, packs } = inFoot();
      const trigger = screen.getByRole('button');
      expect(trigger).toHaveAccessibleName(/^Actions/);
      const items = openActions().getAllByRole('menuitem');
      expect(items[0]).toHaveAccessibleName('Probe now');
      expect(items[1]).toHaveAccessibleName(/^Power on/);
      fireEvent.click(items[0]!);
      expect(packs.probe).toHaveBeenCalledWith(['c017'], 'jdoe');
      expect(onOpen).not.toHaveBeenCalled();

      fireEvent.click(openActions().getByRole('menuitem', { name: 'BIOS setup…' }));
      // The dialog gives the focus back to the one trigger there is.
      expect(onOpen.mock.calls[0]![1].current).toBe(trigger);
    });

    it('tells a viewer on a phone why Probe now is disabled, and holds it while a probe runs', () => {
      setWindowWidth(390);
      inFoot('viewer');
      const asked = openActions().getByRole('menuitem', { name: 'Probe now' });
      expect(asked).toBeDisabled();
      expect(asked).toHaveAccessibleDescription(OPERATOR_NEEDED);
      cleanup();

      const { packs, publish } = inFoot();
      reactAct(() =>
        publish([jobOf('j-probe-1', ['c017'], {}, { pack: 'supervision', action: 'probe' })])
      );
      fireEvent.click(openActions().getByRole('menuitem', { name: 'Probe now' }));
      expect(packs.probe).not.toHaveBeenCalled();
    });

    it('has no Probe now on a phone when the source has no action', () => {
      setWindowWidth(390);
      inFoot('operator', CAN_NOTHING);
      expectItems(openActions(), ['Add note…']);
    });
  });
});
