import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALERTS, down, hang, HOSTS, json, QUERY, RANGE, refuse } from '../../live/fixtures/site';
import error422 from '../../live/fixtures/error-422.json';
import hosts from '../../live/fixtures/hosts.json';
import { openLive, pass, SECOND } from '../fixtures/livePage';

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-23T10:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

const card = (name: string) => screen.queryByRole('region', { name });
const NOT_CONNECTED =
  'Not connected yetThis card needs the details of each host. It comes with a next version.';

describe("a host's page while the packs are not read", () => {
  it('has the name, the range, the four charts and one word of the packs', async () => {
    await openLive('/hosts/c017');
    expect(screen.getByRole('heading', { level: 1, name: 'c017' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Time range' })).toBeVisible();
    const charts = within(card('Metrics')!);
    expect(charts.getAllByRole('heading', { level: 3 })).toHaveLength(4);
    expect(charts.getAllByText('now')).toHaveLength(4);
    expect(card('GPUs')).toBeNull();
    expect(card('BlueBanquise packs')).toHaveTextContent(NOT_CONNECTED);
    expect(screen.getAllByText('Not connected yet')).toHaveLength(1);
  });

  it('shows the four GPUs of a host that has them, with no threshold', async () => {
    await openLive('/hosts/g042');
    const gpus = within(card('GPUs')!);
    expect(gpus.getByText(/^4 × NVIDIA H100 80GB HBM3 · /)).toBeVisible();
    for (const i of [0, 1, 2, 3]) expect(gpus.getAllByText(`GPU ${i}`)[0]).toBeVisible();
    expect(gpus.queryByText(/warn above/)).toBeNull();
  });

  it('shows the same page at the address of a section', async () => {
    await openLive('/hosts/c017/logs');
    expect(card('Metrics')).toBeVisible();
    expect(card('BlueBanquise packs')).toHaveTextContent(NOT_CONNECTED);
  });

  it('says that there is no such host only once the inventory has answered', async () => {
    let release = () => {};
    await openLive('/hosts/zz9', {
      [HOSTS]: () => new Promise((resolve) => (release = () => resolve(json(hosts)))),
    });
    expect(screen.queryByText(/No host named/)).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'zz9' })).toBeVisible();
    act(release);
    await pass(2 * SECOND);
    expect(screen.getByText('No host named zz9')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'zz9' })).toBeVisible();
    expect(card('Metrics')).toBeNull();
  });

  it('draws the charts while the inventory does not answer', async () => {
    await openLive('/hosts/c017', { [HOSTS]: down });
    await pass(40 * SECOND);
    expect(within(card('Metrics')!).getAllByText('now')).toHaveLength(4);
    expect(screen.queryByText(/No host named/)).toBeNull();
  });

  it('gives the sentence of Prometheus on a chart it rejects', async () => {
    await openLive('/hosts/c017', {
      [RANGE]: () => json(error422, 422),
      [QUERY]: hang,
      [ALERTS]: hang,
    });
    expect(within(card('Metrics')!).getAllByText(error422.error)).toHaveLength(4);
  });

  describe('once the login is refused', () => {
    const SAID = /Could not|BBUI refused|login/;
    const charts = () => within(card('Metrics')!);

    it.each([
      ['a read of Alertmanager', ALERTS],
      ['a chart', RANGE],
      ['the GPUs', QUERY],
    ])('by %s, keeps the charts, with the time they stop at', async (_, url) => {
      const { answers } = await openLive('/hosts/g042');
      answers[url] = refuse;
      await pass(60 * SECOND);
      expect(screen.getByRole('alert')).toHaveTextContent(/^Your login is no longer accepted\./);
      for (const name of ['Metrics', 'GPUs']) expect(card(name)).not.toHaveTextContent(SAID);
      expect(charts().queryAllByText('now')).toHaveLength(0);
      expect(charts().getAllByText(/^min .* avg .* max /)).toHaveLength(4);
      expect(within(card('GPUs')!).getByRole('table')).toBeVisible();
    });

    it('says nothing on the charts that never had an answer', async () => {
      await openLive('/hosts/c017', { [RANGE]: refuse });
      await pass(20 * SECOND);
      expect(screen.getByRole('alert')).toHaveTextContent(/^Your login is no longer accepted\./);
      expect(charts().getAllByText('—')).toHaveLength(4);
      expect(card('Metrics')).not.toHaveTextContent(SAID);
      expect(card('Metrics')).not.toHaveTextContent(/min \d/);
    });
  });
});
