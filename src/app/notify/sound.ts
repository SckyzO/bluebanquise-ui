// The alert sound, made with Web Audio: no file to ship or load.

const VOLUME = 0.2;
// A tone that starts or stops at full volume clicks: it fades in and out over this many seconds.
const FADE_S = 0.01;

/** One context for the page; null until the first gesture creates it. */
let context: AudioContext | null = null;

const supported = () => typeof AudioContext !== 'undefined';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

/**
 * Calls `listener` when the sound may have changed state: after an unlock, and when the browser
 * starts the context, which can come later. Made for `useSyncExternalStore`, with `soundState` as
 * the snapshot. Returns a function that stops listening.
 */
export function subscribeSound(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Creates or resumes the shared AudioContext. Call it in a gesture (a click, a pointerdown): one
 * created or resumed outside of it stays suspended. Firefox and Safari start the context in a later
 * task, so the promise resolves when the sound can play, or when the browser refuses: it never
 * rejects.
 */
export async function unlockSound(): Promise<void> {
  if (!supported()) return;
  try {
    context ??= new AudioContext();
  } catch {
    // The browser cannot make one now (too many contexts): the sound stays suspended, and the next
    // gesture tries again.
    return;
  }
  const ctx = context;
  notify();
  if (ctx.state === 'running') return;
  try {
    await ctx.resume();
  } catch {
    // Refused (no gesture): the sound stays suspended, and the next gesture tries again.
  }
  notify();
}

/** `suspended` until a gesture has started the sound, including before any context exists. */
export function soundState(): 'running' | 'suspended' | 'unsupported' {
  if (!supported()) return 'unsupported';
  return context?.state === 'running' ? 'running' : 'suspended';
}

// The events that count as a gesture (MDN, "User activation"): pointerdown for a mouse only,
// pointerup for a touch or a pen, keydown for a keyboard.
const GESTURES = ['pointerdown', 'pointerup', 'keydown'] as const;

/**
 * Starts the sound at a gesture anywhere on the page, as after a reload. The listeners stay until
 * the sound runs: a gesture the browser does not count (a touch's pointerdown, Escape) leaves it
 * suspended, and the context starts asynchronously, so the next gesture is the one that sees it
 * running. Returns a function that stops listening.
 */
export function unlockSoundOnGesture(): () => void {
  const stop = () => {
    for (const type of GESTURES) document.removeEventListener(type, onGesture, true);
  };
  const onGesture = () => {
    void unlockSound();
    if (soundState() === 'running') stop();
  };
  if (soundState() !== 'suspended') return stop;
  for (const type of GESTURES) document.addEventListener(type, onGesture, true);
  return stop;
}

function tone(ctx: AudioContext, frequency: number, start: number, duration: number) {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(VOLUME, start + FADE_S);
  gain.gain.setValueAtTime(VOLUME, start + duration - FADE_S);
  gain.gain.linearRampToValueAtTime(0, start + duration);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + duration);
}

/**
 * Critical: two short high tones. Warning: one lower, longer tone. `offset` delays the start by that
 * many seconds, so that sounds played together come one after the other instead of adding up into
 * one loud tone. Silent until a gesture has started the sound: tones queued on a suspended context
 * would all play late, at the next click.
 */
export function playAlertSound(worst: 'critical' | 'warning', offset = 0): void {
  if (context === null || context.state !== 'running') return;
  const now = context.currentTime + offset;
  if (worst === 'critical') {
    tone(context, 880, now, 0.12);
    tone(context, 880, now + 0.2, 0.12);
  } else {
    tone(context, 440, now, 0.3);
  }
}
