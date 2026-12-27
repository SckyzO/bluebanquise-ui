import { describe, expect, it, vi } from 'vitest';
import { wholeDetail } from './fixtures/hosts';
import { actionName } from './actionNames';
import { createSimulatorSource } from '../sim';
import { createWorld, host } from '../sim/world';
import { heldAnswer } from '../test-answer';
import { leftProductionAt } from './production';
import { runAction, runEnvOf, type ActionRecord, type RunActionEnv } from './runAction';
import type { Actions, DataSource } from './source';

function stubEnv(record?: RunActionEnv['record']) {
  const act = { drain: vi.fn(() => 'j-1') } as unknown as Actions;
  const recorded: Array<[ActionRecord, string]> = [];
  const env: RunActionEnv = {
    act,
    outSince: () => null,
    record: record ?? (async (entry, user) => recorded.push([entry, user])),
  };
  return { env, recorded };
}

describe('runAction', () => {
  it('sends, then records who, what, which nodes and why', async () => {
    const { env, recorded } = stubEnv();
    const { id, journal } = runAction(
      env,
      {
        name: 'Drain',
        hosts: ['n1', 'n2'],
        reason: 'fan',
        send: (act) => act.drain(['n1', 'n2'], 'fan', 'tom'),
      },
      'tom'
    );
    expect(id).toBe('j-1');
    // Recorded in the call: the entry has the time of the action, not of an answer.
    expect(recorded).toEqual([[{ hosts: ['n1', 'n2'], action: 'Drain', text: 'fan' }, 'tom']]);
    expect(await journal).toBeNull();
  });

  it('gives End maintenance and Resume the time the hosts left production, read before sending', () => {
    const order: string[] = [];
    const { env, recorded } = stubEnv(async (entry) => recorded.push([entry, 'tom']));
    env.outSince = (hosts) => {
      order.push(`read ${hosts.join()}`);
      return 1_700_000_000_000;
    };
    for (const name of ['End maintenance', 'Resume', 'Drain']) {
      runAction(
        env,
        {
          name,
          hosts: ['n1'],
          reason: '',
          send: () => {
            order.push(`send ${name}`);
            return 'j-6';
          },
        },
        'tom'
      );
    }
    expect(order).toEqual([
      'read n1',
      'send End maintenance',
      'read n1',
      'send Resume',
      'send Drain',
    ]);
    expect(recorded.map(([entry]) => entry)).toEqual([
      { hosts: ['n1'], action: 'End maintenance', text: '', outSince: 1_700_000_000_000 },
      { hosts: ['n1'], action: 'Resume', text: '', outSince: 1_700_000_000_000 },
      { hosts: ['n1'], action: 'Drain', text: '' },
    ]);
  });

  it('records how many batches', () => {
    const { env, recorded } = stubEnv();
    const send = () => 'job-1';
    runAction(
      env,
      { name: 'Power off', hosts: ['n1', 'n2'], reason: 'rack', send, batches: 2 },
      'tom'
    );
    runAction(env, { name: 'Power off', hosts: ['n3'], reason: 'one', send }, 'tom');
    expect(recorded.map(([entry]) => entry)).toEqual([
      { hosts: ['n1', 'n2'], action: 'Power off', text: 'rack', batches: 2 },
      { hosts: ['n3'], action: 'Power off', text: 'one' },
    ]);
  });

  it('records nothing when the pack refuses', () => {
    const { env, recorded } = stubEnv();
    const send = () => {
      throw new Error('node n1 is held by a job');
    };
    expect(() => runAction(env, { name: 'Drain', hosts: ['n1'], reason: '', send }, 'tom')).toThrow(
      'held by a job'
    );
    expect(recorded).toEqual([]);
  });

  it('writes no entry for Probe now', async () => {
    const { env, recorded } = stubEnv();
    const result = runAction(
      env,
      { name: actionName('supervision', 'probe'), hosts: ['n1'], reason: '', send: () => 'j-2' },
      'tom'
    );
    expect(result.id).toBe('j-2');
    expect(await result.journal).toBeNull();
    expect(recorded).toEqual([]);
  });

  it('records Take out of production under its own name, and a step with journalAs null not at all', () => {
    const { env, recorded } = stubEnv();
    runAction(
      env,
      {
        name: 'Drain',
        hosts: ['n1'],
        reason: 'disk',
        send: () => 'j-3',
        journalAs: 'Take out of production',
      },
      'tom'
    );
    runAction(
      env,
      {
        name: 'Start maintenance',
        hosts: ['n1'],
        reason: 'disk',
        send: () => 'j-4',
        journalAs: null,
      },
      'tom'
    );
    expect(recorded).toEqual([
      [{ hosts: ['n1'], action: 'Take out of production', text: 'disk' }, 'tom'],
    ]);
  });

  it('gives the job id at once, and the reason when the journal refuses the entry', async () => {
    const { answer, reject } = heldAnswer<string>();
    const { env } = stubEnv(() => answer);
    const { id, journal } = runAction(
      env,
      { name: 'Drain', hosts: ['n1'], reason: 'x', send: () => 'j-5' },
      'tom'
    );
    expect(id).toBe('j-5');
    reject(new Error('text too long'));
    expect(await journal).toBe('text too long');
  });

  it('gives the rejection as text when the journal refuses with something not an Error', async () => {
    const { env } = stubEnv(() => Promise.reject('store unreachable'));
    const { id, journal } = runAction(
      env,
      { name: 'Drain', hosts: ['n1'], reason: 'x', send: () => 'j-6' },
      'tom'
    );
    expect(id).toBe('j-6');
    expect(await journal).toBe('store unreachable');
  });

  it('gives the job id when the journal throws in the call: the pack has taken the action', async () => {
    const { env } = stubEnv(() => {
      throw new Error('store unreachable');
    });
    const { id, journal } = runAction(
      env,
      { name: 'Drain', hosts: ['n1'], reason: 'x', send: () => 'j-7' },
      'tom'
    );
    expect(id).toBe('j-7');
    expect(await journal).toBe('store unreachable');
  });
});

describe('runEnvOf', () => {
  it("records through the source's store, and gives its answer", async () => {
    const recordAction = vi.fn(() => Promise.resolve('j-9'));
    const act = { drain: vi.fn(() => 'j-1') } as unknown as Actions;
    const source = { act, store: { recordAction } } as unknown as DataSource;
    const env = runEnvOf(source);
    expect(env.act).toBe(act);
    await expect(env.record({ hosts: ['n1'], action: 'Drain', text: 'fan' }, 'tom')).resolves.toBe(
      'j-9'
    );
    expect(recordAction).toHaveBeenCalledWith(
      { hosts: ['n1'], action: 'Drain', text: 'fan' },
      'tom'
    );
  });

  it('reads when c211 left production from the source', () => {
    const source = createSimulatorSource(createWorld(Date.UTC(2026, 11, 11, 10)));
    const snap = source.getSnapshot();
    const input = (name: string) => ({
      detail: {
        ...wholeDetail(source.hostDetail(name)),
        host: snap.hosts.find((h) => h.name === name)!,
      },
      alerts: snap.alerts.filter((a) => a.host === name),
      events: snap.events.filter((e) => e.host === name),
      sources: snap.sources,
      reads: snap.reads,
      now: snap.now,
    });
    const c211 = leftProductionAt(input('c211'));
    expect(c211).not.toBeNull();
    const env = runEnvOf(source);
    expect(env.outSince(['c211'])).toBe(c211);
    // A host in production says nothing; the earliest of the rest wins.
    expect(leftProductionAt(input('c001'))).toBeNull();
    expect(env.outSince(['c001', 'c211'])).toBe(c211);
    expect(env.outSince(['c001'])).toBeNull();
    const c017 = leftProductionAt(input('c017'));
    expect(env.outSince(['c211', 'c017'])).toBe(Math.min(c211!, c017!));
  });

  it('gives Resume after End maintenance the start of the maintenance, not the later drain', () => {
    const HOUR = 3_600_000;
    const now = Date.UTC(2026, 11, 11, 10);
    const world = createWorld(now);
    // c211 went into maintenance 5 h ago, and was drained 2 h ago.
    host(world, 'c211').sup.maintenance!.since = now - 5 * HOUR;
    const env = runEnvOf(createSimulatorSource(world));
    const run = (name: string, send: (act: Actions) => string) =>
      runAction(env, { name, hosts: ['c211'], reason: '', send }, 'jdoe');
    run(actionName('supervision', 'maintenance stop'), (act) =>
      act.maintStop(['c211'], 'DIMM B2 swapped', 'jdoe')
    );
    // Out of maintenance, c211 is still drained: the packs say only when the drain began.
    run(actionName('slurm', 'resume'), (act) => act.resume(['c211'], 'jdoe'));
    const [resume, end] = world.bbui.entries;
    expect([end.action, end.outSince]).toEqual(['End maintenance', now - 5 * HOUR]);
    expect([resume.action, resume.outSince]).toEqual(['Resume', now - 5 * HOUR]);
  });
});
