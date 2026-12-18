import { describe, expect, it } from 'vitest';
import { mulberry32, uuid, uuidFromSix } from './rng';

// The 32-bit words a generator gives, one per call, as mulberry32 gives them: word / 2^32.
function words(list: number[]) {
  let drawn = 0;
  const rand = () => list[drawn++] / 2 ** 32;
  return { rand, drawn: () => drawn };
}

describe('uuid', () => {
  it('draws 33 numbers: one a digit, one for the variant', () => {
    let drawn = 0;
    const rand = () => (drawn++ === 32 ? 0.75 : 0);
    expect(uuid(rand)).toBe('00000000-0000-4000-b000-000000000000');
    expect(drawn).toBe(33);
  });
});

describe('uuidFromSix', () => {
  it('writes the first four words as Python writes uuid.UUID(int=…, version=4)', () => {
    const w = words([0x01234567, 0x89abcdef, 0xfedcba98, 0x76543210, 0xdeadbeef, 0xcafebabe]);
    expect(uuidFromSix(w.rand)).toBe('01234567-89ab-4def-bedc-ba9876543210');
    expect(w.drawn()).toBe(6);
  });

  it('keeps the leading zeros of a word, and the two low bits of the variant', () => {
    const w = words([0, 0x00000fff, 0x40000000, 0, 0, 0]);
    expect(uuidFromSix(w.rand)).toBe('00000000-0000-4fff-8000-000000000000');
  });

  it('gives ids that valid_job_id of the packs takes, all different', () => {
    const rand = mulberry32(20261211);
    const ids = Array.from({ length: 1000 }, () => uuidFromSix(rand));
    for (const id of ids) {
      // valid_job_id: str(uuid.UUID(job_id)) == job_id, so lower case, 8-4-4-4-12, nothing more.
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
});
