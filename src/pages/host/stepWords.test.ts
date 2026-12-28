import { expect, it } from 'vitest';
import { hostFixture } from '../../data/fixtures/hosts';
import type { ProductionStep } from './production';
import { stepTitle } from './stepWords';

it('says that every probe passes, but for a step done with one that was not checked', () => {
  const { supervision } = hostFixture('c017').detail;
  const notChecked = { probes: supervision.probes.slice(0, 1), at: 1 };
  const title = (over: Partial<ProductionStep>) =>
    stepTitle({ id: 'probe', state: 'done', ...over });
  expect(title({ notChecked })).toBe('Probe now: no probe fails');
  expect(title({})).toBe('Probe now: every probe passes');
  expect(title({ state: 'todo', notChecked })).toBe('Probe now: every probe passes');
  expect(title({ id: 'resume' })).toBe('Resume in Slurm');
});
