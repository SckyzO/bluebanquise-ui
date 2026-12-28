// Test helper: a page of the app on a live site, from the answers of its tools to the screen.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, TestRunner, vi } from 'vitest';
import { App } from '../../app/App';
import type { Role } from '../../app/role';
import { routes } from '../../app/routes';
import { OPTIONAL_TOOLS, type OptionalTool } from '../../app/mode';
import { MissingContext, ToolsContext, type SitePart } from '../../app/site';
import { LIVE_DEFAULTS } from '../../config';
import { DataSourceProvider } from '../../data/source';
import type { PromQueryRangeResponse, SummaryV1 } from '../../data/wire';
import hosts from '../../live/fixtures/hosts.json';
import {
  ALERTS,
  AUDIT_LINES,
  down,
  hostDetail,
  HOSTS,
  json,
  liveSite,
  PENDING,
  QUERY,
  RANGE,
  routesOf,
  SILENCES,
  SUMMARIES,
  summaryNow,
  SUPERVISION_HOSTS,
  supervisionList,
  type Answer,
} from '../../live/fixtures/site';

/** What a live site has no code to read yet. */
export const NOT_READ: readonly SitePart[] = ['slurmrestd'];

/**
 * The signal of the test that opened the page, which Vitest aborts when the test passes its limit.
 * Vitest does not stop its body: left alone, it goes on beside the next tests, and React draws
 * nothing for them while its act() is open, nor always after.
 */
let limit: AbortSignal | undefined;

// Before the cleanup of test-setup.ts, whose act() must be alone too: the hooks run last in, first
// out. A pass ends at once with no timer left, then throws, which ends the body.
afterEach(async () => {
  if (!limit?.aborted) return;
  vi.useRealTimers();
  // Testing Library sets it for as long as an act() is open.
  const react = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  while (react.IS_REACT_ACT_ENVIRONMENT) await new Promise((resolve) => setTimeout(resolve));
});

/**
 * For a test that plays a minute of a page or more, to see data grow old or a tab come back. The
 * page draws at each answer and each tick: a minute of the overview takes about 1 s of work, and
 * two to three times that on a slow machine, where others run beside it.
 */
export const OUTAGE_TIMEOUT = 30_000;
/** The same as an option, given before the body: Prettier then indents it only for a long title. */
export const OUTAGE = { timeout: OUTAGE_TIMEOUT };

export const SECOND = 1000;
export async function pass(ms: number) {
  limit?.throwIfAborted();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  limit?.throwIfAborted();
}

/** One series of `value`, with a point at each step asked. */
export const flat =
  (value: number): Answer =>
  (query) => {
    const [start, end, step] = ['start', 'end', 'step'].map((name) => Number(query.get(name)));
    const values: [number, string][] = [];
    for (let t = start!; t <= end!; t += step!) values.push([t, String(value)]);
    const body: PromQueryRangeResponse = {
      status: 'success',
      data: { resultType: 'matrix', result: [{ metric: {}, values }] },
    };
    return json(body);
  };

/** Watts for the power of the cluster, a ratio for the rest. */
const figures: Answer = (query, signal) =>
  flat(query.get('query')!.includes('watts') ? 532_000 : 0.5)(query, signal);

/** What a source gives an account it does not let in. */
export const forbidden: Answer = () => json({ error: 'Forbidden' }, 403);
/** What a source that is not where BBUI asks gives: no such path, or the page of something else. */
export const notFound: Answer = () => json({}, 404);
export const webPage: Answer = () => new Response('<!doctype html><title>Sign in</title>');

export const ALERTMANAGER_DOWN = { [ALERTS]: down, [SILENCES]: down };
export const PROMETHEUS_DOWN = { [PENDING]: down, [QUERY]: down, [RANGE]: down };
export const PACKS_DOWN = Object.fromEntries(Object.values(SUMMARIES).map((url) => [url, down]));
export const ALL_DOWN = {
  [HOSTS]: down,
  ...PACKS_DOWN,
  ...ALERTMANAGER_DOWN,
  ...PROMETHEUS_DOWN,
  [AUDIT_LINES]: down,
};

/**
 * What Supervision answers, in the place of `answer`, when its last pass was two hours ago: its
 * worker is stuck. A host in maintenance keeps its date: the pack reads it when it is asked.
 */
export const oldPass =
  (answer: Answer = () => json(summaryNow('supervision'))): Answer =>
  async (query, signal) => {
    const summary = (await (await answer(query, signal)).json()) as SummaryV1;
    const as_of = Date.now() / 1000 - 2 * 3600;
    const hosts = Object.entries(summary.hosts).map(([name, host]) => [
      name,
      host.state === 'maintenance' ? host : { ...host, as_of },
    ]);
    return json({ ...summary, as_of, hosts: Object.fromEntries(hosts) });
  };

/** A site where these hosts, new ones or not, are in maintenance, each by whom it says. */
export function maintenances(by: Record<string, string>): Record<string, Answer> {
  const names = Object.keys(by);
  const others = <T extends { host: string }>(list: T[]) =>
    list.filter(({ host }) => !names.includes(host));
  const group = 'fn_compute';
  return {
    [HOSTS]: () =>
      json({ hosts: [...others(hosts.hosts), ...names.map((host) => ({ host, group }))] }),
    [SUMMARIES.supervision]: () => {
      const summary = summaryNow('supervision');
      const said = { ...summary.hosts.c212!, state: 'maintenance', text: 'maintenance' };
      const added = Object.fromEntries(names.map((name) => [name, said]));
      return json({ ...summary, hosts: { ...summary.hosts, ...added } });
    },
    [SUPERVISION_HOSTS]: () => {
      const list = supervisionList();
      const said = list.hosts.find(({ host }) => host === 'c212')!;
      return json({
        ...list,
        hosts: [...others(list.hosts), ...names.map((host) => ({ ...said, host }))],
      });
    },
    ...Object.fromEntries(
      names.map((name) => [routesOf(name).detail, () => json(hostDetail(name, by[name]))])
    ),
  };
}

/** The cells of the first row of tiles: Cosmos gives one to a child that draws nothing too. */
export const tileCells = () => [...document.querySelector('[style*="--kpi-grid-cols-"]')!.children];

/** The page at `path`, one second after it opened, with `first` among its first answers. */
export async function openLive(
  path: string,
  first: Record<string, Answer> = {},
  role: Role = 'operator',
  config = LIVE_DEFAULTS,
  tools: readonly OptionalTool[] = OPTIONAL_TOOLS
) {
  limit = TestRunner.getCurrentTest()!.context.signal;
  limit.throwIfAborted();
  limit.addEventListener('abort', () => vi.clearAllTimers());
  const site = liveSite(config, undefined, undefined, new Set(tools));
  Object.assign(site.answers, { [RANGE]: figures }, first);
  site.become({ user: 'jdoe', role });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <DataSourceProvider source={site.source}>
      <ToolsContext value={new Set(tools)}>
        <MissingContext value={NOT_READ}>
          <App router={router} loaded={{ config, warning: null }} session={site.session} />
        </MissingContext>
      </ToolsContext>
    </DataSourceProvider>
  );
  await pass(SECOND);
  return { ...site, router };
}

/** Opens "Add a probe" from the page's button. Its code comes on demand, which no fake timer brings. */
export async function openProbePanel() {
  fireEvent.click(screen.getByRole('button', { name: 'Add a probe' }));
  await act(() => vi.dynamicImportSettled());
  return within(screen.getByRole('dialog', { name: 'Add a probe' }));
}
