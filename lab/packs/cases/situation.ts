// What the cases of a pack are made of, and how they are asked: the same situations on the real pack
// and on the lab, in the same order.
import type { Client, Step } from '../client.ts';
import type { Exception } from '../exceptions.ts';
import type { Expected } from '../report.ts';
import type { Pack, Part, Run, Side } from '../seen.ts';

type OnEach<C> = Record<Side, (c: C) => Promise<void>>;

export interface Case<C extends Client> {
  name: string;
  step: Step;
  /** Run before the request, outside the case's marks. */
  before?: OnEach<C>;
  /** The answer lists hosts, and must have the case's own. */
  listed?: true;
}
export interface Situation<C extends Client> {
  name: string;
  real: { host: string; prepare: (c: C) => Promise<void> };
  lab: { host: string; prepare: (c: C) => Promise<void> };
  /** Run before the reads. */
  first?: Case<C>[];
  /** What the pack's `read` records, after `first`: everything by default, nothing, or the events alone. */
  reads?: false | 'events';
  /** The kinds of the events the real pack writes, none by default. */
  events?: string[];
  /** Run after the reads. */
  cases?: Case<C>[];
  /** Per probe, the cause that its output must name. */
  names?: Record<string, RegExp>;
  /**
   * Always run last, even when `prepare`, a `before` or a case has thrown. The first failure is the
   * one reported.
   */
  after?: OnEach<C>;
}

/** A pack, as ask.ts asks it and report.ts reads it. */
export interface PackCases {
  pack: Pack;
  ask(side: Side): Promise<Run>;
  expected: Map<string, Expected>;
  exceptions: Exception[];
}

/**
 * The situations of a pack on the client's side, in order. A failure stops them, and is in the run
 * with what was seen until then. It does not reject: the other packs and the other side go on.
 */
export async function askPack<C extends Client>(
  pack: Pack,
  client: C,
  situations: Situation<C>[],
  read?: (c: C, situation: Situation<C>, host: string) => Promise<void>
): Promise<Run> {
  const { side, seen } = client;
  const failures: string[] = [];
  const fail = (doing: string, error: unknown) => {
    failures.push(`${doing}: ${(error as Error).message}`);
    console.error(`${pack}, ${side}, ${doing}:`, error);
  };
  for (const situation of situations) {
    const { name, first = [], cases = [], after } = situation;
    const { host, prepare } = situation[side];
    let doing = `preparing ${name}`;
    const run = async (ones: Case<C>[]) => {
      for (const one of ones) {
        doing = `preparing ${name}/${one.name}`;
        await one.before?.[side](client);
        doing = `asking ${name}`;
        await client.run(`${name}/${one.name}`, host, one.step);
      }
    };
    try {
      await prepare(client);
      await run(first);
      doing = `asking ${name}`;
      await read?.(client, situation, host);
      await run(cases);
    } catch (error) {
      fail(doing, error);
    }
    try {
      await after?.[side](client);
    } catch (error) {
      fail(`after ${name}`, error);
    }
    if (failures.length > 0) break;
  }
  return { pack, side, seen, failure: failures[0] ?? null };
}

/** Every pack on one side, one after the other: they share its hosts. */
export async function askAll(packs: readonly PackCases[], side: Side): Promise<Run[]> {
  const runs: Run[] = [];
  for (const pack of packs) runs.push(await pack.ask(side));
  return runs;
}

/** What each case must give, by its name. What the pack's `read` records is not in it. */
export function expectedCases<C extends Client>(situations: Situation<C>[]): Map<string, Expected> {
  const expected = new Map<string, Expected>();
  for (const { name, first = [], cases = [] } of situations) {
    for (const { name: caseName, step, listed } of [...first, ...cases]) {
      const parts: Part[] = ['answer'];
      if (step.follow) parts.push('job');
      if (!['GET', 'HEAD', 'OPTIONS'].includes(step.method)) parts.push('audit');
      const { status } = step;
      expected.set(`${name}/${caseName}`, { status, parts, ...(listed && { listed }) });
    }
  }
  return expected;
}
