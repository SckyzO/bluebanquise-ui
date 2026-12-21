import { LAB_AUTOPLAY_MS } from './director';

// The two commands `make lab-scenario` and `make lab-reset` run in the site's container, on its
// control API. Each prints what the presenter needs and answers the exit status of the command.

export type CliDeps = { fetch: typeof fetch; print(line: string): void };

type State = { scenario: string | null; step: number; auto: boolean; seed: number };
type Scenarios = { id: string; title: string; steps: { label: string; expect: string }[] }[];

/** The API's refusal, or the failure to reach it: printed after the command's prefix. */
class Failure extends Error {}

async function call<T>(base: string, deps: CliDeps, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await deps.fetch(`${base}/lab/api/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Failure(`the control API does not answer: ${message}`);
  }
  const answer = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Failure(answer.error ?? `the control API answered ${res.status}`);
  return answer;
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
    const position = (s: State) => `${known?.title}, step ${s.step + 1} of ${known?.steps.length}`;
    if (auto && before.scenario === id && before.auto) {
      // Autoplay posted again would run one more step at once.
      deps.print(`Autoplay is already on: ${position(before)}.`);
      return 0;
    }
    if (before.scenario !== id) await call<State>(base, deps, 'scenario', { id });
    const after = auto
      ? await call<State>(base, deps, 'scenario/autoplay', { on: true })
      : await call<State>(base, deps, 'scenario/next', {});
    if (known === undefined) throw new Failure(`Unknown scenario ${id}`);
    // The Director stops at the end: asked at the last step, autoplay answers 200 with it off.
    if (auto && !after.auto) throw new Failure(`${known.title} has no step left`);
    if (auto) deps.print(`Autoplay on: a step every ${LAB_AUTOPLAY_MS / 1000} s.`);
    deps.print(
      `${known.title}: step ${after.step + 1} of ${known.steps.length}, ${known.steps[after.step].label}`
    );
    deps.print(`Expect: ${known.steps[after.step].expect}`);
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
