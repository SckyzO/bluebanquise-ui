import { describe, expect, it } from 'vitest';
import type { Identity, StoreRole } from '../data/source';
import { StoreError } from './errors';
import { needAdmin, needReader, needWriter, readsText } from './roles';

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

  it("needAdmin refuses the others in the packs' words", () => {
    const refused = (role: StoreRole) =>
      new StoreError('forbidden', `admin level needed, akim is ${role}`);
    expect(() => needAdmin(akim('viewer'))).toThrow(refused('viewer'));
    expect(() => needAdmin(akim('operator'))).toThrow(refused('operator'));
    expect(() => needAdmin(akim('admin'))).not.toThrow();
  });
});
