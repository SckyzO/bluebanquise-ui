import { toast } from '@sckyzo/cosmos-react';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, type Role } from '../../app/role';
import { DataSourceProvider, type Actions, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { askOf } from '../actionAsks';
import { BatchRunner } from './BatchRunner';
import type { SendKey, SentAction } from './useBatches';
import { TAKE_OUT_ONE_BY_ONE, useNodeAction } from './useNodeAction';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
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
function mount(role: Role, { act: packs, source }: { act?: Actions; source?: DataSource } = {}) {
  const real = source ?? createSimulatorSource();
  const recordAction = vi.spyOn(real.store, 'recordAction');
  const used = packs === undefined ? real : ({ ...real, act: packs } as DataSource);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={used}>
      <RoleContext value={{ role, setRole: () => {}, canAct: role !== 'viewer' }}>
        <BatchRunner>{children}</BatchRunner>
      </RoleContext>
    </DataSourceProvider>
  );
  const { result } = renderHook(() => useNodeAction(), { wrapper });
  const send = (...args: Parameters<typeof result.current>): SentAction | null => {
    let sent: SentAction | null = null;
    act(() => {
      sent = result.current(...args);
    });
    return sent;
  };
  return { send, recordAction, source: used };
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
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Power on c[001-002]: refused', {
      description: 'Admin only on more than one node.',
    });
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
    const keys: Exclude<SendKey, 'takeOut' | 'probe'>[] = [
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

  it('Take out on several nodes sends nothing in this version, and says why', () => {
    const packs = stubAct();
    const { send, recordAction } = mount('operator', { act: packs });
    const onRefused = vi.fn();
    expect(send('takeOut', ['c001', 'c002', 'c003', 'c004'], 'cooling', { onRefused })).toBeNull();
    for (const call of Object.values(packs)) expect(call).not.toHaveBeenCalled();
    expect(recordAction).not.toHaveBeenCalled();
    expect(onRefused).toHaveBeenCalledExactlyOnceWith(TAKE_OUT_ONE_BY_ONE);
    expect(TAKE_OUT_ONE_BY_ONE).not.toContain('\n');
    expect(toast.error).not.toHaveBeenCalled();
    expect(send('takeOut', ['c001', 'c002', 'c003', 'c004'], 'cooling')).toBeNull();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      'Take out of production c[001-004]: refused',
      { description: TAKE_OUT_ONE_BY_ONE }
    );
  });

  it("Take out on one node is not sent here either: it is the host page's run", () => {
    const packs = stubAct();
    const { send, recordAction } = mount('operator', { act: packs });
    const onRefused = vi.fn();
    expect(send('takeOut', ['c001'], 'cooling', { onRefused })).toBeNull();
    for (const call of Object.values(packs)) expect(call).not.toHaveBeenCalled();
    expect(recordAction).not.toHaveBeenCalled();
    expect(onRefused).toHaveBeenCalledExactlyOnceWith(TAKE_OUT_ONE_BY_ONE);
    expect(TAKE_OUT_ONE_BY_ONE).toBe(
      'Take out of production runs from the host page, one node at a time.'
    );
  });

  it('a power change on more than 8 nodes goes in batches, the first one at once', () => {
    const packs = stubAct();
    const { send } = mount('admin', { act: packs });
    const sent = send('powerReset', names(9), 'cooling');
    expect(packs.power).toHaveBeenCalledExactlyOnceWith(names(8), 'reset', 'jdoe');
    expect(sent?.batches?.map((b) => b.hosts)).toEqual([names(8), ['c009']]);
  });

  it('says when it was sent on the world clock, not the browser clock', () => {
    const at = Date.UTC(2026, 0, 5, 9, 30);
    const { send } = mount('operator', { source: createSimulatorSource(createWorld(at)) });
    expect(send('bootDisk', ['c001'], 'back to disk')?.sentAt).toBe(at);
  });
});
