import { beforeEach, describe, expect, it } from 'vitest';
import { createWorld, type SimLog, type World } from '../../src/sim/world';
import { createLogFollower } from './logs';
import { createWorldRef } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

let w: World;

// Pushes a line as `genLogs` does: at the end, the log cut from the front at the cap.
function push(n: number): SimLog {
  const line: SimLog = {
    ts: NOW + n,
    host: 'c001',
    unit: 'sshd',
    level: 'info',
    text: `line ${n}`,
  };
  w.logs.push(line);
  if (w.logs.length > w.caps.logs) w.logs.splice(0, w.logs.length - w.caps.logs);
  return line;
}

const texts = (lines: SimLog[]) => lines.map((line) => line.text);

beforeEach(() => {
  w = createWorld(NOW);
  w.logs.length = 0;
});

describe('the log follower', () => {
  it('gives nothing of what came before it', () => {
    push(1);
    push(2);
    const follow = createLogFollower(() => w);
    expect(follow()).toEqual([]);
  });

  it('gives the new lines, oldest first, then nothing more', () => {
    push(0);
    const follow = createLogFollower(() => w);
    push(1);
    push(2);
    push(3);
    expect(texts(follow())).toEqual(['line 1', 'line 2', 'line 3']);
    expect(follow()).toEqual([]);
  });

  it('gives every line held once the last one given has left the capped log', () => {
    w.caps.logs = 5;
    push(0);
    const follow = createLogFollower(() => w);
    for (let n = 1; n <= 7; n++) push(n);
    expect(texts(follow())).toEqual(['line 3', 'line 4', 'line 5', 'line 6', 'line 7']);
  });

  it('gives nothing of an empty log, then the first lines', () => {
    const follow = createLogFollower(() => w);
    expect(follow()).toEqual([]);
    push(1);
    expect(texts(follow())).toEqual(['line 1']);
  });
});

describe('the log follower over a renewed world', () => {
  it("passes over the new world's lines, then gives its new ones and none of the old", () => {
    const ref = createWorldRef(w);
    push(0);
    const follow = createLogFollower(ref.get);
    push(1);
    expect(texts(follow())).toEqual(['line 1']);
    const old = w;
    w = ref.renew(NOW + 5000);
    w.logs.length = 0;
    push(7);
    expect(follow()).toEqual([]);
    push(8);
    push(9);
    old.logs.push({ ts: NOW, host: 'c001', unit: 'sshd', level: 'info', text: 'old line' });
    expect(texts(follow())).toEqual(['line 8', 'line 9']);
    expect(follow()).toEqual([]);
  });
});
