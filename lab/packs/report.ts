// What make lab-packs prints: the differences that have no exception, the exceptions that match
// nothing, and the cases that did not run as they say. Any of them fails the run.
import { auditByCase } from './audit.ts';
import { compare, type Difference } from './compare.ts';
import { applyExceptions, type Exception } from './exceptions.ts';
import type { Run, Seen } from './seen.ts';

export interface Expected {
  /** The status the real pack must give. */
  status?: number;
  /** Per probe, what both outputs must name. The real one must, or the case does not do what it says. */
  names?: Record<string, RegExp>;
}

const keyOf = (seen: Seen): string => `${seen.case} ${seen.part}`;
const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;

/** What a probe printed, on both of its outputs. */
function outputOf(seen: Seen, probe: string): string {
  type Output = { stdout?: string; stderr?: string };
  const body = seen.body as { probes?: { probes?: Record<string, Output> } | null } | null;
  const output = body?.probes?.probes?.[probe];
  return `${output?.stdout ?? ''}\n${output?.stderr ?? ''}`;
}

export function report(input: {
  source: string;
  real: Run;
  lab: Run;
  realLog: string;
  labLog: string;
  expected: Map<string, Expected>;
  exceptions: Exception[];
}): { text: string; ok: boolean } {
  const { real, lab, expected } = input;
  const problems: string[] = [];
  const found: Difference[] = [];

  if (real.failure !== null) problems.push(`the real side stopped: ${real.failure}`);
  if (lab.failure !== null) problems.push(`the lab side stopped: ${lab.failure}`);

  const realSeen = new Map(real.seen.map((seen) => [keyOf(seen), seen]));
  const labSeen = new Map(lab.seen.map((seen) => [keyOf(seen), seen]));
  const only = (ones: Map<string, Seen>, others: Map<string, Seen>): string => {
    const cases = [...ones].filter(([key]) => !others.has(key)).map(([, seen]) => seen.case);
    return [...new Set(cases)].join(', ');
  };
  const onlyReal = only(realSeen, labSeen);
  const onlyLab = only(labSeen, realSeen);
  if (onlyReal) problems.push(`only the real pack answered: ${onlyReal}`);
  if (onlyLab) problems.push(`only the lab answered: ${onlyLab}`);
  const ran = new Set([...real.seen, ...lab.seen].map((seen) => seen.case));
  const never = [...expected.keys()].filter((name) => !ran.has(name));
  if (never.length > 0) problems.push(`never ran: ${never.join(', ')}`);

  // The real side first: two identical failures are no match.
  for (const seen of real.seen) {
    if (seen.part !== 'answer') continue;
    const wrong = (what: string) =>
      problems.push(`${seen.case}: the case does not do what it says: ${what}`);
    const { status, names = {} } = expected.get(seen.case) ?? {};
    if (status !== undefined && seen.status !== status) {
      wrong(`status ${seen.status}, ${status} expected`);
    }
    const other = labSeen.get(keyOf(seen));
    for (const [probe, cause] of Object.entries(names)) {
      if (!cause.test(outputOf(seen, probe))) {
        wrong(`${probe} does not name ${cause}`);
      } else if (other && !cause.test(outputOf(other, probe))) {
        found.push({
          case: seen.case,
          part: 'answer',
          path: `body.probes.probes.${probe}.output`,
          real: `names ${cause}`,
          lab: `does not name ${cause}`,
        });
      }
    }
  }

  for (const [key, seen] of realSeen) {
    const other = labSeen.get(key);
    if (other) found.push(...compare(seen, other));
  }
  const realAudit = auditByCase(input.realLog);
  const labAudit = auditByCase(input.labLog);
  const hostOf = (run: Run, name: string) => run.seen.find((seen) => seen.case === name)?.host;
  for (const name of new Set([...realAudit.keys(), ...labAudit.keys()])) {
    const [realHost, labHost] = [hostOf(real, name), hostOf(lab, name)];
    // A case that only one side has is a problem of its own, above.
    if (realHost === undefined || labHost === undefined) continue;
    const lines = { case: name, part: 'audit' as const };
    found.push(
      ...compare(
        { ...lines, host: realHost, body: realAudit.get(name) ?? [] },
        { ...lines, host: labHost, body: labAudit.get(name) ?? [] }
      )
    );
  }

  const { left, unused } = applyExceptions(found, input.exceptions);
  const text = [`lab-packs: ${real.pack}, ${input.source}`, ...problems];
  // The same difference in several cases is shown once.
  const groups = new Map<string, Difference[]>();
  for (const difference of left) {
    const { part, path, real: a, lab: b } = difference;
    const key = JSON.stringify([part, path, a, b]);
    groups.set(key, [...(groups.get(key) ?? []), difference]);
  }
  for (const group of groups.values()) {
    const [{ part, path, real: a, lab: b }] = group;
    text.push(
      '',
      group.map((difference) => difference.case).join(', '),
      `  ${part} ${path}`,
      `    real: ${a}`,
      `    lab:  ${b}`
    );
  }
  for (const { exception, cases } of unused) {
    text.push(
      '',
      `an exception matches nothing any more, remove it: ${cases}, ${exception.part} ${exception.path}`,
      `    real: ${exception.real}`,
      `    lab:  ${exception.lab}`,
      `    reason: ${exception.reason}`
    );
  }
  const covered = found.length - left.length;
  text.push(
    '',
    `${count(covered, 'difference')} covered by ${count(input.exceptions.length, 'exception')}, ${left.length} new, ${unused.length} to remove, ${count(problems.length, 'problem')}`
  );
  return {
    text: text.join('\n'),
    ok: problems.length === 0 && left.length === 0 && unused.length === 0,
  };
}

// node lab/packs/report.ts <folder>: the report on the run that ask.ts and packs.sh left there.
if (import.meta.main) {
  // Loaded here, as only the program needs them.
  const { readFileSync } = await import('node:fs');
  const { SITUATIONS, expectedOf } = await import('./cases/supervision.ts');
  const { SUPERVISION } = await import('./exceptions.ts');
  const read = (name: string) => readFileSync(`${process.argv[2]}/${name}`, 'utf8');
  const { text, ok } = report({
    source: process.env.LAB_PACKS_SOURCE ?? 'unknown source',
    real: JSON.parse(read('real.json')) as Run,
    lab: JSON.parse(read('lab.json')) as Run,
    realLog: read('packs.log'),
    labLog: read('site.log'),
    expected: expectedOf(SITUATIONS),
    exceptions: SUPERVISION,
  });
  console.log(text);
  if (!ok) process.exitCode = 1;
}
