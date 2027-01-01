import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RoleContext, roleValue } from '../../app/role';
import type { ProbeScript } from '../../data/checks';
import { CAN_NOTHING } from '../../data/fixtures/can';
import { installLine, scriptSkeleton } from '../../data/probeScript';
import { ReadError } from '../../data/readError';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { heldAnswer } from '../../test-answer';
import { AddProbeButton } from './AddProbeButton';
import { AddProbePanel } from './AddProbePanel';

const NAME = 'ssh_check_site_health';
const MARK = '# Exit 3: not checked';
const UNSEEN = "BBUI cannot see this site's scripts: check that this name is free.";
const LISTED =
  'Once it is there, it is in the list of “Probe of the pack”: try it on one host, then add it to a group.';
const TYPED =
  'Once it is there, type its name in “Probe of the pack”: try it on one host, then add it to a group.';

Element.prototype.scrollTo ??= () => {};
const writeText = vi.fn<(text: string) => Promise<void>>();
beforeEach(() => {
  writeText.mockReset().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});
afterEach(() => void Reflect.deleteProperty(navigator, 'clipboard'));

/** The panel on "Your own script", on the demo or on a site with these scripts. */
async function renderScript(scripts?: () => Promise<ProbeScript[]>) {
  const source: DataSource = createSimulatorSource();
  if (scripts) {
    source.queryProbeScripts = async () => ({ test: false, scripts: await scripts() });
  }
  const queryTrial = vi.spyOn(source, 'queryTrial');
  await act(async () => {
    render(
      <DataSourceProvider source={source}>
        <AddProbePanel onClose={() => {}} />
      </DataSourceProvider>
    );
  });
  fireEvent.click(kind('Your own script'));
  return { queryTrial };
}

const panel = () => screen.getByRole('dialog', { name: 'Add a probe' });
const kind = (name: string) => screen.getByRole('radio', { name });
const field = () => screen.getByRole('textbox', { name: 'Name' });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const block = (name: string) => screen.queryByRole('group', { name });
const button = (name: string) => screen.getByRole('button', { name });
const press = (el: HTMLElement) => act(async () => void fireEvent.click(el));
const script = (name: string, onHost = true): ProbeScript => ({
  name,
  onHost,
  usage: null,
  needsArgs: false,
});

it('gives a script to start from and the command that installs it, and copies each', async () => {
  await renderScript();
  expect(panel()).toHaveAccessibleDescription('BBUI prepares it. The inventory holds it.');
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
    'What it is',
    'Start from this',
    'Install it on the management host',
  ]);
  expect(field()).toHaveValue(NAME);
  expect(field()).toHaveAccessibleDescription(
    "A name that starts with ssh_ runs on the host. Any other runs on the management host, with the host's name first."
  );
  expect(panel()).toHaveTextContent(
    '0 is healthy, 2 is an error, 3 is not checked. A command that fails is never “no error found”.'
  );
  expect(panel()).toHaveTextContent(LISTED);
  expect(panel()).toHaveTextContent('BBUI never sends a script');
  expect(panel()).not.toHaveTextContent('The whole block');

  const text = `${scriptSkeleton(NAME, true)}\n`;
  expect(text).toContain(MARK);
  await press(button('Copy the script'));
  expect(writeText).toHaveBeenLastCalledWith(text);
  await press(within(block('management host, as root')!).getByRole('button', { name: 'Copy' }));
  expect(writeText).toHaveBeenLastCalledWith(`${installLine(NAME)}\n`);
  await press(within(block(NAME)!).getByRole('button', { name: 'Copy' }));
  expect(writeText).toHaveBeenLastCalledWith(text);
});

it('follows the name typed', async () => {
  await renderScript();
  type('check_licenses');
  await press(button('Copy the script'));
  expect(writeText).toHaveBeenLastCalledWith(`${scriptSkeleton('check_licenses', true)}\n`);
  expect(block('management host, as root')).toHaveTextContent('install -m 755 check_licenses');
});

it.each([
  ['a/b', 'Only letters, digits and _.'],
  ['ssh_gather', 'The pack uses this name already.'],
  ['ssh_check_lustre', 'The site has a script of this name already.'],
])('refuses %s, and gives neither a script nor a command', async (name, error) => {
  await renderScript(async () => [script('ssh_check_lustre'), script('check_prometheus', false)]);
  type(name);
  expect(field()).toBeInvalid();
  expect(panel()).toHaveTextContent(error);
  expect(screen.getByText('Correct the name to see the script.')).toBeInTheDocument();
  expect(screen.queryAllByRole('group')).toEqual([]);
  expect(button('Copy the script')).toBeDisabled();
});

it('waits for a name without calling an empty one wrong', async () => {
  await renderScript();
  type('');
  expect(field()).not.toBeInvalid();
  expect(screen.getByText('Give it a name to see the script.')).toBeInTheDocument();
  expect(button('Copy the script')).toBeDisabled();
});

it('says nothing of 3 on a site where it is an error', async () => {
  await renderScript(async () => [script('ssh_check_lustre')]);
  expect(panel()).toHaveTextContent('0 is healthy, 2 is an error. A command that fails');
  expect(panel()).not.toHaveTextContent('not checked');
  expect(panel()).toHaveTextContent(LISTED);
  expect(panel()).not.toHaveTextContent(UNSEEN);
});

it.each([
  ['has no list', new ReadError('absent', 'No such route.')],
  ['does not answer', new Error('No answer.')],
])('leaves the check of the name to the reader when Supervision %s', async (_, error) => {
  await renderScript(() => Promise.reject(error));
  expect(panel()).toHaveTextContent(UNSEEN);
  expect(panel()).toHaveTextContent(TYPED);
  expect(panel()).not.toHaveTextContent(MARK);
  expect(button('Copy the script')).toBeEnabled();
  type('check_bmc');
  expect(panel()).toHaveTextContent('The pack uses this name already.');
});

it('says so when the browser refuses the copy, until the name changes', async () => {
  writeText.mockRejectedValue(new Error('denied'));
  await renderScript();
  await press(button('Copy the script'));
  const refusal = 'The browser refused the copy. Select the lines and copy them.';
  expect(screen.getByText(refusal)).toHaveAttribute('role', 'alert');
  type('check_other');
  expect(screen.queryByText(refusal)).toBeNull();
});

it('gives nothing to copy before the scripts of the site have come', async () => {
  const late = heldAnswer<ProbeScript[]>();
  await renderScript(() => late.answer);
  type('ssh_check_lustre');
  expect(screen.getAllByText('No answer yet from Supervision.')).toHaveLength(1);
  expect(panel()).toHaveTextContent(TYPED);
  expect(screen.queryAllByRole('group')).toEqual([]);
  expect(button('Copy the script')).toBeDisabled();
  await act(async () => late.resolve([script('ssh_check_lustre')]));
  expect(panel()).not.toHaveTextContent('No answer yet');
  expect(panel()).toHaveTextContent('The site has a script of this name already.');
});

it('asks for the scripts again when Supervision did not answer', async () => {
  const ask = vi.fn(() => Promise.reject<ProbeScript[]>(new Error('Supervision is down.')));
  await renderScript(ask);
  expect(panel()).toHaveTextContent('Supervision is down.');
  writeText.mockRejectedValue(new Error('denied'));
  await press(button('Copy the script'));
  expect(panel()).toHaveTextContent('The browser refused the copy.');
  ask.mockImplementation(() => Promise.resolve([script('check_prometheus', false)]));
  await press(button('Try again'));
  expect(ask).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('heading', { name: 'What it is' })).toHaveFocus();
  expect(panel()).not.toHaveTextContent('The browser refused the copy.');
  expect(panel()).not.toHaveTextContent(UNSEEN);
  expect(panel()).toHaveTextContent(MARK);
});

it('does not ask again for a list that the site does not have', async () => {
  await renderScript(() => Promise.reject(new ReadError('absent', 'No such route.')));
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

it('tries nothing, and leaves the query as it was typed', async () => {
  vi.useFakeTimers();
  try {
    const { queryTrial } = await renderScript();
    const groups = () => screen.getByRole('combobox', { name: 'Groups' });
    const other = (name: string, value: string) =>
      fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
    fireEvent.click(kind('Prometheus query'));
    type('high_load');
    other('Query', 'node_load1');
    other('Threshold', '60');
    fireEvent.change(groups(), { target: { value: 'fn_gpu' } });
    fireEvent.keyDown(groups(), { key: 'Enter' });
    fireEvent.click(kind('Your own script'));
    expect(field()).toHaveValue(NAME);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(queryTrial).not.toHaveBeenCalled();
    fireEvent.click(kind('Prometheus query'));
    expect(field()).toHaveValue('high_load');
    expect(panel()).toHaveTextContent('64 hosts.');
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(queryTrial).toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('is not for a viewer, for whom nothing is asked', async () => {
  const source = createSimulatorSource();
  const asked = [vi.spyOn(source, 'queryProbeScripts'), vi.spyOn(source, 'queryProbeGroups')];
  await act(async () => {
    render(
      <DataSourceProvider source={source}>
        <RoleContext value={roleValue({ user: 'jdoe', role: 'viewer' }, CAN_NOTHING, null)}>
          <AddProbeButton />
        </RoleContext>
      </DataSourceProvider>
    );
  });
  expect(screen.queryByRole('button')).toBeNull();
  asked.forEach((ask) => expect(ask).not.toHaveBeenCalled());
});
