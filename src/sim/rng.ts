// Seeded PRNG: the simulator draws every random number from one of these, never from Math.random,
// so the same seed gives the same demo.

/** A random number generator: each call gives a number in [0, 1). */
export type Rng = () => number;

/** mulberry32, a 32-bit generator: fast, and good enough for a demo. */
export function mulberry32(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An integer in [min, max]. */
export function int(rand: Rng, min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

/** Lower-case hexadecimal digits, e.g. the id of a job. */
export function hex(rand: Rng, digits: number): string {
  let out = '';
  for (let i = 0; i < digits; i++) out += '0123456789abcdef'[int(rand, 0, 15)];
  return out;
}

/** A random (version 4) UUID, as Python's uuid.uuid4 writes it: the id of an Operation job. */
export function uuid(rand: Rng): string {
  const digits = hex(rand, 32).split('');
  digits[12] = '4';
  digits[16] = '89ab'[int(rand, 0, 3)];
  const text = digits.join('');
  return [
    text.slice(0, 8),
    text.slice(8, 12),
    text.slice(12, 16),
    text.slice(16, 20),
    text.slice(20),
  ].join('-');
}

/** One of the items of a list. */
export function pick<T>(rand: Rng, items: readonly T[]): T {
  return items[int(rand, 0, items.length - 1)];
}
