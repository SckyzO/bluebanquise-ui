// Test helper: a page of the app on a live site, from the answers of its tools to the screen.
import { act, render } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { App } from '../../app/App';
import type { Role } from '../../app/role';
import { routes } from '../../app/routes';
import { OPTIONAL_TOOLS, type OptionalTool } from '../../app/mode';
import { MissingContext, ToolsContext, type SitePart } from '../../app/site';
import { LIVE_DEFAULTS } from '../../config';
import { DataSourceProvider } from '../../data/source';
import type { PromQueryRangeResponse } from '../../data/wire';
import {
  ALERTS,
  down,
  HOSTS,
  json,
  liveSite,
  PENDING,
  QUERY,
  RANGE,
  SILENCES,
  SUMMARIES,
  type Answer,
} from '../../live/fixtures/site';

/** What a live site has no code to read yet. */
export const NOT_READ: readonly SitePart[] = ['hostDetails', 'loki', 'slurmrestd'];

export const SECOND = 1000;
export const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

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
};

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
  const site = liveSite(config);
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
