// Test helper of the action dialog and its result: the seeded simulator with packs that answer a
// job id and do nothing, jobs the test publishes, the role, the Times zone in UTC, a router and the
// Shell's batches.
import { createElement, type ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../../app/appearance';
import { DEFAULT_PREFERENCES } from '../../../app/preferences';
import { PreferencesContext } from '../../../app/preferencesContext';
import { RoleContext, roleValue, type Role } from '../../../app/role';
import { CAN_ALL } from '../../../data/fixtures/can';
import type { ActionJob, Snapshot } from '../../../data/model';
import { DataSourceProvider, type Actions, type Can, type DataSource } from '../../../data/source';
import { createSimulatorSource } from '../../../sim';
import { createWorld } from '../../../sim/world';
import { BatchRunner } from '../BatchRunner';
import type { MenuItem } from '../menuItems';

/** When the world starts, so the action is sent then: 11:21 UTC. */
export const SENT_AT = Date.UTC(2026, 11, 17, 11, 21);

export const names = (n: number, from = 1) =>
  Array.from({ length: n }, (_, i) => `c${String(i + from).padStart(3, '0')}`);

/** Every pack call answers a new job id, `j-<call>-<n>`, and changes nothing. */
export function stubAct(): Actions {
  let n = 0;
  const id = (call: string) => () => `j-${call}-${++n}`;
  return {
    ack: vi.fn(id('ack')),
    maintStart: vi.fn(id('maint-start')),
    maintStop: vi.fn(id('maint-stop')),
    probe: vi.fn(id('probe')),
    drain: vi.fn(id('drain')),
    resume: vi.fn(id('resume')),
    power: vi.fn(id('power')),
    silence: vi.fn(() => 's-1'),
    expireSilence: vi.fn(),
  };
}

/** A menu item as `menuItems` gives it, on `hosts`, with the nodes it leaves out. */
export function itemOf<K extends MenuItem['key']>(
  key: K,
  hosts: string[],
  leftOut: MenuItem['leftOut'] = []
): MenuItem & { key: K } {
  return {
    key,
    group: 'slurm',
    label: key,
    description: '',
    hosts,
    leftOut,
    disabled: null,
    dot: false,
  };
}

/**
 * A pack job on `hosts`: a result for the hosts `results` names, running until each has one.
 * `over` sets what a pack may report otherwise, such as a job ended with a host left out.
 */
export function jobOf(
  id: string,
  hosts: string[],
  results: ActionJob['results'] = {},
  over: Partial<ActionJob> = {}
): ActionJob {
  const done = Object.keys(results).length;
  const finished = done === hosts.length;
  return {
    id,
    pack: 'slurm',
    action: 'drain',
    hosts,
    by: 'jdoe',
    reason: '',
    state: !finished ? 'running' : Object.values(results).every((r) => r.ok) ? 'success' : 'failed',
    message: '',
    started: SENT_AT,
    ended: finished ? SENT_AT : null,
    done,
    results,
    ...over,
  };
}

const UTC = {
  preferences: { ...DEFAULT_PREFERENCES, times: 'utc' as const },
  setPreference: () => {},
  appearance: DEFAULT_APPEARANCE,
  setAppearance: () => {},
};

/** Where the router is: what "Open c304" changes. */
function Location() {
  return createElement('p', { 'data-testid': 'location' }, useLocation().pathname);
}

/**
 * The seeded simulator at `SENT_AT`, its packs stubbed, its clock still: the snapshot changes only
 * when the test publishes jobs. `recordAction` is spied on; `wrap` gives the providers for `user` in
 * `role`. The source serves what `can` says.
 */
export function dialogSource(
  packs: Actions = stubAct(),
  can: Can = CAN_ALL,
  world = createWorld(SENT_AT)
) {
  const real = createSimulatorSource(world);
  const recordAction = vi.spyOn(real.store, 'recordAction');
  let jobs: ActionJob[] = [];
  let snapshot: Snapshot | null = null;
  const listeners = new Set<() => void>();
  const source: DataSource = {
    ...real,
    can,
    act: packs,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot() {
      snapshot ??= { ...real.getSnapshot(), actions: [...jobs, ...real.getSnapshot().actions] };
      return snapshot;
    },
  };
  return {
    source,
    packs,
    recordAction,
    /** Puts these jobs in the snapshot, as the packs would report them. */
    publish(next: ActionJob[]) {
      jobs = next;
      snapshot = null;
      for (const listener of listeners) listener();
    },
    wrap(ui: ReactNode, role: Role = 'operator', user = 'jdoe') {
      return createElement(
        DataSourceProvider,
        { source },
        createElement(
          RoleContext,
          { value: roleValue({ user, role }, can, () => {}) },
          createElement(
            PreferencesContext,
            { value: UTC },
            createElement(
              MemoryRouter,
              null,
              createElement(BatchRunner, null, ui),
              createElement(Location)
            )
          )
        )
      );
    },
  };
}
