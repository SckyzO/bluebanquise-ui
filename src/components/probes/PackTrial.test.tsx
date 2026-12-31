import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DirectorProvider } from '../../app/directorContext';
import type { ProbeTest } from '../../data/checks';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { heldAnswer } from '../../test-answer';
import { AddProbePanel } from './AddProbePanel';

// jsdom has no layout: the lists of suggestions scroll nowhere.
Element.prototype.scrollTo ??= () => {};

const MOUNT = '/scratch 10.20.5.1@o2ib:/scratch';
const PASS: ProbeTest = { ok: true, exitCode: 0, tookMs: 400, output: 'OK: mounted' };
const FAIL: ProbeTest = {
  ok: false,
  exitCode: 2,
  tookMs: 300,
  output: 'CRITICAL: /scratch is not mounted',
};

type Asked = Parameters<DataSource['testProbe']>[0];

/** The panel on the demo, with the mount probe on `where`; c003 fails unless `answer` says others. */
async function renderTrial(
  answer: (q: Asked) => Promise<ProbeTest> = ({ host }) =>
    Promise.resolve(host === 'c003' ? FAIL : PASS),
  where: string | null = null
) {
  const testProbe = vi.fn(answer);
  const demo = createSimulatorSource();
  const source: DataSource = { ...demo, testProbe };
  await act(async () => {
    render(
      <DirectorProvider director={demo.director}>
        <DataSourceProvider source={source}>
          <AddProbePanel draft={{ probe: 'ssh_check_fs_mount', args: MOUNT }} onClose={() => {}} />
        </DataSourceProvider>
      </DirectorProvider>
    );
  });
  if (where === null) addGroup('fn_compute');
  else {
    fireEvent.click(screen.getByRole('radio', { name: 'Some hosts' }));
    type(screen.getByRole('textbox', { name: 'Hosts' }), where);
  }
  return Object.assign(testProbe, { director: demo.director });
}

const panel = () => screen.getByRole('dialog', { name: 'Add a probe' });
const triedOn = () => screen.getByRole('textbox', { name: 'On these hosts, 16 at most' });
const args = () => screen.getByRole('textbox', { name: 'Arguments' });
const count = () => screen.queryByRole('textbox', { name: /^Type \d+ to see the lines$/ });
const button = (name: string) => screen.getByRole('button', { name });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const click = (name: string) => act(async () => void fireEvent.click(button(name)));
const rows = () =>
  within(screen.getByRole('table', { name: 'Results' }))
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent)
    );
function addGroup(name: string) {
  const field = screen.getByRole('combobox', { name: 'Groups' });
  type(field, name);
  fireEvent.keyDown(field, { key: 'Enter' });
}

describe('the trial of a probe of the pack', () => {
  it('runs on the first four hosts once it is asked, and says what would stop', async () => {
    const testProbe = await renderTrial();
    expect(triedOn()).toHaveValue('c[001-004]');
    expect(panel()).toHaveTextContent('nothing is written: no error, no drain');
    expect(panel()).toHaveTextContent('Nothing runs until you press Try it.');
    expect(count()).toHaveAccessibleName('Type 384 to see the lines');
    expect(testProbe).not.toHaveBeenCalled();

    await click('Try it');
    expect(testProbe.mock.calls.map(([{ host, probe, args: a }]) => [host, probe, a])).toEqual(
      ['c001', 'c002', 'c003', 'c004'].map((host) => [host, 'ssh_check_fs_mount', MOUNT])
    );
    expect(rows()).toEqual([
      ['c001', 'OK', '0.4 s', 'OK: mounted'],
      ['c002', 'OK', '0.4 s', 'OK: mounted'],
      ['c003', 'Critical', '0.3 s', 'CRITICAL: /scratch is not mounted'],
      ['c004', 'OK', '0.4 s', 'OK: mounted'],
    ]);
    expect(panel()).toHaveTextContent(
      '1 of 4 fails. Once added, this probe would stop c003 and Slurm would drain it. The other 380 were not tried. The trial itself stopped nothing.'
    );
    // It was tried: the lines come without the count.
    expect(count()).toBeNull();
    expect(button('Copy the lines')).toBeEnabled();
    expect(button('Try again')).toBeEnabled();
  });

  it('forgets the trial when the form changes', async () => {
    await renderTrial();
    await click('Try it');
    type(args(), '/scratch');
    expect(screen.queryByRole('table', { name: 'Results' })).toBeNull();
    expect(count()).not.toBeNull();
    expect(button('Try it')).toBeInTheDocument();
  });

  it('follows step 2 until its hosts are typed', async () => {
    await renderTrial(undefined, 'c[010-019]');
    expect(triedOn()).toHaveValue('c[010-013]');
    type(screen.getByRole('textbox', { name: 'Hosts' }), 'c[020-021]');
    expect(triedOn()).toHaveValue('c[020-021]');
    type(triedOn(), 'c021');
    type(screen.getByRole('textbox', { name: 'Hosts' }), 'c[021-030]');
    expect(triedOn()).toHaveValue('c021');
    await click('Try it');
    expect(panel()).toHaveTextContent('It passes. The other 9 were not tried.');
  });

  it.each([
    ['c[001-017]', '17 hosts: 16 at most.'],
    ['c001,g042', 'Not in step 2: g042.'],
    ['c001,c999', 'Not in the inventory: c999.'],
  ])('refuses %s', async (hosts, why) => {
    const testProbe = await renderTrial();
    type(triedOn(), hosts);
    expect(triedOn()).toHaveAccessibleDescription(why);
    expect(button('Try it')).toBeDisabled();
    fireEvent.keyDown(triedOn(), { key: 'Enter' });
    expect(testProbe).not.toHaveBeenCalled();
  });

  it('runs on sixteen, with Enter, and shows them all', async () => {
    const testProbe = await renderTrial();
    type(triedOn(), 'c[001-016]');
    await act(async () => void fireEvent.keyDown(triedOn(), { key: 'Enter' }));
    expect(testProbe).toHaveBeenCalledTimes(16);
    expect(rows()).toHaveLength(16);
  });

  it('gives each result as it comes, and its reason to a host that has none', async () => {
    const slow = heldAnswer<ProbeTest>();
    await renderTrial(({ host }) => {
      if (host === 'c002') return Promise.reject(new Error('The host is not known.'));
      return host === 'c004' ? slow.answer : Promise.resolve(PASS);
    });
    await click('Try it');
    expect(rows().map((row) => row[1])).toEqual(['OK', 'No result', 'OK', 'Running']);
    expect(rows()[1]![3]).toBe('The host is not known.');
    expect(panel()).toHaveTextContent('Running on 4 hosts…');
    expect(count()).not.toBeNull();
    await act(async () => slow.resolve(PASS));
    expect(panel()).toHaveTextContent('None of the 3 that were checked fails.');
    expect(panel()).toHaveTextContent('No result on 1 host: c002.');
    expect(count()).toBeNull();
  });

  it('asks the count as before when no host was checked', async () => {
    await renderTrial(() => Promise.reject(new Error('No answer')));
    await click('Try it');
    expect(panel()).toHaveTextContent('The trial says nothing of this probe.');
    expect(count()).toHaveAccessibleName('Type 384 to see the lines');
    // A count typed before another trial is for the one before.
    type(count()!, '384');
    expect(count()).toHaveValue('384');
    await click('Try again');
    expect(count()).toHaveValue('');
  });

  it('asks the count again when every host fails and others were not tried', async () => {
    await renderTrial(() => Promise.resolve(FAIL));
    type(count()!, '384');
    expect(button('Copy the lines')).toBeEnabled();
    await click('Try it');
    expect(count()).toHaveAccessibleName('Type 384 to see the lines');
    expect(count()).toHaveValue('');
    expect(count()).toHaveAccessibleDescription(
      'Asked because every host checked fails. The other 380 were not tried.'
    );
    expect(button('Copy the lines')).toBeDisabled();
    type(count()!, '4');
    expect(button('Copy the lines')).toBeDisabled();
    type(count()!, '384');
    expect(button('Copy the lines')).toBeEnabled();
  });

  it('does not take a count typed while the hosts ran', async () => {
    const slow = heldAnswer<ProbeTest>();
    await renderTrial(({ host }) => (host === 'c004' ? slow.answer : Promise.resolve(FAIL)));
    await click('Try it');
    type(count()!, '384');
    expect(button('Copy the lines')).toBeEnabled();
    await act(async () => slow.resolve(FAIL));
    expect(panel()).toHaveTextContent('4 of 4 fail.');
    expect(count()).toHaveValue('');
    expect(button('Copy the lines')).toBeDisabled();
  });

  it('asks a count typed during a run again in the next', async () => {
    const all: ReturnType<typeof heldAnswer<ProbeTest>>[] = [];
    await renderTrial(() => {
      const one = heldAnswer<ProbeTest>();
      all.push(one);
      return one.answer;
    });
    await click('Try it');
    type(count()!, '384');
    await click('Try again');
    expect(count()).toHaveValue('');
    await act(async () => all.forEach((one) => one.resolve(PASS)));
  });

  it('says that it counts the known hosts only beside a group nobody knows', async () => {
    await renderTrial(() => Promise.resolve(FAIL));
    addGroup('gpu_old');
    await click('Try it');
    expect(panel()).toHaveTextContent('BBUI cannot say how many others were not tried.');
    expect(count()).toHaveAccessibleName('Type 384 to see the lines');
    expect(count()).toHaveAccessibleDescription(
      'Asked because every host checked fails. At least 380 others were not tried.'
    );
  });

  it('does not speak of other hosts while step 2 has none', async () => {
    await renderTrial(() => Promise.resolve(FAIL), '');
    type(triedOn(), 'c001');
    await click('Try it');
    expect(panel()).toHaveTextContent('It fails. The trial itself stopped nothing.');
  });

  it('asks it with sixteen failed hosts out of seventeen, as above sixteen everywhere', async () => {
    await renderTrial(() => Promise.resolve(FAIL), 'c[001-017]');
    type(triedOn(), 'c[001-016]');
    await click('Try it');
    expect(count()).toHaveAccessibleName('Type 17 to see the lines');
    expect(count()).toHaveAccessibleDescription(
      'Asked because every host checked fails. 1 other host was not tried.'
    );
  });

  it.each([
    ['sixteen hosts in all', 'c[001-016]', 'c[001-004]'],
    ['every host tried', 'c[001-004]', 'c[001-004]'],
  ])('gives the lines after a failure on each one with %s', async (_, where, on) => {
    await renderTrial(() => Promise.resolve(FAIL), where);
    expect(triedOn()).toHaveValue(on);
    await click('Try it');
    expect(panel()).toHaveTextContent('4 of 4 fail.');
    expect(count()).toBeNull();
    expect(button('Copy the lines')).toBeEnabled();
  });

  it('goes with its cluster when the demo makes another', async () => {
    const { director } = await renderTrial();
    await click('Try it');
    expect(screen.getByRole('table', { name: 'Results' })).toBeInTheDocument();
    await act(async () => director.reset());
    expect(screen.queryByRole('table', { name: 'Results' })).toBeNull();
    expect(count()).toHaveAccessibleName('Type 384 to see the lines');
  });

  it('gives up what still runs when the panel changes', async () => {
    const signals: AbortSignal[] = [];
    await renderTrial(({ signal }) => {
      signals.push(signal!);
      return new Promise(() => {});
    });
    await click('Try it');
    expect(signals.some((s) => s.aborted)).toBe(false);
    type(args(), '/scratch');
    expect(signals.every((s) => s.aborted)).toBe(true);
  });
});
