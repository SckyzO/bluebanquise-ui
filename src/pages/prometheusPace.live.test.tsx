// How often the pages of a live site ask Prometheus: no more often than a site collects.
import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import gpuInventory from '../live/fixtures/gpu-inventory.json';
import gpuNow from '../live/fixtures/gpu-now.json';
import { json, QUERY, RANGE, type Answer } from '../live/fixtures/site';
import { flat, openLive, OUTAGE, pass, SECOND } from './fixtures/livePage';

// jsdom has no scrollIntoView, which Cosmos calls.
const realScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers({ now: Date.parse('2026-12-23T10:00:00Z') });
});
afterEach(() => {
  Element.prototype.scrollIntoView = realScrollIntoView;
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

/** The GPUs of g042, and none for another host. */
const gpus: Answer = (query) => {
  const asked = query.get('query')!;
  if (!asked.includes('"')) return json(gpuInventory);
  return json(
    asked.includes('g042') ? gpuNow : { ...gpuNow, data: { ...gpuNow.data, result: [] } }
  );
};

const queryOf = (url: string) => new URL(url, 'http://bbui').searchParams.get('query')!;
const ofBmc = (url: string) => queryOf(url).includes('ipmi');
/** Which rules cover the host: asked with the rules, not with the charts. */
const isCoverage = (url: string) => queryOf(url).startsWith('count(');

/** The questions of a minute, once the page has its first answers. */
async function minuteOf(path: string) {
  const { urls } = await openLive(path, { [QUERY]: gpus });
  const before = urls().length;
  await pass(60 * SECOND);
  const asked = urls().slice(before);
  const curves = asked.filter((url) => url.startsWith(`${RANGE}?`));
  return {
    curves: curves.filter((url) => !ofBmc(url)).length,
    bmc: curves.filter(ofBmc).length,
    numbers: asked.filter((url) => url.startsWith(`${QUERY}?`) && !isCoverage(url)).length,
  };
}

describe('in a minute, Prometheus is asked', () => {
  // Load, memory and temperature, each a curve and its value: 6 questions every 15 s. The power of
  // the BMC, a curve and its value too: 2 every minute. Nothing about GPUs: the list of the cluster
  // has none for this host.
  it('for the page of a host', OUTAGE, async () => {
    expect(await minuteOf('/hosts/c017')).toEqual({ curves: 24, bmc: 2, numbers: 0 });
  });

  // The numbers of the GPUs, 10 every 15 s, twice: for the link and for the card.
  it('for the page of a host with GPUs, whose card reads the numbers too', OUTAGE, async () => {
    expect(await minuteOf('/hosts/g042')).toEqual({ curves: 24, bmc: 2, numbers: 80 });
  });

  // Six curves, the power of the GPUs among them: it comes from dcgm-exporter. The value of the BMC,
  // and the numbers of the GPUs twice, for the link and for the table.
  it('for the GPUs of a host', OUTAGE, async () => {
    expect(await minuteOf('/hosts/g042/gpus')).toEqual({ curves: 24, bmc: 1, numbers: 80 });
  });

  // The allocated CPUs and GPUs, each a curve and its value: 4 questions every 15 s, twice, for the
  // tiles, which are always live, and for the charts, which can be paused. The power of the cluster.
  it('for the Overview', OUTAGE, async () => {
    expect(await minuteOf('/')).toEqual({ curves: 32, bmc: 2, numbers: 0 });
  });
});

it(
  'shows a new point within 15 s, and within a minute for what the BMC gives',
  OUTAGE,
  async () => {
    let value = 10;
    const { answers } = await openLive('/hosts/c017', { [QUERY]: gpus });
    answers[RANGE] = (...asked) => flat(value)(...asked);
    await pass(60 * SECOND);
    const tiles = screen.getByRole('region', { name: 'Metrics' });
    const LOAD = /Load \(1 min\)(\d+)/;
    const POWER = /Power \(BMC\)(\d+)/;
    const shown = () => [LOAD, POWER].map((name) => name.exec(tiles.textContent)?.[1]);
    expect(shown()).toEqual(['10', '10']);
    value = 20;
    await pass(15 * SECOND);
    expect(shown()).toEqual(['20', '10']);
    await pass(45 * SECOND);
    expect(shown()).toEqual(['20', '20']);
  }
);

it('shows new points at once when the machine wakes with the tab shown', OUTAGE, async () => {
  let value = 10;
  const { answers } = await openLive('/hosts/c017?range=7d', { [QUERY]: gpus });
  answers[RANGE] = (...asked) => flat(value)(...asked);
  await pass(60 * SECOND);
  const tiles = screen.getByRole('region', { name: 'Metrics' });
  expect(tiles).toHaveTextContent(/Power \(BMC\)10/);
  value = 20;
  vi.setSystemTime(Date.now() + 2 * 3600 * SECOND);
  await pass(2 * SECOND);
  expect(tiles).toHaveTextContent(/Load \(1 min\)20/);
  expect(tiles).toHaveTextContent(/Power \(BMC\)20/);
});

it.each(['/hosts/c017?range=7d', '/?range=7d'])(
  'asks the charts of %s up to the new time after a sleep, though they hear of the tab first',
  OUTAGE,
  async (path) => {
    let state: DocumentVisibilityState = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
    const { urls, hide } = await openLive(path, { [QUERY]: gpus });
    // The other order than the app's, on purpose. There the source watches the tab first, and has
    // published when the charts hear of it: they must not depend on that.
    const show = (next: DocumentVisibilityState) =>
      act(async () => {
        state = next;
        document.dispatchEvent(new Event('visibilitychange'));
        hide(next === 'hidden');
      });
    await pass(60 * SECOND);
    await show('hidden');
    await pass(5 * SECOND);
    vi.setSystemTime(Date.now() + 2 * 3600 * SECOND);
    const before = urls().length;
    await show('visible');
    await pass(2 * SECOND);
    /** The end of the last question of each curve and value, in its steps before now. */
    const late = new Map<string, number>();
    for (const url of urls().slice(before)) {
      if (!url.startsWith(`${RANGE}?`)) continue;
      const q = new URL(url, 'http://bbui').searchParams;
      const step = Number(q.get('step'));
      const steps = (Date.now() / 1000 - Number(q.get('end'))) / step;
      late.set(`${q.get('query')} every ${step} s`, steps);
    }
    expect(late.size).toBeGreaterThanOrEqual(5);
    for (const [curve, steps] of late) expect(steps, curve).toBeLessThan(2);
  }
);
