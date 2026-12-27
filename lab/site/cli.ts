import { LAB_AUTOPLAY_MS } from './director';

// The two commands `make lab-scenario` and `make lab-reset` run in the site's container, on its
// control API. Each prints what the presenter needs and answers the exit status of the command.

export type CliDeps = { fetch: typeof fetch; print(line: string): void };

/** The line on stdout, as it is: the commands' answers and the packs' journal. */
export function printLine(line: string): void {
  process.stdout.write(`${line}\n`);
}

type State = {
  scenario: string | null;
  step: number;
  auto: boolean;
  seed: number;
  /** Why the Director's last step did not run: a pack refused it. */
  error: string | null;
};
type Scenarios = { id: string; title: string; steps: { label: string; expect: string }[] }[];

/** The API's refusal, or the failure to reach it: printed after the command's prefix. */
class Failure extends Error {}

const TIMEOUT_MS = 10_000;

async function call<T>(base: string, deps: CliDeps, path: string, body?: unknown): Promise<T> {
  let res: Response;
  let answer: unknown;
  try {
    res = await deps.fetch(`${base}/lab/api/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    answer = await res.json().catch(() => null);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Failure(`the control API does not answer: ${message}`);
  }
  if (typeof answer !== 'object' || answer === null) {
    throw new Failure(`the control API answered ${res.status} with no JSON`);
  }
  const { error } = answer as { error?: unknown };
  if (!res.ok) {
    throw new Failure(typeof error === 'string' ? error : `the control API answered ${res.status}`);
  }
  return answer as T;
}

/** Runs the command, and turns a Failure into its printed line and the status 1. */
async function run(prefix: string, deps: CliDeps, command: () => Promise<number>): Promise<number> {
  try {
    return await command();
  } catch (error) {
    if (!(error instanceof Failure)) throw error;
    deps.print(`${prefix}: ${error.message}`);
    return 1;
  }
}

export function scenarioCommand(
  base: string,
  id: string,
  auto: boolean,
  deps: CliDeps
): Promise<number> {
  return run('lab-scenario', deps, async () => {
    const before = await call<State>(base, deps, 'state');
    const scenarios = await call<Scenarios>(base, deps, 'scenarios');
    const known = scenarios.find((s) => s.id === id);
    if (known === undefined) {
      throw new Failure(`Unknown scenario ${id}: ${scenarios.map((s) => s.id).join(', ')}`);
    }
    /** The server's state, or a Failure when another writer moved the lab off this scenario. */
    const checked = (s: State, started = true): State => {
      if (s.scenario !== id || (started && (s.step < 0 || s.step >= known.steps.length))) {
        throw new Failure(
          `another writer switched the lab to ${s.scenario ?? 'no scenario'} meanwhile: run it again`
        );
      }
      return s;
    };
    if (auto && before.scenario === id && before.auto) {
      // Autoplay posted again would run one more step at once.
      const now = checked(before);
      deps.print(
        `Autoplay is already on: ${known.title}, step ${now.step + 1} of ${known.steps.length}.`
      );
      return 0;
    }
    if (before.scenario !== id) checked(await call<State>(base, deps, 'scenario', { id }), false);
    const answer = auto
      ? await call<State>(base, deps, 'scenario/autoplay', { on: true })
      : await call<State>(base, deps, 'scenario/next', {});
    // Autoplay runs a step at once, and answers 200 with the error when a pack refuses that step.
    if (answer.scenario === id && answer.error !== null) throw new Failure(answer.error);
    const after = checked(answer);
    // The Director stops at the end: asked at the last step, autoplay answers 200 with it off.
    if (auto && !after.auto) throw new Failure(`${known.title} has no step left`);
    if (auto) deps.print(`Autoplay on: a step every ${LAB_AUTOPLAY_MS / 1000} s.`);
    const step = known.steps[after.step];
    deps.print(`${known.title}: step ${after.step + 1} of ${known.steps.length}, ${step.label}`);
    deps.print(`Expect: ${step.expect}`);
    return 0;
  });
}

export function resetCommand(base: string, deps: CliDeps): Promise<number> {
  return run('lab-reset', deps, async () => {
    const state = await call<State>(base, deps, 'reset', {});
    deps.print(
      `The world is new, from seed ${state.seed}; Prometheus, Alertmanager and Loki keep their data.`
    );
    return 0;
  });
}
