import { afterEach, describe, expect, it, vi } from 'vitest';

type FakeOscillator = {
  frequency: { value: number };
  start: (at: number) => void;
  stop: (at: number) => void;
  startedAt: number;
  stoppedAt: number;
};

// Web Audio as far as the sound uses it. `resume` starts the context unless `stuck` says the
// browser keeps it suspended (no gesture).
class FakeAudioContext {
  static made: FakeAudioContext[] = [];
  static stuck = false;
  // When set, `resume` starts the context only once this promise resolves: Firefox and Safari start
  // it in a later task.
  static gate: Promise<void> | null = null;
  state: AudioContextState = 'suspended';
  currentTime = 5;
  destination = {};
  oscillators: FakeOscillator[] = [];
  resume = vi.fn(() => {
    const start = () => {
      if (!FakeAudioContext.stuck) this.state = 'running';
    };
    if (FakeAudioContext.gate === null) {
      start();
      return Promise.resolve();
    }
    return FakeAudioContext.gate.then(start);
  });

  constructor() {
    FakeAudioContext.made.push(this);
  }

  createGain() {
    const param = { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
    return { gain: param, connect: (node: unknown) => node };
  }

  createOscillator() {
    const osc: FakeOscillator = {
      frequency: { value: 0 },
      startedAt: NaN,
      stoppedAt: NaN,
      start: (at) => {
        osc.startedAt = at;
      },
      stop: (at) => {
        osc.stoppedAt = at;
      },
    };
    this.oscillators.push(osc);
    return { ...osc, connect: (node: unknown) => node, type: 'sine' };
  }
}

// The shared context lives in the module: each test starts from a fresh copy of it.
async function freshSound() {
  vi.resetModules();
  return import('./sound');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  FakeAudioContext.made = [];
  FakeAudioContext.stuck = false;
  FakeAudioContext.gate = null;
});

describe('the alert sound', () => {
  it('is unsupported without Web Audio, and then does nothing', async () => {
    const sound = await freshSound();
    expect(sound.soundState()).toBe('unsupported');
    expect(() => {
      sound.unlockSound();
      sound.playAlertSound('critical');
    }).not.toThrow();
  });

  it('waits for a gesture, then shares one running context', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const sound = await freshSound();
    expect(sound.soundState()).toBe('suspended');
    sound.playAlertSound('critical');
    // Nothing is created outside a gesture: a context made there would start suspended.
    expect(FakeAudioContext.made).toHaveLength(0);

    sound.unlockSound();
    expect(FakeAudioContext.made).toHaveLength(1);
    expect(FakeAudioContext.made[0].resume).toHaveBeenCalledTimes(1);
    expect(sound.soundState()).toBe('running');

    sound.unlockSound();
    expect(FakeAudioContext.made).toHaveLength(1);
    expect(FakeAudioContext.made[0].resume).toHaveBeenCalledTimes(1);
  });

  it('unlockSound resolves once the context runs, when the browser starts it in a later task', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    let start!: () => void;
    FakeAudioContext.gate = new Promise((resolve) => (start = resolve));
    const sound = await freshSound();
    const unlocked = vi.fn();
    void sound.unlockSound().then(unlocked);
    await Promise.resolve();
    expect(sound.soundState()).toBe('suspended');
    expect(unlocked).not.toHaveBeenCalled();
    // Still suspended: the sound plays nothing yet.
    sound.playAlertSound('critical');
    expect(FakeAudioContext.made[0].oscillators).toHaveLength(0);

    start();
    await vi.waitFor(() => expect(unlocked).toHaveBeenCalled());
    expect(sound.soundState()).toBe('running');
    sound.playAlertSound('critical');
    expect(FakeAudioContext.made[0].oscillators).toHaveLength(2);
  });

  it('a refused resume does not become an unhandled rejection', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    FakeAudioContext.gate = Promise.reject(new Error('NotAllowedError'));
    const sound = await freshSound();
    await expect(sound.unlockSound()).resolves.toBeUndefined();
    expect(sound.soundState()).toBe('suspended');
  });

  it('stays suspended, and does not reject, when the browser cannot build a context', async () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new DOMException('too many contexts', 'NotSupportedError');
        }
      }
    );
    const sound = await freshSound();
    await expect(sound.unlockSound()).resolves.toBeUndefined();
    expect(sound.soundState()).toBe('suspended');
    expect(() => sound.playAlertSound('critical')).not.toThrow();
  });

  it('plays nothing while the browser keeps the context suspended', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    FakeAudioContext.stuck = true;
    const sound = await freshSound();
    sound.unlockSound();
    expect(sound.soundState()).toBe('suspended');
    sound.playAlertSound('critical');
    expect(FakeAudioContext.made[0].oscillators).toHaveLength(0);
    // The next gesture tries again.
    sound.unlockSound();
    expect(FakeAudioContext.made[0].resume).toHaveBeenCalledTimes(2);
  });

  it('critical is two short high tones, warning one lower tone', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const sound = await freshSound();
    sound.unlockSound();
    const context = FakeAudioContext.made[0];

    sound.playAlertSound('critical');
    const [first, second] = context.oscillators;
    expect(context.oscillators).toHaveLength(2);
    expect(first.startedAt).toBe(context.currentTime);
    expect(second.frequency.value).toBe(first.frequency.value);
    for (const tone of [first, second]) {
      expect(tone.stoppedAt - tone.startedAt).toBeGreaterThan(0);
      expect(tone.stoppedAt - tone.startedAt).toBeLessThanOrEqual(0.2);
    }
    // Two tones, not one long one: a silence between them.
    expect(second.startedAt).toBeGreaterThan(first.stoppedAt);

    sound.playAlertSound('warning');
    expect(context.oscillators).toHaveLength(3);
    expect(context.oscillators[2].frequency.value).toBeLessThan(first.frequency.value);
  });
  it('a sound given an offset starts that many seconds later', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const sound = await freshSound();
    sound.unlockSound();
    const context = FakeAudioContext.made[0];
    sound.playAlertSound('critical', 0);
    sound.playAlertSound('critical', 0.6);
    const [a1, a2, b1, b2] = context.oscillators;
    expect(context.oscillators).toHaveLength(4);
    expect(a1.startedAt).toBe(context.currentTime);
    expect(b1.startedAt - a1.startedAt).toBeCloseTo(0.6);
    expect(b2.startedAt - a2.startedAt).toBeCloseTo(0.6);
    // The first sound is over before the second starts.
    expect(b1.startedAt).toBeGreaterThan(a2.stoppedAt);
  });
});

const gesture = (type: string) => document.body.dispatchEvent(new Event(type, { bubbles: true }));

describe('unlockSoundOnGesture', () => {
  it.each(['pointerdown', 'pointerup', 'keydown'])('a %s starts the sound', async (type) => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const sound = await freshSound();
    const stop = sound.unlockSoundOnGesture();
    gesture(type);
    expect(sound.soundState()).toBe('running');
    stop();
  });

  it('the listeners stay until the sound runs, then go', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    FakeAudioContext.stuck = true;
    const sound = await freshSound();
    sound.unlockSoundOnGesture();
    // A gesture the browser does not count (a touch's pointerdown, Escape) leaves it suspended.
    gesture('pointerdown');
    const context = FakeAudioContext.made[0];
    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(sound.soundState()).toBe('suspended');

    FakeAudioContext.stuck = false;
    gesture('pointerup');
    expect(context.resume).toHaveBeenCalledTimes(2);
    expect(sound.soundState()).toBe('running');

    // Gone: a context suspended again later is not resumed by a gesture.
    context.state = 'suspended';
    for (const type of ['pointerdown', 'pointerup', 'keydown']) gesture(type);
    expect(context.resume).toHaveBeenCalledTimes(2);
  });

  it('the returned function stops listening', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const sound = await freshSound();
    sound.unlockSoundOnGesture()();
    gesture('keydown');
    expect(FakeAudioContext.made).toHaveLength(0);
  });

  it('does not listen when the sound already runs, or without Web Audio', async () => {
    const add = vi.spyOn(document, 'addEventListener');
    const unsupported = await freshSound();
    unsupported.unlockSoundOnGesture();
    expect(add).not.toHaveBeenCalled();

    vi.stubGlobal('AudioContext', FakeAudioContext);
    const sound = await freshSound();
    sound.unlockSound();
    sound.unlockSoundOnGesture();
    expect(add).not.toHaveBeenCalled();
  });

  it('tells its subscribers when the sound starts running', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    FakeAudioContext.stuck = true;
    const sound = await freshSound();
    const listener = vi.fn();
    const stop = sound.subscribeSound(listener);
    sound.unlockSound();
    expect(sound.soundState()).toBe('suspended');

    // The browser starts the context later, after the gesture: the promise of resume() says so.
    const context = FakeAudioContext.made[0];
    context.resume.mockImplementation(() =>
      Promise.resolve().then(() => {
        context.state = 'running';
      })
    );
    listener.mockClear();
    sound.unlockSound();
    await vi.waitFor(() => expect(sound.soundState()).toBe('running'));
    expect(listener).toHaveBeenCalled();

    stop();
    listener.mockClear();
    sound.unlockSound();
    expect(listener).not.toHaveBeenCalled();
  });
});
