import { describe, expect, it } from 'vitest';
import type { Identity, StoreRole } from '../data/source';
import { StoreError } from './errors';
import { needReader, needWriter, readsText } from './roles';

const akim = (role: StoreRole): Identity => ({ user: 'akim', role });

describe('the role filter', () => {
  it('a viewer reads no free text, an operator and an admin do', () => {
    expect(readsText('viewer')).toBe(false);
    expect(readsText('operator')).toBe(true);
    expect(readsText('admin')).toBe(true);
  });

  it.each([
    ['needWriter', needWriter],
    ['needReader', needReader],
  ])("%s refuses a viewer in the packs' words, and nobody else", (_name, need) => {
    expect(() => need(akim('viewer'))).toThrow(
      new StoreError('forbidden', 'operator level needed, akim is viewer')
    );
    expect(() => need(akim('operator'))).not.toThrow();
    expect(() => need(akim('admin'))).not.toThrow();
  });
});
