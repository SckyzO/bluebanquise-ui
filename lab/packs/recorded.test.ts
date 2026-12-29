import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PackCases } from './cases/situation.ts';
import { USER_INTERFACE } from './exceptions.ts';
import { PACKS, packsFrom } from './registry.ts';
import { report } from './report.ts';
import type { Pack, Run } from './seen.ts';

// One full run of make lab-packs, so that make check holds the comparison and its exceptions
// together with no container. wiki/develop/real-packs.md, "Settling a difference", says how to record
// it again.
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

// The run is of bluebanquise. What user_interface adds, as its packs gave it on 2026-12-27, is written
// here on top of it, so that make check holds its exceptions too.
describe.each(packsFrom('user_interface'))('$pack of user_interface', (pack) => {
  type Body = Record<string, unknown>;
  const HTML = 'text/html; charset=utf-8';
  const JSON_TYPE = 'application/json';
  const login = (name: string, status: number, body: unknown, headers = {}) => ({
    case: `login/${name}`,
    part: 'answer' as const,
    host: 'c001',
    status,
    headers: { 'content-type': typeof body === 'string' ? HTML : JSON_TYPE, ...headers },
    body,
  });
  const refused = (name: string) =>
    login(name, 401, 'Authentication required\n', {
      'www-authenticate': 'Basic realm="BlueBanquise"',
    });
  const add = (real: Run, lab: Run) => {
    for (const { case: name, part, body } of real.seen) {
      if (part !== 'answer') continue;
      if (name.endsWith('/summary') && !name.startsWith('protocol/')) {
        Object.assign(body as Body, { collection: '0.1.0', bluebanquise: null });
        (body as { cluster: Body }).cluster.facts =
          name === 'ctld/summary' ? [] : [{ label: 'ok', state: 'ok', value: 3 }];
      }
      const { probes } = body as { probes?: Body | null };
      if (pack.pack === 'supervision' && name.endsWith('/host') && probes) {
        probes.ssh_error = name === 'no-ssh/host' ? 'Permission denied (publickey).' : null;
      }
    }
    if (pack.pack !== 'slurm') return;
    const error = 'Too many failed logins from 127.0.0.1, try again in <n> seconds';
    real.seen.push(
      login('logout-button', 200, { message: 'Logged out' }),
      refused('logout'),
      login('throttled', 429, { error })
    );
    lab.seen.push(
      refused('logout-button'),
      refused('logout'),
      login('throttled', 404, { error: 'Not found' })
    );
  };

  it('holds: each difference has its exception, each exception its difference', () => {
    const { text, ok } = reportOf(pack, add);
    expect(ok, text).toBe(true);
  });

  it('fails when an exception is taken away', () => {
    for (const gone of USER_INTERFACE[pack.pack]) {
      const exceptions = pack.exceptions.filter((exception) => exception !== gone);
      const { ok } = reportOf({ ...pack, exceptions }, add);
      expect(ok, gone.path).toBe(false);
    }
  });
});

it('asks for the login of user_interface, on Slurm only', () => {
  for (const { pack, expected } of packsFrom('user_interface')) {
    expect(expected.has('login/throttled'), pack).toBe(pack === 'slurm');
  }
  expect(PACKS.some(({ expected }) => expected.has('login/throttled'))).toBe(false);
});

it('knows the two repositories only', () => {
  expect(packsFrom('bluebanquise')).toBe(PACKS);
  expect(() => packsFrom(undefined)).toThrow('LAB_PACKS_FROM must be');
  expect(() => packsFrom('elsewhere')).toThrow('elsewhere');
});
