import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PackCases } from './cases/situation.ts';
import { PACKS } from './registry.ts';
import { report } from './report.ts';
import type { Pack, Run } from './seen.ts';

// One full run of make lab-packs, so that make check holds the comparison and its exceptions
// together with no container. README, "Settling a difference", says how to record it again.
const file = (name: string) => readFileSync(new URL(`recorded/${name}`, import.meta.url), 'utf8');
const json = (name: string) => JSON.parse(file(name)) as Run;
const packOf = (name: Pack): PackCases => PACKS.find(({ pack }) => pack === name)!;

const reportOf = (
  { pack, expected, exceptions }: PackCases,
  change: (real: Run, lab: Run) => void = () => {}
) => {
  const [real, lab] = [json(`${pack}.real.json`), json(`${pack}.lab.json`)];
  change(real, lab);
  return report({
    source: 'recorded',
    real,
    lab,
    realLog: file('packs.log'),
    labLog: file('site.log'),
    expected,
    exceptions,
  });
};

describe.each(PACKS)('$pack', (pack) => {
  it('holds on a recorded run: each difference has its exception, each exception its difference', () => {
    const { text, ok } = reportOf(pack);
    expect(ok, text).toBe(true);
  });

  it('fails when an exception is taken away', () => {
    for (const gone of pack.exceptions) {
      const exceptions = pack.exceptions.filter((exception) => exception !== gone);
      const { ok } = reportOf({ ...pack, exceptions });
      expect(ok, `${gone.reason}: ${gone.path}`).toBe(false);
    }
  });
});

it('lets no other event pass for the Action event of the lab', () => {
  const { ok, text } = reportOf(packOf('supervision'), (_real, lab) => {
    const events = lab.seen.find((seen) => seen.case === 'gpu-hot/events')!.body as {
      kind: string;
    }[];
    events[1].kind = 'Error';
  });
  expect(ok).toBe(false);
  expect(text).toContain('Error event');
});

it('wants the series that says a host was never probed', () => {
  const { ok } = reportOf(packOf('supervision'), (real) => {
    const series = real.seen.find((seen) => seen.case === 'never/exporter')!.body as object;
    const unknown = Object.keys(series).find((name) => name.includes('state="unknown"'))!;
    Reflect.deleteProperty(series, unknown);
  });
  expect(ok).toBe(false);
});

it('has nothing more to give once a console is read to its end', () => {
  for (const side of ['real', 'lab']) {
    const { seen } = json(`operation.${side}.json`);
    // The same text on both sides would be no difference.
    expect(seen.find((one) => one.case === 'console/caught-up')?.body, side).toMatchObject({
      reset: false,
      text: '',
    });
  }
});

it('fails when the worker had read the power states before the first situation', () => {
  const { ok, text } = reportOf(packOf('operation'), (real) => {
    const answerOf = (name: string) => real.seen.find((seen) => seen.case === name)!;
    // Both ask about c001: here `never` gets what a worker that has started says, `on`.
    answerOf('never/summary').body = answerOf('healthy/summary').body;
  });
  expect(ok).toBe(false);
  expect(text).toContain('an exception matches nothing any more, remove it: never/summary');
});

it('fails when the Slurm worker had read the nodes before the first situation', () => {
  const { ok, text } = reportOf(packOf('slurm'), (real) => {
    const answerOf = (name: string) => real.seen.find((seen) => seen.case === name)!;
    // Both ask about c001.
    answerOf('never/hosts').body = answerOf('healthy/hosts').body;
  });
  expect(ok).toBe(false);
  expect(text).toContain('an exception matches nothing any more, remove it: never/hosts');
});

it("fails when a line of the federator's rule changes, or when neither side has read it", () => {
  const federator = packOf('cluster');
  const changed = reportOf(federator, (real) => {
    const { state } = real.seen.find((seen) => seen.case === 'page/rule')!.body as {
      state: string[];
    };
    state[state.indexOf('error + ok: error')] = 'error + ok: ok';
  });
  expect(changed.ok).toBe(false);
  expect(changed.text).toContain('real: "error + ok: ok"');
  const unread = reportOf(federator, (...sides) => {
    for (const side of sides) side.seen = side.seen.filter((seen) => seen.case !== 'page/rule');
  });
  expect(unread.ok).toBe(false);
  expect(unread.text).toContain('never ran: page/rule');
});
