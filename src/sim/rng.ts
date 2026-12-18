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

/** Lower-case hexadecimal digits, e.g. the client id of a Lustre line. */
export function hex(rand: Rng, digits: number): string {
  let out = '';
  for (let i = 0; i < digits; i++) out += '0123456789abcdef'[int(rand, 0, 15)];
  return out;
}

// 32 hexadecimal digits as uuid.uuid4 writes them: the version digit is 4, the variant digit 8, 9, a
// or b (`variant`, 0 to 3), then 8-4-4-4-12.
function asUuid4(hexDigits: string, variant: number): string {
  const digits = hexDigits.split('');
  digits[12] = '4';
  digits[16] = '89ab'[variant];
  const text = digits.join('');
  return [
    text.slice(0, 8),
    text.slice(8, 12),
    text.slice(12, 16),
    text.slice(16, 20),
    text.slice(20),
  ].join('-');
}

/** A random (version 4) UUID, as Python's uuid.uuid4 writes it: the id of an Operation job. */
export function uuid(rand: Rng): string {
  const digits = hex(rand, 32);
  return asUuid4(digits, int(rand, 0, 3));
}

/**
 * The same, from six numbers of `rand`: the id of a Supervision or Slurm job, and of the jobs the
 * baseline holds. A number of mulberry32 is a 32-bit word over 2^32, so the first four give the 128
 * bits, and the variant keeps the two low bits of its digit, as uuid.uuid4 does. The last two are
 * drawn only so that such a job takes six numbers of the world: what the world draws after it,
 * which the scenarios are written against, stays where it is.
 */
export function uuidFromSix(rand: Rng): string {
  const words = Array.from({ length: 6 }, () => Math.floor(rand() * 2 ** 32));
  const digits = words
    .slice(0, 4)
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
  return asUuid4(digits, parseInt(digits[16], 16) % 4);
}

/** One of the items of a list. */
export function pick<T>(rand: Rng, items: readonly T[]): T {
  return items[int(rand, 0, items.length - 1)];
}
