import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleContext, roleValue, type Role } from '../../app/role';
import { LoginRefused } from '../../app/session';
import type { ProbeTest } from '../../data/checks';
import { CAN_NOTHING } from '../../data/fixtures/can';
import { wholeDetail } from '../../data/fixtures/hosts';
import type { HostDetail } from '../../data/model';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { heldAnswer } from '../../test-answer';
import { openProbePanel } from './fixtures/openPanel';
import { HostProbeButton } from './HostProbeButton';

// jsdom has no layout: the lists of suggestions scroll nowhere.
Element.prototype.scrollTo ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

const writeText = vi.fn<(text: string) => Promise<void>>();
beforeEach(() => {
  writeText.mockReset().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});
afterEach(() => void Reflect.deleteProperty(navigator, 'clipboard'));

const FAILED: ProbeTest = {
  ok: false,
  exitCode: 2,
  tookMs: 600,
  output: 'Checking dmesg\nCRITICAL: 2 errors',
};

type Asked = Parameters<DataSource['testProbe']>[0];
type Over = Partial<DataSource> & { supervision?: HostDetail['supervision']; host?: string };

/** The button of a host of the demo, with a test that answers as `testProbe` says. */
async function renderButton({ supervision, host = 'c017', ...over }: Over = {}) {
  const real = createSimulatorSource();
  const testProbe = vi.fn<(q: Asked) => Promise<ProbeTest>>(() => Promise.resolve(FAILED));
  const queryProbeScripts = vi.fn(real.queryProbeScripts);
  const source: DataSource = { ...real, testProbe, queryProbeScripts, ...over };
  const page = (role: Role) => (
    <DataSourceProvider source={source}>
      <RoleContext value={roleValue({ user: 'jdoe', role }, CAN_NOTHING, null)}>
        <HostProbeButton
          host={host}
          supervision={
            supervision === undefined ? wholeDetail(real.hostDetail(host)).supervision : supervision
          }
        />
      </RoleContext>
    </DataSourceProvider>
  );
  return { real, testProbe, queryProbeScripts, page };
}

async function renderPage(over: Over = {}, role: Role = 'operator') {
  const made = await renderButton(over);
  let view!: ReturnType<typeof render>;
  await act(async () => void (view = render(made.page(role))));
  return { ...made, rerender: (next: Role) => act(async () => view.rerender(made.page(next))) };
}

const open = (host = 'c017') => openProbePanel('Test a probe…', `Test a probe on ${host}`);
async function openPanel(over: Over = {}) {
  const made = await renderPage(over);
  await open(over.host);
  return made;
}

const panel = () => screen.getByRole('dialog');
const probe = () => screen.getByRole('combobox', { name: 'Probe' });
const args = () => screen.getByRole('textbox', { name: 'Arguments' });
const button = (name: string) => screen.getByRole('button', { name });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const click = (name: string) => act(async () => void fireEvent.click(button(name)));
const pick = (name: RegExp) => {
  fireEvent.focus(probe());
  type(probe(), name.source);
  fireEvent.mouseDown(screen.getByRole('option', { name }));
};

describe('the button of a host', () => {
  it('asks what Supervision can run, off until it answers', async () => {
    const { answer, resolve } = heldAnswer<{ test: boolean; scripts: [] }>();
    await renderPage({ queryProbeScripts: () => answer });
    expect(button('Test a probe…')).toBeDisabled();
    await act(async () => resolve({ test: true, scripts: [] }));
    expect(button('Test a probe…')).toBeEnabled();
  });

  it.each<[string, Over]>([
    [
      'Supervision cannot run one alone',
      { queryProbeScripts: () => Promise.resolve({ test: false, scripts: [] }) },
    ],
    ['its list does not come', { queryProbeScripts: () => Promise.reject(new Error('No')) }],
  ])('adds one on this host when %s', async (_, over) => {
    await renderPage(over);
    const added = await openProbePanel();
    expect(added.getByRole('radio', { name: 'Some hosts' })).toBeChecked();
    expect(added.getByRole('textbox', { name: 'Hosts' })).toHaveValue('c017');
  });

  it('adds one, and asks nothing for it, where BBUI may not test', async () => {
    const real = createSimulatorSource();
    const { queryProbeScripts } = await renderPage({ can: { ...real.can, testProbe: false } });
    expect(button('Add a probe…')).toBeEnabled();
    expect(queryProbeScripts).not.toHaveBeenCalled();
  });

  it('is not there for a viewer, who asks nothing', async () => {
    const { queryProbeScripts } = await renderPage({}, 'viewer');
    expect(screen.queryByRole('button')).toBeNull();
    expect(queryProbeScripts).not.toHaveBeenCalled();
  });

  it('goes with the role, and what it opened too, for good', async () => {
    const { rerender } = await openPanel();
    await rerender('viewer');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await rerender('operator');
    expect(button('Test a probe…')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the panel that tests a probe', () => {
  it('opens on the failed probe, with the arguments of its group, and runs nothing', async () => {
    const { testProbe } = await openPanel();
    expect(panel()).toHaveAccessibleDescription('One probe, once, with the arguments you want.');
    expect(probe()).toHaveValue('Kernel errors ssh_check_dmesg_errors');
    expect(args()).toHaveValue('crit');
    expect(panel()).toHaveTextContent('fn_compute sets crit on this host.');
    expect(args()).toHaveAccessibleDescription('Usage from the script: err');
    expect(panel()).toHaveTextContent('Run it to read what it answers.');
    expect(panel()).toHaveTextContent(
      'The host keeps no trace of it. Supervision writes no error, runs no action and keeps the last pass as it was.'
    );
    expect(testProbe).not.toHaveBeenCalled();
  });

  it('runs it once and gives its result', async () => {
    const { testProbe } = await openPanel();
    type(args(), ' err ');
    // What the host has stays under the field.
    expect(panel()).toHaveTextContent('fn_compute sets crit on this host.');
    await click('Run');
    expect(testProbe.mock.calls.map(([{ signal: _signal, ...q }]) => q)).toEqual([
      { host: 'c017', probe: 'ssh_check_dmesg_errors', args: 'err' },
    ]);
    const result = screen.getByRole('status');
    expect(result).toHaveTextContent('Critical');
    expect(result).toHaveTextContent('exit code 2, in 0.6 s');
    expect(result).toHaveTextContent('just now, by you');
    const output = screen.getByRole('group', { name: 'Output' });
    expect(output).toHaveTextContent('c017, output');
    expect(output).toHaveTextContent('CRITICAL: 2 errors');
    await act(async () => void fireEvent.click(within(output).getByRole('button')));
    expect(writeText).toHaveBeenCalledWith(FAILED.output);
    await click('Run again');
    expect(testProbe).toHaveBeenCalledTimes(2);
  });

  it.each<[ProbeTest, string, string]>([
    [{ ok: true, exitCode: 0, tookMs: 300, output: 'OK: fine' }, 'OK', 'exit code 0, in 0.3 s'],
    [
      { ok: null, exitCode: 3, tookMs: 10_000, output: 'No answer' },
      'Not checked',
      'exit code 3, in 10 s',
    ],
    [{ ok: false, exitCode: null, tookMs: 5000, output: '' }, 'Critical', 'no exit code, in 5.0 s'],
  ])('says what it found: %j', async (test, word, text) => {
    await openPanel({ testProbe: () => Promise.resolve(test) });
    await click('Run');
    const result = screen.getByRole('status');
    expect(within(result).getByText(word)).toBeInTheDocument();
    expect(result).toHaveTextContent(text);
    if (test.output === '') expect(panel()).toHaveTextContent('It wrote nothing.');
  });

  it('says which arguments a result had once the form says others', async () => {
    await openPanel();
    await click('Run');
    expect(panel()).not.toHaveTextContent('as it was run');
    type(args(), 'err');
    expect(panel()).toHaveTextContent('With ssh_check_dmesg_errors crit, as it was run.');
    expect(panel()).toHaveTextContent('CRITICAL: 2 errors');
    type(args(), 'crit');
    expect(panel()).not.toHaveTextContent('as it was run');
  });

  it.each([
    [new Error('The BMC is not set.'), 'BBUI has no result: The BMC is not set.'],
    [new LoginRefused(), 'BBUI has no result: Your login is no longer accepted.'],
  ])('says why there is no result', async (why, text) => {
    await openPanel({ testProbe: () => Promise.reject(why) });
    await click('Run');
    expect(screen.getByRole('status')).toHaveTextContent(text);
    expect(screen.queryByRole('group', { name: 'Output' })).toBeNull();
    expect(button('Run again')).toBeEnabled();
  });

  it('gives up the test before, and the last one when it closes', async () => {
    const signals: AbortSignal[] = [];
    const first = heldAnswer<ProbeTest>();
    const { testProbe } = await openPanel({
      testProbe: ({ signal }) => {
        signals.push(signal!);
        return signals.length === 1 ? first.answer : new Promise(() => {});
      },
    });
    expect(testProbe).not.toHaveBeenCalled();
    await click('Run');
    expect(screen.getByRole('status')).toHaveTextContent('Running on c017…');
    await click('Run again');
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    // The one given up answers all the same: it says nothing here.
    await act(async () => first.resolve(FAILED));
    expect(screen.getByRole('status')).toHaveTextContent('Running on c017…');
    await click('Close drawer');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);
    expect(button('Test a probe…')).toHaveFocus();
  });

  it('refuses the arguments that do not reach the host, and a probe that is not there', async () => {
    await openPanel();
    type(args(), 'crité');
    expect(args()).toBeInvalid();
    expect(button('Run')).toBeDisabled();
    expect(button('Add it to a group…')).toBeDisabled();
    // A name that no script has is a search, and the field goes back to its probe.
    type(probe(), 'nothing_like_it');
    fireEvent.blur(probe());
    expect(probe()).toHaveValue('Kernel errors ssh_check_dmesg_errors');
  });

  it('lists the probes on a query by their own name, and runs their script', async () => {
    const { testProbe } = await openPanel({ host: 'g042' });
    pick(/check_prometheus@node_temperature/);
    expect(args()).toHaveDisplayValue(/ above \d+$/);
    await click('Run');
    expect(testProbe.mock.calls[0]![0]).toMatchObject({ host: 'g042', probe: 'check_prometheus' });
  });

  it('starts without arguments for a probe that the host does not have', async () => {
    await openPanel();
    pick(/ssh_check_fs_mount/);
    expect(args()).toHaveValue('');
    expect(panel()).toHaveTextContent('No group sets it on this host.');
  });

  it('works on a host of which Supervision says nothing', async () => {
    await openPanel({ supervision: null });
    expect(probe()).toHaveValue('');
    expect(button('Run')).toBeDisabled();
    pick(/ssh_check_fs_usage/);
    expect(button('Run')).toBeEnabled();
    expect(panel()).not.toHaveTextContent('on this host.');
  });

  it('leads to the panel that adds it to a group, as it is typed', async () => {
    await openPanel();
    type(args(), 'err');
    await click('Add it to a group…');
    await act(() => vi.dynamicImportSettled());
    const added = within(await screen.findByRole('dialog', { name: 'Add a probe' }));
    expect(added.getByRole('radio', { name: 'Groups' })).toBeChecked();
    expect(added.getByRole('combobox', { name: 'Probe' })).toHaveValue(
      'Kernel errors ssh_check_dmesg_errors'
    );
    expect(added.getByRole('textbox', { name: 'Arguments' })).toHaveValue('err');
    fireEvent.click(added.getByRole('button', { name: 'Close drawer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(button('Test a probe…')).toHaveFocus();
    cleanup();
  });

  it('leads to the fields of a query for a probe on one', async () => {
    await openPanel({ host: 'g042' });
    pick(/check_prometheus@node_temperature/);
    const [, query, threshold] = /^'(.+)' above (\d+)$/.exec((args() as HTMLInputElement).value)!;
    await click('Add it to a group…');
    await act(() => vi.dynamicImportSettled());
    const added = within(await screen.findByRole('dialog', { name: 'Add a probe' }));
    expect(added.getByRole('radio', { name: 'Prometheus query' })).toBeChecked();
    expect(added.getByRole('textbox', { name: 'Name' })).toHaveValue('node_temperature');
    expect(added.getByRole('textbox', { name: 'Query' })).toHaveValue(query);
    expect(added.getByRole('textbox', { name: 'Threshold' })).toHaveValue(threshold);
  });
});
