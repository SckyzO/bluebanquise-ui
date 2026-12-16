import { describe, expect, it, vi } from 'vitest';
import { actionName } from './actionNames';
import { runAction, runEnvOf, type ActionRecord, type RunActionEnv } from './runAction';
import type { Actions, DataSource } from './source';

function stubEnv(record?: RunActionEnv['record']) {
  const act = { drain: vi.fn(() => 'j-1') } as unknown as Actions;
  const recorded: Array<[ActionRecord, string]> = [];
  const env: RunActionEnv = {
    act,
    record: record ?? ((entry, user) => void recorded.push([entry, user])),
  };
  return { env, recorded };
}

describe('runAction', () => {
  it('sends, then records who, what, which nodes and why', () => {
    const { env, recorded } = stubEnv();
    const result = runAction(
      env,
      {
        name: 'Drain',
        hosts: ['n1', 'n2'],
        reason: 'fan',
        send: (act) => act.drain(['n1', 'n2'], 'fan', 'tom'),
      },
      'tom'
    );
    expect(result).toEqual({ id: 'j-1', journalError: null });
    expect(recorded).toEqual([[{ hosts: ['n1', 'n2'], action: 'Drain', text: 'fan' }, 'tom']]);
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

  it('writes no entry for Probe now', () => {
    const { env, recorded } = stubEnv();
    const result = runAction(
      env,
      { name: actionName('supervision', 'probe'), hosts: ['n1'], reason: '', send: () => 'j-2' },
      'tom'
    );
    expect(result.id).toBe('j-2');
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

  it('keeps the job id and gives the reason when the journal refuses the entry', () => {
    const { env } = stubEnv(() => {
      throw new Error('text too long');
    });
    expect(
      runAction(env, { name: 'Drain', hosts: ['n1'], reason: 'x', send: () => 'j-5' }, 'tom')
    ).toEqual({
      id: 'j-5',
      journalError: 'text too long',
    });
  });
});

describe('runEnvOf', () => {
  it("records through the source's store", () => {
    const recordAction = vi.fn(() => 'j-9');
    const act = { drain: vi.fn(() => 'j-1') } as unknown as Actions;
    const source = { act, store: { recordAction } } as unknown as DataSource;
    const env = runEnvOf(source);
    expect(env.act).toBe(act);
    env.record({ hosts: ['n1'], action: 'Drain', text: 'fan' }, 'tom');
    expect(recordAction).toHaveBeenCalledWith(
      { hosts: ['n1'], action: 'Drain', text: 'fan' },
      'tom'
    );
  });
});
