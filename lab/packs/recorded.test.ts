import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { expectedOf, SITUATIONS } from './cases/supervision.ts';
import { SUPERVISION, type Exception } from './exceptions.ts';
import { report } from './report.ts';
import type { Run } from './seen.ts';

// One full run of make lab-packs, so that make check holds the comparison and its exceptions
// together with no container. README, "Settling a difference", says how to record it again.
const file = (name: string) => readFileSync(new URL(`recorded/${name}`, import.meta.url), 'utf8');
const json = (name: string) => JSON.parse(file(name)) as Run;

const reportWith = (exceptions: Exception[], change: (real: Run, lab: Run) => void = () => {}) => {
  const [real, lab] = [json('supervision.real.json'), json('supervision.lab.json')];
  change(real, lab);
  return report({
    source: 'recorded',
    real,
    lab,
    realLog: file('packs.log'),
    labLog: file('site.log'),
    expected: expectedOf(SITUATIONS),
    exceptions,
  });
};

it('holds on a recorded run: each difference has its exception, each exception its difference', () => {
  const { text, ok } = reportWith(SUPERVISION);
  expect(ok, text).toBe(true);
});

it('fails when an exception is taken away', () => {
  for (const gone of SUPERVISION) {
    const { ok } = reportWith(SUPERVISION.filter((exception) => exception !== gone));
    expect(ok, `${gone.reason}: ${gone.path}`).toBe(false);
  }
});

it('lets no other event pass for the Action event of the lab', () => {
  const { ok, text } = reportWith(SUPERVISION, (_real, lab) => {
    const events = lab.seen.find((seen) => seen.case === 'klog/events')!.body as { kind: string }[];
    events[1].kind = 'Error';
  });
  expect(ok).toBe(false);
  expect(text).toContain('Error event');
});

it('wants the series that says a host was never probed', () => {
  const { ok } = reportWith(SUPERVISION, (real) => {
    const series = real.seen.find((seen) => seen.case === 'never/exporter')!.body as object;
    const unknown = Object.keys(series).find((name) => name.includes('state="unknown"'))!;
    Reflect.deleteProperty(series, unknown);
  });
  expect(ok).toBe(false);
});
