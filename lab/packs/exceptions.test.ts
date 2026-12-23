import { expect, it } from 'vitest';
import type { Difference } from './compare.ts';
import { applyExceptions, type Exception } from './exceptions.ts';

const d: Difference = {
  case: 'gpu-hot/host',
  part: 'answer',
  path: 'body.probes.probes.ssh.args',
  real: 'missing',
  lab: 'object',
};
const e: Exception = {
  cases: ['gpu-hot/host'],
  part: 'answer',
  path: 'body.probes.probes.*.args',
  real: 'missing',
  lab: 'object',
  reason: 'r',
};
const left = (found: Difference, exception: Exception) =>
  applyExceptions([found], [exception]).left;

it('covers that difference only', () => {
  expect(left(d, e)).toEqual([]);
  expect(left({ ...d, lab: 'null' }, e)).toHaveLength(1);
  expect(left({ ...d, real: 'null' }, e)).toHaveLength(1);
  expect(left({ ...d, part: 'job' }, e)).toHaveLength(1);
  expect(left({ ...d, case: 'healthy/host' }, e)).toHaveLength(1);
  expect(left(d, { ...e, cases: ['gpu-hot/*'] })).toEqual([]);
});

it('takes * for one segment, never for several', () => {
  expect(left(d, { ...e, cases: ['*'], path: 'body.*' })).toHaveLength(1);
  expect(left(d, { ...e, cases: ['*/*'], path: 'body.*' })).toHaveLength(1);
  expect(left(d, { ...e, cases: ['*'] })).toHaveLength(1);
  expect(left(d, { ...e, cases: ['*/*'] })).toEqual([]);
});

it('gives back each case that matched nothing', () => {
  const both = { ...e, cases: ['gpu-hot/host', 'gone/host'] };
  expect(applyExceptions([d], [both]).unused).toEqual([{ exception: both, cases: 'gone/host' }]);
});
