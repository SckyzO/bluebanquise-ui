import { toast } from '@sckyzo/cosmos-react';
import { act, renderHook } from '@testing-library/react';
import { useCallback, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue } from '../../app/role';
import { CAN_ALL } from '../../data/fixtures/can';
import { formatWhen } from '../../app/time';
import type { Snapshot } from '../../data/model';
import { wholeDetail } from '../../data/fixtures/hosts';
import { productionSteps, type HostInput } from '../../data/production';
import { DataSourceProvider, useHostDetail, useSnapshot, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { runStepsOf } from './production';
import { useStepRun } from './useStepRun';

vi.mock('@sckyzo/cosmos-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@sckyzo/cosmos-react')>()),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

// The run plays minutes of the simulated cluster, a tick a second, on a fresh world.
const RUN_TIMEOUT = 30_000;

const selectSources = (s: Snapshot) => s.sources;
const selectReads = (s: Snapshot) => s.reads;
const selectNow = (s: Snapshot) => s.now;

/** The simulator, with every action the run can send spied on. */
function spied() {
  const real = createSimulatorSource();
  const acts = {
    ...real.act,
    probe: vi.fn(real.act.probe),
    ack: vi.fn(real.act.ack),
    maintStop: vi.fn(real.act.maintStop),
    resume: vi.fn(real.act.resume),
    drain: vi.fn(real.act.drain),
    maintStart: vi.fn(real.act.maintStart),
  };
  const store = { ...real.store, recordAction: vi.fn(real.store.recordAction) };
  return {
    real,
    source: { ...real, act: acts, store } as DataSource,
    acts,
    recordAction: store.recordAction,
  };
}

/** The hook as the page holds it: the page's input, and steps 2 to 5 from it. */
function useRunOn(name: string) {
  const detail = wholeDetail(useHostDetail(name));
  const now = useSnapshot(selectNow);
  const sources = useSnapshot(selectSources);
  const reads = useSnapshot(selectReads);
  const alerts = useSnapshot(
    useCallback((s: Snapshot) => s.alerts.filter((a) => a.host === name), [name])
  );
  const events = useSnapshot(
    useCallback((s: Snapshot) => s.events.filter((e) => e.host === name), [name])
  );
  const input: HostInput = { detail, alerts, events, sources, reads, now };
  const steps = runStepsOf(productionSteps(input), (t) => formatWhen(t, now, 'UTC'));
  return useStepRun(input, steps);
}

/**
 * `strict` mounts it under StrictMode, which runs its effects twice at mount. A StrictMode inside
 * the wrapper would not: Testing Library has to put it around everything.
 */
function mount(source: DataSource, name: string, { strict = false, user = 'jdoe' } = {}) {
  let who = user;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: who, role: 'operator' }, CAN_ALL, () => {})}>
        {children}
      </RoleContext>
    </DataSourceProvider>
  );
  const view = renderHook(({ host }) => useRunOn(host), {
    wrapper,
    initialProps: { host: name },
    reactStrictMode: strict,
  });
  /** The session is another user's from here on. */
  const become = (next: string) => {
    who = next;
    view.rerender({ host: name });
  };
  return { ...view, become };
}

/** Plays the cluster `ms` further, a tick at a time. */
const play = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe('useStepRun', () => {
  it(
    'runs c211 from Probe now to Resume',
    () => {
      const { real, source, acts } = spied();
      // Step 1: the repair is written down, so the last pass, older, no longer counts.
      real.store.addNote(['c211'], 'DIMM B2 replaced', 'jdoe');
      // Under StrictMode, so that "one send per step" holds against effects run twice.
      const { result } = mount(source, 'c211', { strict: true });
      expect(result.current.view).toBeNull();

      act(() => result.current.start('back', 'DIMM B2 replaced'));
      expect(acts.probe).toHaveBeenCalledWith(['c211'], 'jdoe');
      expect(result.current.view).toEqual({
        kind: 'back',
        going: true,
        done: false,
        step: 'probe',
        message: 'Back to production: step 3 of 6, Probe now…',
      });

      // The pass takes 2.6 s; once Supervision shows every probe passing, Acknowledge is already done
      // (c211 is not latched), so End maintenance goes at once.
      play(5_000);
      expect(acts.ack).not.toHaveBeenCalled();
      expect(acts.maintStop).toHaveBeenCalledWith(['c211'], 'DIMM B2 replaced', 'jdoe');
      // Supervision shows the end of the maintenance at once, and Resume goes.
      expect(acts.resume).toHaveBeenCalledWith(['c211'], 'jdoe');
      expect(result.current.view).toMatchObject({
        going: true,
        step: 'resume',
        message: 'Back to production: step 6 of 6, Resume…',
      });

      // Slurm shows the node back at its next read, at most one refresh later.
      play(35_000);
      // Ended with every step done: the run's line draws it as a success.
      expect(result.current.view).toEqual({
        kind: 'back',
        going: false,
        done: true,
        step: null,
        message: 'c211 is back in production',
      });
      expect(toast.success).toHaveBeenCalledWith('c211 is back in production');
      // One send per step left, in order.
      expect(acts.probe).toHaveBeenCalledTimes(1);
      expect(acts.maintStop).toHaveBeenCalledTimes(1);
      expect(acts.resume).toHaveBeenCalledTimes(1);
      const order = [acts.probe, acts.maintStop, acts.resume].map(
        (f) => f.mock.invocationCallOrder[0]!
      );
      expect(order).toEqual([...order].sort((a, b) => a - b));

      // The last status stays while the state holds.
      play(10_000);
      expect(result.current.view?.message).toBe('c211 is back in production');
    },
    RUN_TIMEOUT
  );

  it(
    'a run writes one entry per step',
    () => {
      const { real, source, recordAction } = spied();
      real.store.addNote(['c211'], 'DIMM B2 replaced', 'jdoe');
      const { result } = mount(source, 'c211');
      act(() => result.current.start('back', 'DIMM B2 replaced'));
      // Each play is one render: the run moves a step per snapshot, as the first test plays it.
      play(5_000);
      play(35_000);
      expect(result.current.view?.done).toBe(true);
      // Probe now is never written, and c211 has no error to acknowledge.
      expect(recordAction.mock.calls).toEqual([
        [
          {
            hosts: ['c211'],
            action: 'End maintenance',
            text: 'DIMM B2 replaced',
            outSince: expect.any(Number),
          },
          'jdoe',
        ],
        [
          {
            hosts: ['c211'],
            action: 'Resume',
            text: 'DIMM B2 replaced',
            outSince: expect.any(Number),
          },
          'jdoe',
        ],
      ]);
    },
    RUN_TIMEOUT
  );

  it('the run sends its reason to Resume', () => {
    const { real, source, recordAction } = spied();
    real.store.addNote(['c211'], 'DIMM B2 replaced', 'jdoe');
    const { result } = mount(source, 'c211');
    act(() => result.current.start('back', 'DIMM B2 replaced'));
    // End maintenance and Resume go within the pass of Probe now.
    play(5_000);
    expect(recordAction).toHaveBeenLastCalledWith(
      { hosts: ['c211'], action: 'Resume', text: 'DIMM B2 replaced', outSince: expect.any(Number) },
      'jdoe'
    );
  });

  it(
    "a run's later entries are signed by who started it",
    () => {
      const { real, source, recordAction } = spied();
      real.store.addNote(['c211'], 'DIMM B2 replaced', 'jdoe');
      const { result, become } = mount(source, 'c211', { user: 'alice' });
      act(() => result.current.start('back', 'DIMM B2 replaced'));
      become('bob');
      play(5_000);
      play(35_000);
      expect(recordAction.mock.calls.map(([entry, by]) => [entry.action, by])).toEqual([
        ['End maintenance', 'alice'],
        ['Resume', 'alice'],
      ]);
    },
    RUN_TIMEOUT
  );

  it('a take-out writes one entry, "Take out of production"', () => {
    const { source, recordAction } = spied();
    const { result } = mount(source, 'c001');
    act(() => result.current.start('takeOut', 'disk swap'));
    play(1_000);
    expect(result.current.view?.done).toBe(true);
    // The drain is filed under the take-out's name, and Start maintenance writes nothing.
    expect(recordAction.mock.calls).toEqual([
      [{ hosts: ['c001'], action: 'Take out of production', text: 'disk swap' }, 'jdoe'],
    ]);
  });

  it("a back run's Drain is journaled under its own name, not the take-out's", () => {
    const { source, recordAction, acts } = spied();
    const { result } = mount(source, 'c330');
    act(() => result.current.start('back', 'fan swapped'));
    play(1_000);
    expect(acts.drain).toHaveBeenCalledOnce();
    const actions = recordAction.mock.calls.map(([entry]) => entry.action);
    expect(actions[0]).toBe('Drain');
    expect(actions).not.toContain('Take out of production');
  });

  it("a refusal stops the run with the pack's message", () => {
    const { real, source, acts } = spied();
    // A Resume job holds c001 for 160 ms: the Slurm pack refuses a drain until it ends.
    real.act.resume(['c001'], 'mlefevre');
    const { result } = mount(source, 'c001');

    act(() => result.current.start('takeOut', 'disk swap'));
    expect(acts.drain).toHaveBeenCalledTimes(1);
    expect(result.current.view).toEqual({
      kind: 'takeOut',
      going: false,
      done: false,
      step: null,
      message: 'Stopped at Drain: Already in a running job, wait for its end: c001',
    });
    // The run's line says it: no toast besides.
    expect(toast.error).not.toHaveBeenCalled();
    play(10_000);
    expect(acts.maintStart).not.toHaveBeenCalled();
  });

  it("a run's later steps are signed by who started it", () => {
    const { source, acts } = spied();
    const { result, become } = mount(source, 'c001', { user: 'alice' });
    act(() => result.current.start('takeOut', 'disk swap'));
    become('bob');
    play(1_000);
    expect(acts.drain).toHaveBeenCalledWith(['c001'], 'disk swap', 'alice');
    expect(acts.maintStart).toHaveBeenCalledWith(['c001'], 'disk swap', 'alice');
  });

  it('takes c001 out of production: Start maintenance goes on the drain job, not on Slurm', () => {
    const { source, acts } = spied();
    const { result } = mount(source, 'c001');

    act(() => result.current.start('takeOut', 'disk swap'));
    expect(acts.drain).toHaveBeenCalledWith(['c001'], 'disk swap', 'jdoe');
    expect(result.current.view).toEqual({
      kind: 'takeOut',
      going: true,
      done: false,
      step: 'drain',
      message: 'Taking out of production: Drain…',
    });
    // The drain job ends in 160 ms; Slurm shows the drain up to 30 s later.
    play(1_000);
    expect(acts.maintStart).toHaveBeenCalledWith(['c001'], 'disk swap', 'jdoe');
    expect(result.current.view).toMatchObject({
      going: false,
      done: true,
      message: 'c001 is out of production',
    });
    expect(toast.success).toHaveBeenCalledWith('c001 is out of production');
  });

  it('a run acts on the host it started on, whatever host the page reads next', () => {
    const { source, acts } = spied();
    const { result, rerender } = mount(source, 'c001');
    act(() => result.current.start('takeOut', 'disk swap'));
    rerender({ host: 'c002' });
    play(1_000);
    expect(acts.drain).toHaveBeenCalledTimes(1);
    expect(acts.maintStart).toHaveBeenCalledWith(['c001'], 'disk swap', 'jdoe');
    expect(acts.maintStart).toHaveBeenCalledTimes(1);
    expect(result.current.view?.message).toBe('c001 is out of production');
  });

  it(
    'Stop ends after the step in flight',
    () => {
      const { real, source, acts } = spied();
      real.store.addNote(['c211'], 'DIMM B2 replaced', 'jdoe');
      const { result } = mount(source, 'c211');
      // Stop at once, before any snapshot lists the job: the run waits for one that does.
      act(() => {
        result.current.start('back', 'DIMM B2 replaced');
        result.current.stop();
      });
      // Probe now is in flight: the run goes on until it is over.
      expect(result.current.view).toMatchObject({ going: true, step: 'probe' });
      play(1_000);
      expect(result.current.view).toMatchObject({ going: true, step: 'probe' });

      play(5_000);
      expect(result.current.view).toMatchObject({
        going: false,
        done: false,
        step: null,
        message: 'Stopped by you after Probe now.',
      });
      expect(acts.maintStop).not.toHaveBeenCalled();
      expect(acts.resume).not.toHaveBeenCalled();

      // The message stays while the state holds, and goes once a step changes.
      play(10_000);
      expect(result.current.view?.message).toBe('Stopped by you after Probe now.');
      act(() => void real.act.maintStop(['c211'], 'done by hand', 'mlefevre'));
      expect(result.current.view).toBeNull();
    },
    RUN_TIMEOUT
  );

  it(
    'an unmount sends nothing more',
    () => {
      const { real, source, acts } = spied();
      real.store.addNote(['c211'], 'DIMM B2 replaced', 'jdoe');
      const { result, unmount } = mount(source, 'c211');
      act(() => result.current.start('back', 'DIMM B2 replaced'));
      expect(acts.probe).toHaveBeenCalledTimes(1);
      // Another screen keeps the cluster going once the page has gone.
      const stopListening = real.subscribe(() => {});
      unmount();
      // The probe job goes on and ends; nothing follows it.
      vi.advanceTimersByTime(60_000);
      expect(real.getSnapshot().actions[0]).toMatchObject({ action: 'probe', state: 'success' });
      expect(acts.maintStop).not.toHaveBeenCalled();
      expect(acts.resume).not.toHaveBeenCalled();

      // A handler kept from before the unmount sends nothing either.
      const other = mount(source, 'c001');
      const { start } = other.result.current;
      other.unmount();
      start('takeOut', 'disk swap');
      expect(acts.drain).not.toHaveBeenCalled();
      stopListening();
    },
    RUN_TIMEOUT
  );

  it(
    'the Director\'s Reset cluster stops the run with "Lost track…"',
    () => {
      const { real, source, acts } = spied();
      real.store.addNote(['c211'], 'DIMM B2 replaced', 'jdoe');
      const { result } = mount(source, 'c211');
      act(() => result.current.start('back', 'DIMM B2 replaced'));
      play(1_000);
      expect(result.current.view).toMatchObject({ going: true, step: 'probe' });

      // A new world from the seed: the probe job is gone, and on it c211's Probe now reads done
      // (no note, an older pass that passed). The run must not take that for its own work.
      act(() => real.director.reset());
      expect(result.current.view).toMatchObject({
        going: false,
        message: 'Stopped at step 3: Lost track of Probe now: its job is no longer listed.',
      });
      play(60_000);
      expect(acts.probe).toHaveBeenCalledTimes(1);
      expect(acts.maintStop).not.toHaveBeenCalled();
      expect(acts.resume).not.toHaveBeenCalled();
    },
    RUN_TIMEOUT
  );
});
