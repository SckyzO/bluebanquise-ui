import { toast } from '@sckyzo/cosmos-react';
import { act, render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { CAN_NOTHING } from '../../data/fixtures/can';
import type { ActionJob } from '../../data/model';
import { inMaintenance } from '../../data/production';
import { DataSourceProvider, type Actions, type Can, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { toastsOf } from '../../test-toast';
import { askOf } from '../actionAsks';
import { BatchRunner } from './BatchRunner';
import { dialogSource, jobOf } from './fixtures/dialog';
import { jobWaitMs } from './guards';
import {
  NOT_SENT_ROLE,
  useBatches,
  type Batches,
  type SendKey,
  type SentAction,
} from './useBatches';
import { useNodeAction, type SendNodeAction } from './useNodeAction';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

afterEach(() => vi.clearAllMocks());

const names = (n: number) =>
  Array.from({ length: n }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);

/** Every pack call answers a job id and changes nothing: what is sent, not what the pack does. */
const stubAct = (): Actions => ({
  ack: vi.fn(() => 'j-ack'),
  maintStart: vi.fn(() => 'j-maint-start'),
  maintStop: vi.fn(() => 'j-maint-stop'),
  probe: vi.fn(() => 'j-probe'),
  drain: vi.fn(() => 'j-drain'),
  resume: vi.fn(() => 'j-resume'),
  power: vi.fn(() => 'j-power'),
  silence: vi.fn(() => 's-1'),
  expireSilence: vi.fn(),
});

/**
 * `useNodeAction` as a screen finds it, for `role`: the source, the role and the batches of the
 * Shell. `act` replaces the simulator's packs when given; the store's recordAction is spied on.
 */
function mount(
  role: Role,
  {
    act: packs,
    source,
    user = 'jdoe',
    can,
  }: { act?: Actions; source?: DataSource; user?: string; can?: Can } = {}
) {
  let who = user;
  const real = source ?? createSimulatorSource();
  const recordAction = vi.spyOn(real.store, 'recordAction');
  const used: DataSource = { ...real, act: packs ?? real.act, can: can ?? real.can };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={used}>
      <RoleContext value={roleValue({ user: who, role }, used.can, () => {})}>
        <BatchRunner>{children}</BatchRunner>
      </RoleContext>
    </DataSourceProvider>
  );
  const { result, rerender } = renderHook(() => useNodeAction(), { wrapper });
  const send = (...args: Parameters<typeof result.current>): SentAction | null => {
    let sent: SentAction | null = null;
    act(() => {
      sent = result.current(...args);
    });
    return sent;
  };
  /** The session is another user's from here on. */
  const become = (next: string) => {
    who = next;
    rerender();
  };
  return { send, recordAction, source: used, become };
}

describe('useNodeAction', () => {
  it("an operator's power on two nodes sends nothing", () => {
    const packs = stubAct();
    const { send, recordAction } = mount('operator', { act: packs });
    const onRefused = vi.fn();
    expect(send('powerOn', ['c001', 'c002'], 'rack back', { onRefused })).toBeNull();
    expect(packs.power).not.toHaveBeenCalled();
    expect(recordAction).not.toHaveBeenCalled();
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('Admin only on more than one node.');
    // The caller says it: no toast besides. With no caller to take it, a toast does.
    expect(toast.error).not.toHaveBeenCalled();
    expect(send('powerOn', ['c001', 'c002'], 'rack back')).toBeNull();
    expect(toastsOf(toast.error)).toEqual([
      ['Power on 2 nodes: refused', 'c[001-002] Admin only on more than one node.'],
    ]);
  });

  it('the admin rule counts the checked nodes, as the menu does', () => {
    const packs = stubAct();
    const { send } = mount('operator', { act: packs });
    const onRefused = vi.fn();
    // Two nodes checked, one left out as already on: the menu counts two, so does the send.
    expect(send('powerOn', ['c001'], 'rack back', { onRefused, checked: 2 })).toBeNull();
    expect(packs.power).not.toHaveBeenCalled();
    expect(onRefused).toHaveBeenCalledWith('Admin only on more than one node.');
    // One node checked: the operator keeps it.
    expect(send('powerOn', ['c001'], 'rack back', { onRefused, checked: 1 })).not.toBeNull();
    expect(packs.power).toHaveBeenCalledExactlyOnceWith(['c001'], 'on', 'jdoe');
  });

  it('a viewer sends nothing', () => {
    const packs = stubAct();
    const { send, recordAction } = mount('viewer', { act: packs });
    const onRefused = vi.fn();
    expect(send('drain', ['c001'], 'disk swap', { onRefused })).toBeNull();
    expect(packs.drain).not.toHaveBeenCalled();
    expect(recordAction).not.toHaveBeenCalled();
    expect(onRefused).toHaveBeenCalledWith('Operator role needed.');
  });

  it('a source that can only silence silences, and sends nothing to a pack', () => {
    const packs = stubAct();
    const { send } = mount('operator', { act: packs, can: { ...CAN_NOTHING, silences: true } });
    const silence = { alertname: null, endsAt: Date.UTC(2026, 11, 17, 12) };
    expect(send('silence', ['c301'], 'cooling', { silence })).not.toBeNull();
    expect(packs.silence).toHaveBeenCalledOnce();
    expect(send('drain', ['c301'], 'cooling')).toBeNull();
    expect(send('probe', ['c301'], '')).toBeNull();
    expect(packs.drain).not.toHaveBeenCalled();
    expect(packs.probe).not.toHaveBeenCalled();
  });

  it('a source with packs and no Alertmanager sends to the packs, and silences nothing', () => {
    const packs = stubAct();
    const { send } = mount('operator', { act: packs, can: { ...CAN_NOTHING, actions: true } });
    const silence = { alertname: null, endsAt: Date.UTC(2026, 11, 17, 12) };
    expect(send('silence', ['c301'], 'cooling', { silence })).toBeNull();
    expect(packs.silence).not.toHaveBeenCalled();
    expect(send('drain', ['c301'], 'cooling')).not.toBeNull();
  });

  it('Next boot on 20 nodes is one call', () => {
    const packs = stubAct();
    const { send } = mount('operator', { act: packs });
    const sent = send('bootPxe', names(20), 'reinstall');
    expect(packs.power).toHaveBeenCalledExactlyOnceWith(names(20), 'pxe', 'jdoe');
    expect(sent).toMatchObject({ id: 'j-power', jobs: ['j-power'], batches: null });
  });

  it('each request goes through runAction with its reason', () => {
    const packs = stubAct();
    const { send, recordAction } = mount('operator', { act: packs });
    const keys: Exclude<SendKey, 'takeOut' | 'probe' | 'silence' | 'expireSilence'>[] = [
      'ack',
      'maintStart',
      'maintStop',
      'drain',
      'resume',
      'powerOn',
      'powerOff',
      'powerReset',
      'bootPxe',
      'bootDisk',
      'bootBios',
    ];
    for (const key of keys) {
      recordAction.mockClear();
      expect(send(key, ['c001'], 'fan swap')).toMatchObject({
        key,
        hosts: ['c001'],
        reason: 'fan swap',
        by: 'jdoe',
      });
      expect(recordAction, key).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ hosts: ['c001'], action: askOf(key).name, text: 'fan swap' }),
        'jdoe'
      );
    }
    // The packs that take a reason get it too.
    expect(packs.drain).toHaveBeenCalledWith(['c001'], 'fan swap', 'jdoe');
    expect(packs.ack).toHaveBeenCalledWith(['c001'], 'fan swap', 'jdoe');
    expect(packs.maintStart).toHaveBeenCalledWith(['c001'], 'fan swap', 'jdoe');
    // The toast is named after the ask, on the folded set.
    expect(toast.success).toHaveBeenCalledWith('Drain c001', expect.anything());
  });

  it('Probe now carries no reason and writes nothing', () => {
    const packs = stubAct();
    const { send, recordAction } = mount('operator', { act: packs });
    expect(send('probe', ['c001', 'c002'], 'ignored')).toMatchObject({
      key: 'probe',
      reason: '',
      jobs: ['j-probe'],
    });
    expect(packs.probe).toHaveBeenCalledExactlyOnceWith(['c001', 'c002'], 'jdoe');
    expect(recordAction).not.toHaveBeenCalled();
  });

  it('hands the pack refusal over, and sends and writes nothing', () => {
    const packs = stubAct();
    vi.mocked(packs.drain).mockImplementation(() => {
      throw new Error('Already in a running job, wait for its end: c001');
    });
    const { send, recordAction } = mount('operator', { act: packs });
    const onRefused = vi.fn();
    expect(send('drain', ['c001'], 'disk swap', { onRefused })).toBeNull();
    expect(onRefused).toHaveBeenCalledExactlyOnceWith(
      'Already in a running job, wait for its end: c001'
    );
    expect(toast.error).not.toHaveBeenCalled();
    expect(recordAction).not.toHaveBeenCalled();
  });

  it('a power reset on more than 50 nodes goes in batches, the first one at once', () => {
    const packs = stubAct();
    const { send } = mount('admin', { act: packs });
    const sent = send('powerReset', names(51), 'cooling');
    const batches = sent!.batches!.map((b) => b.hosts);
    expect(batches.map((b) => b.length)).toEqual([50, 1]);
    expect(packs.power).toHaveBeenCalledExactlyOnceWith(batches[0], 'reset', 'jdoe');
  });

  it("an action names the user in the pack's audit line and in the journal", () => {
    const { send, recordAction, source } = mount('operator', { user: 'alice' });
    const sent = send('maintStart', ['c001'], 'cooling');
    expect(sent?.by).toBe('alice');
    expect(source.getSnapshot().events.find((e) => e.kind === 'AUDIT')).toMatchObject({
      host: 'c001',
      user: 'alice',
    });
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts: ['c001'], action: 'Start maintenance', text: 'cooling' },
      'alice'
    );
  });

  it('Silence is sent as the user', () => {
    const packs = stubAct();
    const { send } = mount('operator', { act: packs, user: 'alice' });
    const endsAt = Date.UTC(2026, 11, 17, 15, 20);
    send('silence', ['c301'], 'cooling', { silence: { alertname: null, endsAt } });
    expect(packs.silence).toHaveBeenCalledExactlyOnceWith(
      { hosts: ['c301'], endsAt, comment: 'cooling' },
      'alice'
    );
  });

  it('a batch sent later is signed by who started the action', () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const packs = stubAct();
    const { send, become } = mount('admin', { act: packs, user: 'alice' });
    const sent = send('powerReset', names(51), 'cooling');
    become('bob');
    // The stub's job never ends: the next batch goes after the longest wait.
    act(() => void vi.advanceTimersByTime(jobWaitMs(50)));
    expect(packs.power).toHaveBeenLastCalledWith(sent!.batches![1]!.hosts, 'reset', 'alice');
  });

  it('Silence sends its matchers, its end and the comment, with no job and no toast', () => {
    const packs = stubAct();
    const id = '3f2a1b2c-5d6e-4f70-8a9b-0c1d2e3f4a5b';
    vi.mocked(packs.silence).mockReturnValue(id);
    const { send, recordAction } = mount('operator', { act: packs });
    const endsAt = Date.UTC(2026, 11, 17, 15, 20);
    const sent = send('silence', ['c301', 'c302'], 'cooling, jdoe on it', {
      silence: { alertname: 'HostHighTemperature', endsAt },
    });
    expect(packs.silence).toHaveBeenCalledExactlyOnceWith(
      {
        alertname: 'HostHighTemperature',
        hosts: ['c301', 'c302'],
        endsAt,
        comment: 'cooling, jdoe on it',
      },
      'jdoe'
    );
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts: ['c301', 'c302'], action: 'Silence', text: 'cooling, jdoe on it' },
      'jdoe'
    );
    // Alertmanager starts no job: every node is done once it answered.
    expect(sent).toMatchObject({
      id,
      key: 'silence',
      hosts: ['c301', 'c302'],
      reason: 'cooling, jdoe on it',
      jobs: [],
      batches: null,
      maintenance: null,
      answered: { c301: 'Silence 3f2a1b2c… created', c302: 'Silence 3f2a1b2c… created' },
    });
    // The dialog's result says it: no toast.
    expect(toast.success).not.toHaveBeenCalled();

    // Every alert of the nodes: no alertname matcher.
    send('silence', ['c145'], 'NVMe swap', { silence: { alertname: null, endsAt } });
    expect(packs.silence).toHaveBeenLastCalledWith(
      { hosts: ['c145'], endsAt, comment: 'NVMe swap' },
      'jdoe'
    );
    // An operator silences any number of nodes; a viewer none.
    expect(
      send('silence', names(17), 'rack r01', { silence: { alertname: null, endsAt } })
    ).not.toBeNull();
    const viewer = mount('viewer', { act: packs });
    const onRefused = vi.fn();
    expect(
      viewer.send('silence', ['c145'], 'NVMe swap', {
        onRefused,
        silence: { alertname: null, endsAt },
      })
    ).toBeNull();
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('Operator role needed.');
    expect(packs.silence).toHaveBeenCalledTimes(3);
  });

  it('Expire silence ends every active silence on the nodes, read at send, with one entry', () => {
    const real = createSimulatorSource();
    const now = real.getSnapshot().now;
    const id = real.act.silence(
      { alertname: 'NodeDown', hosts: ['c301', 'c302'], endsAt: now + 3600e3, comment: 'PSU' },
      'akim'
    );
    const svc4 = real.getSnapshot().silences.find((x) => x.id !== id)!.id;
    const short = (x: string) => `${x.slice(0, 8)}…`;
    const packs = stubAct();
    const { send, recordAction } = mount('operator', { act: packs, source: real });

    const sent = send('expireSilence', ['c302', 'svc4'], 'done with it');
    // Both, in the snapshot's order, each once.
    const ended = vi.mocked(packs.expireSilence).mock.calls.map(([x]) => x);
    expect(ended).toHaveLength(2);
    expect(ended).toEqual(expect.arrayContaining([svc4, id]));
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts: ['c302', 'svc4'], action: 'Expire silence', text: 'done with it' },
      'jdoe'
    );
    expect(sent).toMatchObject({
      id: ended[0],
      key: 'expireSilence',
      jobs: [],
      maintenance: null,
      answered: { c302: `Silence ${short(id)} expired`, svc4: `Silence ${short(svc4)} expired` },
    });
    // The dialog's result says it: no toast.
    expect(toast.success).not.toHaveBeenCalled();

    // No silence on the nodes: nothing is sent or written.
    const onRefused = vi.fn();
    expect(send('expireSilence', ['c001'], 'done', { onRefused })).toBeNull();
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('No silence on these nodes.');
    expect(packs.expireSilence).toHaveBeenCalledTimes(2);
    expect(recordAction).toHaveBeenCalledTimes(1);
  });

  it('says when it was sent on the world clock, not the browser clock', () => {
    const at = Date.UTC(2026, 0, 5, 9, 30);
    const { send } = mount('operator', { source: createSimulatorSource(createWorld(at)) });
    expect(send('bootDisk', ['c001'], 'back to disk')?.sentAt).toBe(at);
  });
});

describe('take-outs', () => {
  const FOUR = ['c301', 'c302', 'c303', 'c304'];
  const DRAINED = { ok: true, detail: 'drained' };
  const REFUSED = { ok: false, detail: 'Slurm refused: the node is in reservation maint_r04' };
  const DRAIN_ENDED = { c301: DRAINED, c302: REFUSED, c303: DRAINED, c304: DRAINED };
  const TAKEN = ['c301', 'c303', 'c304'];

  /**
   * A screen that sends through `useNodeAction`, under the Shell's runner, with packs that answer a
   * job id and jobs the test publishes. `close` takes the screen away, as a dialog closing does,
   * and leaves the runner; `setRole` changes the role. `now` reads the action as the runner holds
   * it.
   */
  function mountChain(role: Role = 'operator', user = 'jdoe') {
    const harness = dialogSource();
    const seen: { send?: SendNodeAction; batches?: Batches } = {};
    function Screen() {
      seen.send = useNodeAction();
      seen.batches = useBatches();
      return null;
    }
    // What stays once the screen went: it reads the runner, and sends nothing.
    function Reader() {
      seen.batches = useBatches();
      return null;
    }
    let open = true;
    let current = role;
    let who = user;
    const { rerender } = render(harness.wrap(<Screen />, current, who));
    const show = () => rerender(harness.wrap(open ? <Screen /> : <Reader />, current, who));
    return {
      ...harness,
      send(...args: Parameters<SendNodeAction>) {
        let sent: SentAction | null = null;
        act(() => {
          sent = seen.send!(...args);
        });
        return sent;
      },
      close() {
        open = false;
        show();
      },
      setRole(next: Role) {
        current = next;
        show();
      },
      become(next: string) {
        who = next;
        show();
      },
      publishNow: (jobs: ActionJob[]) => act(() => harness.publish(jobs)),
      now: (id: string) => seen.batches!.get(id),
    };
  }

  it('Take out on 4 nodes chains Start maintenance after the dialog closed', () => {
    const { packs, send, close, publishNow, now } = mountChain();
    const sent = send('takeOut', FOUR, 'cooling');
    expect(packs.drain).toHaveBeenCalledExactlyOnceWith(FOUR, 'cooling', 'jdoe');
    expect(sent).toMatchObject({
      id: 'j-drain-1',
      key: 'takeOut',
      hosts: FOUR,
      jobs: ['j-drain-1'],
    });
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      'Take 4 nodes out of production',
      expect.anything()
    );

    // The dialog goes: the Shell's runner follows the drain.
    close();
    publishNow([jobOf('j-drain-1', FOUR, { c301: DRAINED, c302: REFUSED, c303: DRAINED })]);
    expect(packs.maintStart).not.toHaveBeenCalled();
    publishNow([jobOf('j-drain-1', FOUR, DRAIN_ENDED)]);
    expect(packs.maintStart).toHaveBeenCalledExactlyOnceWith(TAKEN, 'cooling', 'jdoe');
    expect(toast.success).toHaveBeenLastCalledWith(
      'Start maintenance on 3 nodes',
      expect.anything()
    );
    expect(now('j-drain-1')).toMatchObject({
      jobs: ['j-drain-1', 'j-maint-start-2'],
      maintenance: { job: 'j-maint-start-2', refused: null },
    });

    // Sent once: the next snapshots send nothing more.
    publishNow([jobOf('j-drain-1', FOUR, DRAIN_ENDED)]);
    expect(packs.maintStart).toHaveBeenCalledTimes(1);
  });

  it('a take-out writes one journal entry, under its own name: Start maintenance writes none', () => {
    const { send, recordAction, publishNow, packs } = mountChain();
    send('takeOut', FOUR, 'cooling');
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts: FOUR, action: 'Take out of production', text: 'cooling' },
      'jdoe'
    );
    publishNow([jobOf('j-drain-1', FOUR, DRAIN_ENDED)]);
    expect(packs.maintStart).toHaveBeenCalledTimes(1);
    expect(recordAction).toHaveBeenCalledTimes(1);
  });

  it("a job that reuses the drain's id starts maintenance only as a drain, on the take-out's nodes", () => {
    const { packs, send, close, publishNow } = mountChain();
    send('takeOut', FOUR, 'cooling');
    close();
    // Ids can repeat after the Director's Reset cluster: a Resume under the drain's id is not it.
    publishNow([jobOf('j-drain-1', FOUR, DRAIN_ENDED, { action: 'resume' })]);
    publishNow([
      jobOf('j-drain-1', FOUR, DRAIN_ENDED, { pack: 'supervision', action: 'maintenance start' }),
    ]);
    expect(packs.maintStart).not.toHaveBeenCalled();
    // A drain under that id, on other nodes too: maintenance keeps to the take-out's.
    publishNow([
      jobOf('j-drain-1', ['c301', 'c305', 'c306'], {
        c301: DRAINED,
        c305: DRAINED,
        c306: DRAINED,
      }),
    ]);
    expect(packs.maintStart).toHaveBeenCalledExactlyOnceWith(['c301'], 'cooling', 'jdoe');
  });

  it('a drain refused on every node sends no maintenance', () => {
    const { send, publishNow, packs, recordAction, now } = mountChain();
    send('takeOut', ['c301', 'c302'], 'cooling');
    publishNow([jobOf('j-drain-1', ['c301', 'c302'], { c301: REFUSED, c302: REFUSED })]);
    expect(packs.maintStart).not.toHaveBeenCalled();
    expect(recordAction).toHaveBeenCalledTimes(1);
    expect(now('j-drain-1')!.maintenance).toEqual({ job: null, refused: null });
  });

  it('a role lost between the drain and maintenance: maintenance is not sent, and the journal says so', () => {
    const { become, send, close, setRole, publishNow, packs, recordAction, now } = mountChain(
      'operator',
      'alice'
    );
    send('takeOut', FOUR, 'cooling');
    close();
    setRole('viewer');
    become('bob');
    publishNow([jobOf('j-drain-1', FOUR, DRAIN_ENDED)]);
    expect(packs.maintStart).not.toHaveBeenCalled();
    expect(now('j-drain-1')!.maintenance).toEqual({ job: null, refused: NOT_SENT_ROLE });
    // The take-out's entry named every node: a second one names those maintenance never reached.
    expect(recordAction).toHaveBeenCalledTimes(2);
    expect(recordAction).toHaveBeenLastCalledWith(
      { hosts: TAKEN, action: 'Start maintenance not sent', text: 'the role changed' },
      'alice'
    );
    expect(toastsOf(toast.error)).toEqual([
      ['Start maintenance on 3 nodes: not sent', 'c[301,303-304] Your role changed.'],
    ]);
  });

  it('a maintenance the pack refuses is not sent, and the journal and a toast say why', () => {
    const { become, send, close, publishNow, packs, recordAction, now } = mountChain(
      'operator',
      'alice'
    );
    vi.mocked(packs.maintStart).mockImplementation(() => {
      throw new Error('Already in a running job, wait for its end: c303');
    });
    send('takeOut', FOUR, 'cooling');
    close();
    become('bob');
    publishNow([jobOf('j-drain-1', FOUR, DRAIN_ENDED)]);
    expect(now('j-drain-1')!.maintenance).toEqual({
      job: null,
      refused: 'Already in a running job, wait for its end: c303',
    });
    expect(recordAction).toHaveBeenLastCalledWith(
      {
        hosts: TAKEN,
        action: 'Start maintenance not sent',
        text: 'Already in a running job, wait for its end: c303',
      },
      'alice'
    );
    expect(toastsOf(toast.error)).toEqual([
      [
        'Start maintenance on 3 nodes: refused',
        'c[301,303-304] Already in a running job, wait for its end: c303',
      ],
    ]);
  });

  it("a take-out's maintenance is signed by who took the nodes out", () => {
    const { packs, send, publishNow, become } = mountChain('operator', 'alice');
    send('takeOut', FOUR, 'cooling');
    become('bob');
    publishNow([jobOf('j-drain-1', FOUR, DRAIN_ENDED)]);
    expect(packs.maintStart).toHaveBeenCalledExactlyOnceWith(TAKEN, 'cooling', 'alice');
  });

  it('a viewer sends no take-out', () => {
    const { send, packs, recordAction } = mountChain('viewer');
    const onRefused = vi.fn();
    expect(send('takeOut', FOUR, 'cooling', { onRefused })).toBeNull();
    expect(packs.drain).not.toHaveBeenCalled();
    expect(recordAction).not.toHaveBeenCalled();
    expect(onRefused).toHaveBeenCalledExactlyOnceWith('Operator role needed.');
  });

  it('on the simulator, the nodes end drained and in maintenance, under one entry', () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const source = createSimulatorSource();
    const { send, recordAction } = mount('operator', { source });
    const hosts = source
      .getSnapshot()
      .hosts.filter((h) => h.slurm === 'idle' && !inMaintenance(h))
      .slice(0, 3)
      .map((h) => h.name);
    expect(hosts).toHaveLength(3);
    const sent = send('takeOut', hosts, 'cooling');
    expect(sent).not.toBeNull();
    // The drain takes a node every 160 ms, then maintenance starts on them: a few ticks.
    act(() => void vi.advanceTimersByTime(5_000));
    const now = source.getSnapshot();
    for (const name of hosts) {
      const host = now.hosts.find((h) => h.name === name)!;
      expect(host.slurm, name).toBe('drain');
      expect(inMaintenance(host), name).toBe(true);
    }
    const maintenance = now.actions.find(
      (job) => job.action === 'maintenance start' && job.hosts.join() === hosts.join()
    );
    expect(maintenance?.state).toBe('success');
    expect(recordAction).toHaveBeenCalledExactlyOnceWith(
      { hosts, action: 'Take out of production', text: 'cooling' },
      'jdoe'
    );
  });

  it('a drain the pack refuses sends nothing and follows nothing', () => {
    const { send, packs, recordAction, publishNow } = mountChain();
    vi.mocked(packs.drain).mockImplementation(() => {
      throw new Error('Slurm refused: the node is in reservation maint_r04');
    });
    const onRefused = vi.fn();
    expect(send('takeOut', FOUR, 'cooling', { onRefused })).toBeNull();
    expect(onRefused).toHaveBeenCalledExactlyOnceWith(
      'Slurm refused: the node is in reservation maint_r04'
    );
    expect(recordAction).not.toHaveBeenCalled();
    publishNow([jobOf('j-drain-1', FOUR, DRAIN_ENDED)]);
    expect(packs.maintStart).not.toHaveBeenCalled();
  });
});
