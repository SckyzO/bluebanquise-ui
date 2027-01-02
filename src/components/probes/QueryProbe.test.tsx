import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PACK_SCRIPTS } from '../../data/checks';
import { fold } from '../../data/nodeset';
import { ReadError } from '../../data/readError';
import { LoginRefused } from '../../app/session';
import { DataSourceProvider, type DataSource } from '../../data/source';
import type { TrialNow, TrialPast } from '../../data/trial';
import { createSimulatorSource } from '../../sim';
import { heldAnswer } from '../../test-answer';
import { AddProbePanel } from './AddProbePanel';

type Chart = {
  ariaLabel: string;
  series: { data: number[] }[];
  min: number;
  referenceLines: { value: number; label: string }[];
  referenceLinesInTooltip: boolean;
  xTicks: string[];
  formatXTick(category: string): string;
};
const charts = vi.hoisted(() => ({ last: null as unknown }));
vi.mock('@sckyzo/cosmos-charts', () => ({
  LineAreaChart: (props: Chart) => {
    charts.last = props;
    return <div role="img" aria-label={props.ariaLabel} />;
  },
}));

const NO_PROBE = "This site's Supervision has no probe on a Prometheus query yet.";
const SILENT = 'BBUI could not try this query: Prometheus does not answer.';
/**
 * For the test that plays 5 minutes of the simulated cluster, 488 hosts at each tick. CPU bound, it
 * takes 3 to 4 s on a GitHub runner, and went over the default 5 s once.
 */
const FIVE_MINUTES = { timeout: 30_000 };
/** A few days into a year, so that the last 7 days are of two months. */
const NOW = Date.UTC(2027, 0, 3, 10);
const PAST: TrialPast = { points: [[Date.UTC(2026, 11, 20), 50]], failed: new Map() };

Element.prototype.scrollTo ??= () => {};
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  charts.last = null;
});
afterEach(() => vi.useRealTimers());

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The panel on "Prometheus query", on the demo or on a source that `over` changes. */
async function renderQuery(over: (real: DataSource) => Partial<DataSource> = () => ({})) {
  const real = createSimulatorSource();
  const source = { ...real, ...over(real) };
  const queryTrial = vi.fn(source.queryTrial);
  const queryTrialPast = vi.fn(source.queryTrialPast);
  Object.assign(source, { queryTrial, queryTrialPast });
  const { unmount } = render(
    <DataSourceProvider source={source}>
      <AddProbePanel onClose={() => {}} />
    </DataSourceProvider>
  );
  await pass(0);
  fireEvent.click(screen.getByRole('radio', { name: 'Prometheus query' }));
  return { real, queryTrial, queryTrialPast, unmount };
}

const panel = () => screen.getByRole('dialog', { name: 'Add a probe' });
const field = (name: string | RegExp) => screen.getByRole('textbox', { name });
const button = (name: string) => screen.getByRole('button', { name });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const chart = () => charts.last as Chart;
const FAILING = 'Hosts that would fail';
const lines = () =>
  screen.queryAllByRole('group', { name: (name) => name !== FAILING }).map((el) => el.textContent);
const addGroup = (name: string) => {
  const groups = screen.getByRole('combobox', { name: 'Groups' });
  type(groups, name);
  fireEvent.keyDown(groups, { key: 'Enter' });
};
const someHosts = (nodes: string) => {
  fireEvent.click(screen.getByRole('radio', { name: 'Some hosts' }));
  type(field('Hosts'), nodes);
};
const fill = (name: string, query: string, threshold: string) => {
  type(field('Name'), name);
  type(field('Query'), query);
  type(field('Threshold'), threshold);
};
const highLoad = () => {
  fill('high_load', 'node_load1', '60');
  addGroup('fn_compute');
};
/** Values for the hosts asked, by their place. */
const answering =
  (valueOf: (i: number) => number | undefined, label = 'host') =>
  ({ hosts }: { hosts: string[] }): Promise<TrialNow> =>
    Promise.resolve({
      label,
      values: new Map(
        hosts.flatMap((host, i) => {
          const value = valueOf(i);
          return value === undefined ? [] : [[host, value] as const];
        })
      ),
    });

describe('a probe on a query', () => {
  it('tries the first example, then gives its lines', async () => {
    await renderQuery();
    expect(panel()).toHaveAccessibleDescription(
      'BBUI prepares it and tries it. The inventory holds it.'
    );
    expect(panel()).toHaveTextContent('the probe says Not checked. It stops no host.');
    fireEvent.click(button('GPU memory temperature'));
    expect(field('Name')).toHaveValue('gpu_memory_temperature');
    addGroup('fn_gpu');
    await pass(2000);
    expect(panel()).toHaveTextContent(
      /No host would fail\. 64 of 64 have a value\. The highest now is g\d{3}, at \d+/
    );
    expect(chart()).toMatchObject({
      ariaLabel: 'Highest value of the hosts, over the last 7 days',
      min: 0,
      referenceLines: [{ value: 95, label: 'fails above 95' }],
      referenceLinesInTooltip: true,
    });
    expect(chart().series[0]!.data).toHaveLength(336);
    expect(chart().xTicks.map(chart().formatXTick)).toEqual([
      '28 Dec',
      '30 Dec',
      '01 Jan',
      '03 Jan',
      'now',
    ]);
    expect(panel()).toHaveTextContent(
      'The highest of the 64 hosts, over the last 7 days. No pass would have failed.'
    );
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toContain('check_prometheus@gpu_memory_temperature: >-');
    expect(lines()[0]).toContain("'max by (host) (DCGM_FI_DEV_MEMORY_TEMP_CELSIUS)' above 95");
    expect(button('Copy the lines')).toBeEnabled();
  });

  it('asks for the number of hosts that would fail, and again after a change', async () => {
    const { queryTrial } = await renderQuery();
    highLoad();
    await pass(2000);
    const [, failing] = /(\d+) of 384 hosts would fail now, and Slurm would drain/.exec(
      panel().textContent!
    )!;
    expect(Number(failing)).toBeGreaterThan(300);
    expect(panel()).toHaveTextContent(/jobs: a high load|busy, not broken: a high load/);
    expect(panel()).toHaveTextContent('write an alert rule in Prometheus instead.');
    expect(panel()).toHaveTextContent(`and ${Number(failing) - 9} more.`);
    fireEvent.click(button('Show them all'));
    expect(screen.queryByRole('button', { name: 'Show them all' })).toBeNull();
    // A box that scrolls: the keyboard has to reach it.
    const names = screen.getByRole('group', { name: FAILING });
    expect(names).toHaveTextContent(/^They are: c\[/);
    expect(names).toHaveFocus();
    expect(names).toHaveAttribute('tabindex', '0');

    const count = () => field(`Type ${failing} to see the lines`);
    expect(count()).toHaveAccessibleDescription(
      'Asked when more than 16 hosts would be stopped, as for every action.'
    );
    type(count(), String(Number(failing) - 1));
    expect(lines()).toEqual([]);
    type(count(), failing!);
    expect(lines()).toHaveLength(1);

    type(field('Threshold'), '61');
    expect(lines()).toEqual([]);
    expect(panel()).not.toHaveTextContent('would fail now');
    expect(queryTrial).toHaveBeenCalledTimes(1);
    await pass(2000);
    expect(queryTrial).toHaveBeenCalledTimes(2);
    expect(field(/^Type \d+ to see the lines$/)).toHaveValue('');
  });

  it('waits 600 ms after the last change, not after Enter, and asks once', async () => {
    const { queryTrial, real } = await renderQuery(() => ({
      queryTrial: answering(() => 1),
      queryTrialPast: () => Promise.resolve(PAST),
    }));
    highLoad();
    await pass(599);
    type(field('Threshold'), '6');
    await pass(599);
    expect(queryTrial).not.toHaveBeenCalled();
    await pass(1);
    expect(queryTrial).toHaveBeenCalledTimes(1);
    // The cluster moves on: the hosts are the same.
    const unsubscribe = real.subscribe(() => {});
    await pass(20_000);
    unsubscribe();
    expect(queryTrial).toHaveBeenCalledTimes(1);
    type(field('Query'), 'up');
    fireEvent.keyDown(field('Query'), { key: 'Enter' });
    await pass(0);
    expect(queryTrial).toHaveBeenCalledTimes(2);
    expect(queryTrial).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'up' }));
    await pass(2000);
    expect(queryTrial).toHaveBeenCalledTimes(2);
  });

  it('drops an answer to an older form, and gives up its questions as it closes', async () => {
    const late = heldAnswer<TrialNow>();
    const signals: AbortSignal[] = [];
    const { unmount } = await renderQuery(() => ({
      queryTrial: ({ query, hosts, signal }) => {
        signals.push(signal!);
        return query === 'old' ? late.answer : answering(() => 1)({ hosts });
      },
      queryTrialPast: ({ signal }) => {
        signals.push(signal!);
        return new Promise(() => {});
      },
    }));
    fill('x', 'old', '60');
    addGroup('fn_gpu');
    await pass(600);
    type(field('Query'), 'new');
    expect(signals[0]!.aborted).toBe(true);
    await pass(600);
    expect(panel()).toHaveTextContent('No host would fail.');
    expect(panel()).toHaveTextContent('Asking for the last 7 days…');
    await act(async () => late.resolve({ label: 'host', values: new Map([['g001', 99]]) }));
    expect(panel()).toHaveTextContent('No host would fail.');
    expect(signals.map((s) => s.aborted)).toEqual([true, false, false]);
    unmount();
    expect(signals.at(-1)!.aborted).toBe(true);
  });

  it('writes a refusal under the query, and gives no lines', async () => {
    await renderQuery();
    fill('x', 'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS', '60');
    addGroup('fn_gpu');
    await pass(1000);
    expect(field('Query')).toHaveAccessibleDescription(
      /Several values for g001\. Keep one for each host, with max by \(host\) \(…\)\./
    );
    expect(panel()).toHaveTextContent('Correct the query to see the lines.');
    type(field('Query'), 'rate(x[5m])');
    await pass(1000);
    expect(field('Query')).toBeInvalid();
    expect(field('Query')).toHaveAccessibleDescription(/The demo reads a single series/);
    expect(lines()).toEqual([]);
  });

  it('gives the lines behind the number of hosts when Prometheus is silent', async () => {
    const { real } = await renderQuery();
    act(() => real.director.stopPrometheus(true));
    highLoad();
    await pass(1000);
    expect(panel()).toHaveTextContent(SILENT);
    const count = field('Type 384 to see the lines');
    expect(count).toHaveAccessibleDescription(
      'Asked because nothing was tried on these 384 hosts.'
    );
    type(count, '384');
    expect(lines()).toHaveLength(1);
    // Enter asks again: Prometheus is back.
    act(() => real.director.stopPrometheus(false));
    fireEvent.keyDown(field('Query'), { key: 'Enter' });
    await pass(1000);
    expect(panel()).not.toHaveTextContent(SILENT);
    expect(panel()).toHaveTextContent('would fail now');
  });

  it('asks for the number again for each answer, even the same number', async () => {
    let load: number | null = null;
    await renderQuery(() => ({
      queryTrial: (q) =>
        load === null
          ? Promise.reject(new ReadError('down', 'Prometheus does not answer.'))
          : answering(() => load!)(q),
      queryTrialPast: () => Promise.resolve(PAST),
    }));
    highLoad();
    await pass(1000);
    const count = () => field('Type 384 to see the lines');
    type(count(), '384');
    expect(lines()).toHaveLength(1);
    for (load of [99, 98]) {
      fireEvent.keyDown(field('Query'), { key: 'Enter' });
      await pass(1000);
      expect(panel()).toHaveTextContent('384 of 384 hosts would fail now');
      expect(count()).toHaveValue('');
      expect(lines()).toEqual([]);
      type(count(), '384');
      expect(lines()).toHaveLength(1);
    }
  });

  it('keeps the number typed when the last 7 days come after it', async () => {
    const past = heldAnswer<TrialPast>();
    await renderQuery(() => ({
      queryTrial: answering(() => 99),
      queryTrialPast: () => past.answer,
    }));
    highLoad();
    await pass(1000);
    type(field('Type 384 to see the lines'), '384');
    await act(async () => past.resolve(PAST));
    expect(panel()).toHaveTextContent('No pass would have failed.');
    expect(lines()).toHaveLength(1);
  });

  it('writes under the query what Prometheus answers to one too heavy, and gives no lines', async () => {
    const message = 'query timed out in expression evaluation';
    await renderQuery(() => ({
      queryTrial: () => Promise.reject(new ReadError('down', message, { answered: true })),
    }));
    fill('x', 'node_load1', '60');
    someHosts('g001');
    await pass(1000);
    expect(field('Query')).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(panel()).toHaveTextContent('Correct the query to see the lines.');
    expect(panel()).not.toHaveTextContent('does not answer.');
    expect(lines()).toEqual([]);
  });

  it.each<[string, Error, string, number]>([
    [
      'no answer in time',
      new ReadError('down', 'Prometheus took more than 30 seconds', { late: true }),
      'Prometheus took more than 30 seconds. The query may be too heavy, or Prometheus may be down.',
      2,
    ],
    [
      'an answer that cannot be read',
      new ReadError('unreadable', 'Prometheus answered something BBUI cannot read.'),
      'Prometheus answered something BBUI cannot read.',
      0,
    ],
    [
      'a login refused',
      new LoginRefused('BBUI refused the login'),
      'your login is no longer accepted.',
      0,
    ],
    [
      'a login blocked',
      new ReadError('unreadable', 'Too many failed logins.'),
      'Too many failed logins.',
      0,
    ],
  ])('says why it could not try: %s', async (_, error, why, blocks) => {
    await renderQuery(() => ({ queryTrial: () => Promise.reject(error) }));
    fill('x', 'node_load1', '60');
    someHosts('g001');
    await pass(1000);
    expect(panel()).toHaveTextContent(`BBUI could not try this query: ${why}`);
    expect(field('Query')).toBeValid();
    expect(lines()).toHaveLength(blocks);
  });

  it.each(['BBUI took more than 35 seconds.', 'BBUI does not answer.'])(
    'blames neither the query nor Prometheus when BBUI is what fails: %s',
    async (message) => {
      const error = new ReadError('down', message, { late: true, ofBbui: true });
      await renderQuery(() => ({ queryTrial: () => Promise.reject(error) }));
      fill('x', 'node_load1', '60');
      someHosts('g001');
      await pass(1000);
      expect(panel()).toHaveTextContent(`BBUI could not try this query: ${message}`);
      expect(panel()).not.toHaveTextContent('The query may be too heavy');
    }
  );

  it('asks again for a form it comes back to, and shows no old answer', async () => {
    const { queryTrial } = await renderQuery(() => ({
      queryTrial: answering(() => 1),
      queryTrialPast: () => Promise.resolve(PAST),
    }));
    highLoad();
    await pass(1000);
    expect(lines()).toHaveLength(1);
    const isAskedAgain = async (times: number) => {
      expect(panel()).toHaveTextContent('Asking Prometheus…');
      expect(panel()).not.toHaveTextContent('No host would fail.');
      expect(lines()).toEqual([]);
      await pass(1000);
      expect(panel()).toHaveTextContent('No host would fail.');
      expect(queryTrial).toHaveBeenCalledTimes(times);
    };
    fireEvent.click(screen.getByRole('radio', { name: 'Probe of the pack' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Prometheus query' }));
    await isAskedAgain(2);
    type(field('Threshold'), '61');
    type(field('Threshold'), '60');
    await isAskedAgain(3);
  });

  it('tells a screen reader of the last 7 days', async () => {
    await renderQuery(() => ({
      queryTrial: answering(() => 1),
      queryTrialPast: () => Promise.resolve(PAST),
    }));
    highLoad();
    await pass(1000);
    const told = screen.getAllByRole('status').map((el) => el.textContent);
    expect(told).toContainEqual(expect.stringContaining('No pass would have failed.'));
  });

  it('says why it tries nothing', async () => {
    await renderQuery();
    const FILL = 'Fill in the query, its threshold and where it goes to try it.';
    expect(panel()).toHaveTextContent(FILL);
    fill('x', 'node_load1', '60');
    expect(panel()).toHaveTextContent(FILL);
    type(field('Threshold'), 'high');
    addGroup('fn_gpu');
    expect(panel()).not.toHaveTextContent(FILL);
    expect(panel()).toHaveTextContent('Correct what is refused in steps 1 and 2 to try it.');
    type(field('Threshold'), '60');
    expect(panel()).toHaveTextContent('Asking Prometheus…');
    addGroup('gpu_old');
    expect(panel()).not.toHaveTextContent(FILL);
    expect(panel()).toHaveTextContent(
      'Nothing to try it on: BBUI does not know which hosts are in gpu_old.'
    );
  });

  it('keeps what it said of the jobs until the next try', FIVE_MINUTES, async () => {
    const { real, queryTrial } = await renderQuery();
    highLoad();
    await pass(2000);
    const idle = () =>
      real.getSnapshot().hosts.flatMap((h) => (h.slurm === 'idle' ? [h.name] : []));
    const verdict = () => screen.getByText(/would fail now/).closest('[role=status]')!.textContent;
    const [said, before] = [verdict(), idle()];
    expect(said).toMatch(/run jobs|busy, not broken/);
    await pass(300_000);
    expect(idle()).not.toEqual(before);
    expect(verdict()).toBe(said);
    expect(queryTrial).toHaveBeenCalledTimes(1);
  });

  it('asks once for a key held down', async () => {
    const { queryTrial } = await renderQuery();
    highLoad();
    await pass(2000);
    fireEvent.keyDown(field('Query'), { key: 'Enter' });
    await pass(0);
    fireEvent.keyDown(field('Query'), { key: 'Enter', repeat: true });
    await pass(0);
    expect(queryTrial).toHaveBeenCalledTimes(2);
  });

  it('keeps the verdict and the lines when the past fails', async () => {
    await renderQuery(() => ({
      queryTrialPast: () => Promise.reject(new ReadError('down', 'It took too long.')),
    }));
    fireEvent.click(button('Node temperature'));
    addGroup('fn_gpu');
    await pass(1000);
    expect(panel()).toHaveTextContent('Could not read the last 7 days');
    expect(panel()).toHaveTextContent('It took too long.');
    expect(panel()).toHaveTextContent('No host would fail.');
    expect(lines()).toHaveLength(1);
  });

  it('names the one host that fails', async () => {
    await renderQuery(() => ({
      queryTrial: answering(() => 99),
      queryTrialPast: () => Promise.resolve(PAST),
    }));
    fill('hot', 'temp', '95');
    someHosts('g001');
    await pass(1000);
    expect(panel()).toHaveTextContent('It is: g001');
  });

  it('says since when Prometheus has values', async () => {
    await renderQuery((real) => ({
      queryTrial: answering(() => 1),
      queryTrialPast: () =>
        Promise.resolve({ ...PAST, points: [[real.getSnapshot().now - 86_400_000, -5]] }),
    }));
    highLoad();
    await pass(1000);
    expect(panel()).toHaveTextContent('The highest of the 384 hosts, since 02 Jan. No pass');
    expect(chart().min).toBe(-5);
  });

  it('asks nothing of the past with no value, and gives the lines at once', async () => {
    const { queryTrialPast } = await renderQuery(() => ({
      queryTrial: () => Promise.resolve({ label: null, values: new Map() }),
    }));
    highLoad();
    await pass(1000);
    expect(panel()).toHaveTextContent('No value for these hosts: the probe would be Not checked');
    expect(queryTrialPast).not.toHaveBeenCalled();
    expect(lines()).toHaveLength(1);
  });

  it('says so when another label names the hosts', async () => {
    await renderQuery(() => ({
      queryTrial: answering(() => 1, 'instance'),
      queryTrialPast: () => Promise.resolve(PAST),
    }));
    highLoad();
    await pass(1000);
    expect(panel()).toHaveTextContent(
      'These series name their host by instance. Supervision has to be set to that label.'
    );
  });

  it('names the few hosts that fail, with no count to type', async () => {
    await renderQuery(() => ({
      queryTrial: answering((i) => (i < 2 ? 99 : 1)),
      queryTrialPast: () => Promise.resolve(PAST),
    }));
    fill('hot', 'temp', '95');
    someHosts('g[001-020]');
    await pass(1000);
    expect(panel()).toHaveTextContent('2 of 20 hosts would fail now');
    expect(panel()).toHaveTextContent(`They are: ${fold(['g001', 'g002'])}`);
    expect(lines()).toHaveLength(2);
    expect(field('Name of the new group')).toHaveValue('probes_hot');
  });

  it.each([
    ['a list without the script', () => Promise.resolve({ test: false, scripts: [] }), NO_PROBE],
    ['no list', () => Promise.reject(new ReadError('absent', 'No such route.')), NO_PROBE],
    [
      'a list that did not come',
      () => Promise.reject(new ReadError('down', 'Supervision does not answer')),
      "BBUI cannot see whether this site's Supervision has a probe on a Prometheus query.",
    ],
  ])('tries the query on a site with %s, and gives no lines', async (_, scripts, text) => {
    await renderQuery(() => ({ queryProbeScripts: scripts }));
    expect(panel()).toHaveTextContent(text);
    fireEvent.click(button('Node temperature'));
    addGroup('fn_gpu');
    await pass(1000);
    expect(panel()).toHaveTextContent('No host would fail.');
    expect(panel()).toHaveTextContent(text);
    expect(lines()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Copy the whole block' })).toBeNull();
  });

  it('asks the scripts again after a failure', async () => {
    const queryProbeScripts = vi
      .fn<DataSource['queryProbeScripts']>()
      .mockRejectedValueOnce(new ReadError('down', 'Supervision does not answer'))
      .mockResolvedValue({
        test: false,
        scripts: [{ name: 'check_prometheus', onHost: false, usage: null, needsArgs: true }],
      });
    await renderQuery(() => ({ queryProbeScripts }));
    fireEvent.click(button('Try again'));
    await pass(0);
    expect(queryProbeScripts).toHaveBeenCalledTimes(2);
    expect(panel()).not.toHaveTextContent('BBUI cannot see whether');
  });

  it('says neither while the list of scripts is asked', async () => {
    await renderQuery(() => ({ queryProbeScripts: () => new Promise(() => {}) }));
    fireEvent.click(button('Node temperature'));
    addGroup('fn_gpu');
    await pass(1000);
    expect(panel()).not.toHaveTextContent(NO_PROBE);
    expect(panel()).toHaveTextContent('No answer yet from Supervision.');
    expect(lines()).toEqual([]);
  });

  it('tries nothing on a group that nobody knows, and gives the lines', async () => {
    const { queryTrial } = await renderQuery();
    fill('x', 'node_load1', '60');
    addGroup('gpu_old');
    await pass(1000);
    expect(queryTrial).not.toHaveBeenCalled();
    expect(panel()).toHaveTextContent('BBUI does not know which hosts are in this group');
    expect(lines()).toHaveLength(1);
  });

  it.each([
    ['Name', 'Gpu temp', 'Only lowercase letters, digits and _.'],
    ['Name', 'x@y', 'Only lowercase letters, digits and _.'],
    ['Name', 'x'.repeat(41), '40 characters at most.'],
    ['Query', 'up{a="{{ b }}"}', 'Ansible would read this as a template.'],
    ['Query', 'x'.repeat(3001), 'Too long to ask Prometheus.'],
    ['Query', 'é'.repeat(501), 'Too long to ask Prometheus.'],
    ['Threshold', '95 °C', 'A number, such as 95 or 0.5.'],
    ['Threshold', '1e3', 'A number, such as 95 or 0.5.'],
  ])('refuses in %s: %s', async (name, value, message) => {
    const { queryTrial } = await renderQuery();
    highLoad();
    type(field(name), value);
    await pass(1000);
    expect(field(name)).toBeInvalid();
    expect(field(name)).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(lines()).toEqual([]);
    // The name has no part in the trial.
    expect(queryTrial).toHaveBeenCalledTimes(name === 'Name' ? 1 : 0);
  });

  it('keeps the groups when the kind changes, and what was typed in each', async () => {
    await renderQuery();
    highLoad();
    fireEvent.click(screen.getByRole('radio', { name: 'Probe of the pack' }));
    expect(panel()).toHaveTextContent('On these hosts, 16 at most');
    expect(panel()).toHaveTextContent('384 hosts.');
    fireEvent.click(screen.getByRole('radio', { name: 'Prometheus query' }));
    expect(field('Query')).toHaveValue('node_load1');
    expect(panel()).toHaveTextContent('384 hosts.');
  });
});

describe('the scripts of the pack', () => {
  it('are those that the site has, without the one on a query', async () => {
    const [mount] = PACK_SCRIPTS.filter((s) => s.name === 'ssh_check_fs_mount');
    await renderQuery(() => ({
      queryProbeScripts: () =>
        Promise.resolve({
          test: false,
          scripts: [
            mount!,
            { name: 'site_quota', onHost: false, usage: '<user>', needsArgs: false },
            { name: 'check_prometheus', onHost: false, usage: null, needsArgs: true },
          ],
        }),
    }));
    fireEvent.click(screen.getByRole('radio', { name: 'Probe of the pack' }));
    const probe = screen.getByRole('combobox', { name: 'Probe' });
    fireEvent.focus(probe);
    expect(
      within(screen.getByRole('listbox'))
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual([
      expect.stringContaining('ssh_check_fs_mount'),
      expect.stringContaining('site_quota'),
    ]);
    type(probe, 'site_quota');
    expect(probe).toHaveAccessibleDescription('Runs on the management host.');
    expect(field('Arguments')).toHaveAccessibleDescription('Usage from the script: <user>');
    type(probe, 'ssh_check_fs_usage');
    expect(probe).toHaveAccessibleDescription(
      "This site's Supervision does not list this script. If it is not on the management host, every host fails at its first pass."
    );
  });
});
