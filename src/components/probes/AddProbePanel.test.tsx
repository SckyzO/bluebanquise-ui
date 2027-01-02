import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProbeGroup, ReadFailure } from '../../data/model';
import { ReadError } from '../../data/readError';
import { DataSourceProvider, type DataSource } from '../../data/source';
import { createSimulatorSource } from '../../sim';
import { createWorld, DEFAULT_SEED } from '../../sim/world';
import { heldAnswer } from '../../test-answer';
import { AddProbePanel } from './AddProbePanel';
import type { ProbeDraft } from './form';

const MOUNT = '/scratch 10.20.5.1@o2ib:/scratch';
const FILL_IN = 'Fill in the probe and where it goes to see the lines.';

// jsdom has no layout: the lists of suggestions scroll nowhere.
Element.prototype.scrollTo ??= () => {};

const writeText = vi.fn<(text: string) => Promise<void>>();
const setClipboard = (clipboard: { writeText: typeof writeText } | undefined) =>
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
beforeEach(() => {
  writeText.mockReset().mockResolvedValue();
  setClipboard({ writeText });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
  Reflect.deleteProperty(document, 'execCommand');
});

/** The panel on the demo, once the groups have answered, or on a source that `over` changes. */
async function renderPanel(
  draft: Partial<ProbeDraft> = {},
  over: (real: DataSource) => Partial<DataSource> = () => ({})
) {
  const real = createSimulatorSource();
  const source: DataSource = { ...real, ...over(real) };
  const onClose = vi.fn();
  await act(async () => {
    render(
      <DataSourceProvider source={source}>
        <AddProbePanel draft={draft} onClose={onClose} />
      </DataSourceProvider>
    );
  });
  return { onClose };
}

const panel = () => screen.getByRole('dialog', { name: 'Add a probe' });
const probe = () => screen.getByRole('combobox', { name: 'Probe' });
const args = () => screen.getByRole('textbox', { name: 'Arguments' });
const groupsField = () => screen.getByRole('combobox', { name: 'Groups' });
const hostsField = () => screen.getByRole('textbox', { name: 'Hosts' });
const newName = () => screen.getByRole('textbox', { name: 'Name of the new group' });
const count = () => screen.queryByRole('textbox', { name: /^Type \d+ to see the lines$/ });
const button = (name: string) => screen.getByRole('button', { name });
/** There once the lines are. */
const wholeBlock = () => screen.queryByRole('button', { name: 'Copy the whole block' });
const block = (name: string) => screen.getByRole('group', { name });
const blocks = () => screen.queryAllByRole('group');

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const addGroup = (name: string) => {
  type(groupsField(), name);
  fireEvent.keyDown(groupsField(), { key: 'Enter' });
};
const someHosts = (nodes: string) => {
  fireEvent.click(screen.getByRole('radio', { name: 'Some hosts' }));
  type(hostsField(), nodes);
};
const click = (el: HTMLElement) => act(async () => void fireEvent.click(el));

/** The marked lines of a block, as they read. */
const marked = (el: HTMLElement) =>
  [...el.querySelectorAll('[data-highlighted]')].map((line) => line.textContent);

describe('a probe of the pack on a group', () => {
  it('says what it checks and does, then gives the lines once the count is typed', async () => {
    await renderPanel();
    expect(panel()).toHaveAccessibleDescription(
      'BBUI prepares it and tries it. The inventory holds it.'
    );
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'What it checks',
      'Where',
      'Try it',
      'Add it to the inventory',
    ]);
    expect(panel()).toHaveTextContent(FILL_IN);
    expect(button('Copy the lines')).toBeDisabled();
    expect(wholeBlock()).toBeNull();

    fireEvent.focus(probe());
    expect(screen.queryByRole('option', { name: /ssh_gather/ })).toBeNull();
    fireEvent.mouseDown(
      screen.getByRole('option', { name: 'Filesystem mounted ssh_check_fs_mount' })
    );
    expect(probe()).toHaveValue('Filesystem mounted ssh_check_fs_mount');
    expect(probe()).toHaveAccessibleDescription(
      'The file system is mounted, from the expected source. Runs on the host, over SSH.'
    );
    expect(args()).toHaveAccessibleDescription(
      'Usage from the script: /mount/point expected_source'
    );
    type(args(), MOUNT);
    addGroup('fn_compute');
    expect(panel()).toHaveTextContent(
      '384 hosts. All of them are Slurm nodes, and fn_compute drains a node on its first failed probe.'
    );
    expect(panel()).toHaveTextContent(
      'fn_login sets this probe too, with the same arguments. No host is in both groups.'
    );

    expect(count()).toHaveAccessibleName('Type 384 to see the lines');
    expect(count()).toHaveAccessibleDescription(
      'Asked because nothing was tried on these 384 hosts.'
    );
    expect(blocks()).toEqual([]);
    expect(button('Copy the lines')).toBeDisabled();
    type(count()!, '383');
    expect(count()).toBeInvalid();
    expect(blocks()).toEqual([]);
    type(count()!, '384');
    expect(marked(block('fn_compute'))).toEqual([`      ssh_check_fs_mount: "${MOUNT}"`]);
    expect(within(block('fn_compute')).queryByRole('button')).toBeNull();
    expect(panel()).toHaveTextContent('group_vars/all/bluebanquise_supervision.yml');
    expect(panel()).toHaveTextContent(
      'Put them in the file where your site already sets bluebanquise_supervision_checks, indented as that file is. Never set it in a second file: Ansible keeps only one, and the probes of the other are gone.'
    );
    expect(panel()).toHaveTextContent(
      'Then apply the bluebanquise_supervision role on the management host. Its probe daemon restarts, and a pass of every host starts at once.'
    );
    expect(panel()).toHaveTextContent('To take it back: remove these lines and apply the role');
    expect(panel()).toHaveTextContent(
      '“Copy the whole block” is only for a site that does not set bluebanquise_supervision_checks yet. Where it is set, it would replace every other probe.'
    );

    await click(button('Copy the lines'));
    expect(writeText).toHaveBeenLastCalledWith(`      ssh_check_fs_mount: "${MOUNT}"\n`);
    expect(button('Copied')).toBeInTheDocument();
    await click(button('Copy the whole block'));
    expect(writeText).toHaveBeenLastCalledWith(
      `bluebanquise_supervision_checks:\n  fn_compute:\n    probes:\n      ssh_check_fs_mount: "${MOUNT}"\n`
    );
  });

  it('hides the lines again, and asks the count again, when the form changes', async () => {
    await renderPanel({ probe: 'ssh_check_fs_mount', args: MOUNT });
    addGroup('fn_compute');
    type(count()!, '384');
    expect(blocks()).toHaveLength(1);
    type(args(), `${MOUNT}2`);
    expect(count()).toHaveValue('');
    expect(blocks()).toEqual([]);
    expect(wholeBlock()).toBeNull();
  });

  it('asks the count again after each change of the form', async () => {
    await renderPanel({ probe: 'check_bmc' });
    const again = (change: () => void) => {
      type(count()!, '384');
      expect(blocks()).not.toEqual([]);
      change();
      expect(count()).toHaveValue('');
      expect(blocks()).toEqual([]);
    };
    addGroup('fn_compute');
    again(() => type(probe(), 'ssh_check_ib_errors'));
    again(() => addGroup('rack_z99'));
    someHosts('c[001-384]');
    again(() => type(newName(), 'probes_mine'));
    again(() => type(hostsField(), 'c[001-383],g001'));
  });

  it('counts once a host that is in two of the groups', async () => {
    await renderPanel({ probe: 'check_bmc' });
    addGroup('fn_compute');
    addGroup('hw_supermicro_as2125');
    expect(panel()).toHaveTextContent('384 hosts. All of them');
    expect(count()).toHaveAccessibleName('Type 384 to see the lines');
  });

  it('gives the lines at once for 16 hosts, and says how to take back a line it replaces', async () => {
    await renderPanel({ probe: 'ssh_check_fs_usage', args: '/ 85' });
    addGroup('rack_g03');
    expect(count()).toBeNull();
    expect(blocks()).toHaveLength(1);
    expect(panel()).toHaveTextContent('This replaces the line rack_g03 has: / 95.');
    expect(panel()).toHaveTextContent('To take it back: put / 95 back and apply the role again.');
  });

  it('knows the hosts of a rack, which is a group of the site with no block', async () => {
    await renderPanel({ probe: 'check_bmc' });
    fireEvent.focus(groupsField());
    const offered = screen.getAllByRole('option').map((o) => o.textContent);
    expect(offered).toContain('rack_r05');
    addGroup('rack_r05');
    expect(panel()).toHaveTextContent(
      '32 hosts. All of them are Slurm nodes, and fn_compute drains a node on its first failed probe.'
    );
    expect(panel()).not.toHaveTextContent('BBUI does not know which hosts');
    type(count()!, '32');
    expect(marked(block('rack_r05'))).toEqual(['  rack_r05:', '    probes:', '      check_bmc:']);
  });

  it('gives a block for each of several groups, and one block with all of them', async () => {
    await renderPanel({ probe: 'ssh_check_pcie_aer_errors' });
    addGroup('fn_login');
    addGroup('fn_service');
    expect(panel()).toHaveTextContent('12 hosts.');
    expect(screen.queryByRole('button', { name: 'Copy the lines' })).toBeNull();
    expect(within(block('fn_login')).getByRole('button', { name: 'Copy' })).toBeEnabled();
    await click(within(block('fn_service')).getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenLastCalledWith('      ssh_check_pcie_aer_errors:\n');
    await click(button('Copy the whole block'));
    expect(writeText).toHaveBeenLastCalledWith(
      'bluebanquise_supervision_checks:\n' +
        '  fn_login:\n    probes:\n      ssh_check_pcie_aer_errors:\n' +
        '  fn_service:\n    probes:\n      ssh_check_pcie_aer_errors:\n'
    );
  });

  it('has no foot with several groups where a probe cannot run alone', async () => {
    await renderPanel({ probe: 'ssh_check_pcie_aer_errors' }, (real) => ({
      can: { ...real.can, testProbe: false },
    }));
    // The line of the buttons, which one group has.
    const foot = () => panel().querySelector('.flex-nowrap');
    addGroup('fn_login');
    expect(foot()).not.toBeNull();
    addGroup('fn_service');
    expect(foot()).toBeNull();
  });

  it('takes a script and a group that nobody knows, and says so', async () => {
    await renderPanel();
    type(probe(), 'check_site');
    expect(probe()).toHaveAccessibleDescription(
      'BBUI does not know this script. If it is not on the management host, every host fails at its first pass.'
    );
    addGroup('rack_z99');
    expect(panel()).toHaveTextContent(
      'BBUI does not know which hosts are in this group, so it cannot say how many this probe would stop.'
    );
    expect(marked(block('rack_z99'))).toEqual(['  rack_z99:', '    probes:', '      check_site:']);
  });

  it('names the groups nobody knows among several, and says what it knows of the others', async () => {
    await renderPanel({ probe: 'check_bmc' });
    addGroup('rack_z99');
    addGroup('rack_z98');
    const unknown = (names: string) =>
      `BBUI does not know which hosts are in ${names}, so it cannot say how many this probe would stop.`;
    expect(panel()).toHaveTextContent(unknown('rack_z99 and rack_z98'));
    expect(panel()).not.toHaveTextContent('The other group');
    expect(screen.getByText('rack_z98', { selector: 'p span' })).toHaveClass('font-mono');
    addGroup('fn_gpu');
    expect(panel()).toHaveTextContent(unknown('rack_z99 and rack_z98'));
    expect(panel()).toHaveTextContent(
      'The other group: 64 hosts. All of them are Slurm nodes, and fn_gpu drains a node on its first failed probe.'
    );
    addGroup('fn_storage');
    expect(panel()).toHaveTextContent('The other groups: 90 hosts. fn_gpu drains 64 of them');
  });

  it('says whose hosts are not shared when several groups are chosen', async () => {
    await renderPanel({ probe: 'ssh_check_fs_mount', args: MOUNT });
    addGroup('fn_compute');
    addGroup('fn_gpu');
    expect(panel()).toHaveTextContent(
      'fn_login sets this probe too, with the same arguments. It shares no host with yours.'
    );
  });

  it('still asks the count of the hosts it knows beside a group nobody knows', async () => {
    await renderPanel({ probe: 'check_bmc' });
    addGroup('rack_z99');
    addGroup('fn_compute');
    expect(panel()).toHaveTextContent('The other group: 384 hosts. ');
    expect(panel()).not.toHaveTextContent('sets this probe');
    expect(count()).toHaveAccessibleName('Type 384 to see the lines');
    expect(blocks()).toEqual([]);
  });

  it('says that a known group has no host, and nothing of what a failure would do', async () => {
    const empty: ProbeGroup = {
      name: 'rack_new',
      kind: 'custom',
      hosts: [],
      probes: [],
      driftCheck: null,
      onFail: null,
      sshUser: null,
    };
    await renderPanel({ probe: 'check_bmc' }, () => ({
      queryProbeGroups: () => Promise.resolve([empty]),
    }));
    addGroup('rack_new');
    expect(panel()).toHaveTextContent('No host is in this group.');
    expect(panel()).not.toHaveTextContent('A failed probe');
    expect(blocks()).toHaveLength(1);
  });

  it('takes the name of a script typed whole, or its label, as that script', async () => {
    await renderPanel();
    type(probe(), ' ssh_check_fs_usage ');
    expect(args()).toHaveAccessibleDescription('Usage from the script: /path 80');
    type(probe(), 'BMC answers check_bmc');
    expect(probe()).toHaveAccessibleDescription(
      'The BMC answers, and reports no fault. Runs on the management host.'
    );
  });

  it('refuses a name that no script or group may have, under its field', async () => {
    await renderPanel();
    type(probe(), 'my probe');
    expect(probe()).toBeInvalid();
    expect(probe()).toHaveAccessibleDescription(
      'Only letters, digits, _ - and . in the name of a script.'
    );
    addGroup('a/b');
    expect(groupsField()).toBeInvalid();
    expect(groupsField()).toHaveAccessibleDescription(
      /^Only letters, digits, _ - and \. in the name of a group\./
    );
    expect(panel()).toHaveTextContent('Correct the groups to see the lines.');
  });

  it('holds the lines back while a group is typed and not entered', async () => {
    await renderPanel({ probe: 'check_bmc' });
    addGroup('fn_login');
    expect(blocks()).toHaveLength(1);
    type(groupsField(), 'fn_service');
    expect(panel()).toHaveTextContent(
      'Press Enter to add fn_service, or clear the field, to see the lines.'
    );
    expect(groupsField()).toHaveAccessibleDescription(/^Press Enter or comma to add a tag\./);
    expect(blocks()).toEqual([]);
    expect(button('Copy the lines')).toBeDisabled();
    expect(wholeBlock()).toBeNull();
    type(groupsField(), '');
    expect(blocks()).toHaveLength(1);
    type(groupsField(), 'fn_service');
    fireEvent.keyDown(groupsField(), { key: 'Enter' });
    expect(blocks()).toHaveLength(2);
    // One that is there already only leaves the field.
    addGroup('fn_service');
    expect(groupsField()).toHaveValue('');
    expect(blocks()).toHaveLength(2);
  });

  it('holds the lines back while a group is refused', async () => {
    await renderPanel({ probe: 'check_bmc' });
    addGroup('fn_login');
    addGroup('a/b');
    expect(panel()).toHaveTextContent('Correct the groups to see the lines.');
    expect(blocks()).toEqual([]);
    expect(button('Copy the lines')).toBeDisabled();
    expect(wholeBlock()).toBeNull();
    type(groupsField(), '');
    expect(blocks()).toHaveLength(1);
  });

  it('holds them back too for a group refused in a paste, which leaves the field empty', async () => {
    await renderPanel({ probe: 'check_bmc' });
    fireEvent.paste(groupsField(), { clipboardData: { getData: () => 'fn_login,a/b' } });
    expect(groupsField()).toHaveValue('');
    expect(groupsField()).toBeInvalid();
    expect(panel()).toHaveTextContent('Correct the groups to see the lines.');
    fireEvent.keyDown(groupsField(), { key: 'Tab' });
    expect(blocks()).toEqual([]);
    addGroup('fn_service');
    expect(blocks()).toHaveLength(2);
  });

  it('has nothing pending once a suggestion is picked, or on the way back to Groups', async () => {
    await renderPanel({ probe: 'check_bmc' });
    type(groupsField(), 'log');
    fireEvent.mouseDown(screen.getByRole('option', { name: 'fn_login' }));
    expect(groupsField()).toHaveValue('');
    expect(blocks()).toHaveLength(1);
    type(groupsField(), 'fn_ser');
    fireEvent.click(screen.getByRole('radio', { name: 'Some hosts' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Groups' }));
    expect(groupsField()).toHaveValue('');
    expect(blocks()).toHaveLength(1);
  });

  it('refuses a template, then a quote for a probe that runs on the host', async () => {
    await renderPanel({ probe: 'ssh_check_fs_usage', args: '{{ path }} 80' });
    addGroup('fn_login');
    expect(args()).toBeInvalid();
    expect(args()).toHaveAccessibleDescription(/Ansible would read this as a template\.$/);
    expect(blocks()).toEqual([]);
    type(args(), "'/' 80");
    expect(args()).toHaveAccessibleDescription(
      /Only letters, digits and \/ \. , : @ \+ - _ = %\.$/
    );
    expect(blocks()).toEqual([]);
    expect(panel()).toHaveTextContent(FILL_IN);
    // The rule is that of the scripts that go over SSH.
    type(probe(), 'check_site');
    expect(args()).toBeValid();
    expect(blocks()).toHaveLength(1);
  });

  it('gives no lines for a script that needs arguments and has none', async () => {
    await renderPanel({ probe: 'ssh_check_fs_mount', args: ' ' });
    addGroup('fn_login');
    expect(args()).toBeRequired();
    expect(panel()).toHaveTextContent('This probe fails on every host without its arguments.');
    expect(blocks()).toEqual([]);
    expect(button('Copy the lines')).toBeDisabled();
    type(args(), MOUNT);
    expect(blocks()).toHaveLength(1);
    // The others have a default or take none, and BBUI knows nothing of a script of the site.
    for (const free of ['ssh_check_dmesg_errors', 'check_site']) {
      type(probe(), free);
      type(args(), '');
      expect(args()).not.toBeRequired();
      expect(blocks()).toHaveLength(1);
    }
  });

  it.each([
    [false, true, "This site's Supervision cannot run one probe alone."],
    [true, false, 'BBUI cannot run one probe alone on a live site yet.'],
  ])('says how to try it by hand: Supervision can %s, BBUI may %s', async (test, may, why) => {
    await renderPanel({}, (real) => ({
      can: { ...real.can, testProbe: may },
      queryProbeScripts: async () => ({ ...(await real.queryProbeScripts()), test }),
    }));
    expect(panel()).toHaveAccessibleDescription('BBUI prepares it. The inventory holds it.');
    expect(panel()).toHaveTextContent(
      `${why} To try it: put one host in maintenance, add the probe for it, apply the role, then use Probe now. If it fails, take the lines out and apply the role again before you end the maintenance.`
    );
    expect(screen.queryByRole('button', { name: 'Try it' })).toBeNull();
  });

  it('does not say what Supervision can run when its answer did not come', async () => {
    await renderPanel({}, () => ({
      queryProbeScripts: () =>
        Promise.reject(new ReadError('down', 'Supervision does not answer.')),
    }));
    expect(panel()).toHaveTextContent(
      "BBUI cannot see whether this site's Supervision can run one probe alone. To try it: put one host in maintenance"
    );
    expect(panel()).not.toHaveTextContent('cannot run one probe alone');
  });

  it('says neither until Supervision has answered', async () => {
    await renderPanel({}, () => ({ queryProbeScripts: () => new Promise(() => {}) }));
    expect(panel()).toHaveTextContent('Asking Supervision what it can run…');
    expect(panel()).not.toHaveTextContent('put one host in maintenance');
  });
});

describe('a probe of the pack on some hosts', () => {
  it('makes a group for them, named after the probe until its name is edited', async () => {
    await renderPanel({ probe: 'ssh_check_fs_usage', args: '/ 95' });
    someHosts('io[07-08]');
    expect(newName()).toHaveValue('probes_ssh_check_fs_usage');
    type(probe(), 'site-probe.sh');
    expect(newName()).toHaveValue('probes_site_probe_sh');
    type(newName(), 'probes_scratch_servers');
    type(probe(), 'ssh_check_fs_usage');
    expect(newName()).toHaveValue('probes_scratch_servers');

    expect(hostsField()).toHaveAccessibleDescription(
      '2 hosts. Supervision sets probes on groups only, so the lines make a group for them.'
    );
    expect(panel()).toHaveTextContent(
      'fn_storage sets this probe on them with / 90. Yours wins, because its lines come after.'
    );
    expect(panel()).toHaveTextContent(
      'These hosts are not drained: they are not Slurm nodes. A failed probe puts them in error.'
    );
    expect(count()).toBeNull();
    expect(blocks()).toHaveLength(2);
    const file = block('cluster/groups/probes_scratch_servers');
    expect(file.querySelector('code')).toHaveTextContent('[probes_scratch_servers] io[07:08]');
    await click(within(file).getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenLastCalledWith('[probes_scratch_servers]\nio[07:08]\n');
    const probes = '  probes_scratch_servers:\n    probes:\n      ssh_check_fs_usage: "/ 95"\n';
    await click(button('Copy the lines'));
    expect(writeText).toHaveBeenLastCalledWith(probes);
    await click(button('Copy the whole block'));
    expect(writeText).toHaveBeenLastCalledWith(`bluebanquise_supervision_checks:\n${probes}`);
    expect(panel()).toHaveTextContent('Remove the group from cluster/groups too.');
    // The lines of the group go in another file.
    expect(panel()).toHaveTextContent(
      "Put the probe's lines in the file where your site already sets bluebanquise_supervision_checks, indented as that file is. Never set it in a second file: Ansible keeps only one, and the probes of the other are gone."
    );
    expect(panel()).not.toHaveTextContent('Put them in the file');
  });

  it('opens on the hosts of the draft', async () => {
    await renderPanel({ hosts: ['c017'] });
    expect(screen.getByRole('radio', { name: 'Some hosts' })).toBeChecked();
    expect(hostsField()).toHaveValue('c017');
    expect(hostsField()).toHaveAccessibleDescription(
      '1 host. Supervision sets probes on groups only, so the lines make a group for it.'
    );
    expect(newName()).toHaveValue('');
    expect(newName()).toBeValid();
    // Even here, where the site gives its groups: one of another kind with no block is in no list.
    expect(newName()).toHaveAccessibleDescription(
      'BBUI cannot see every group of the site: check that this name is free.'
    );
  });

  it.each([
    ['1x', 'Only letters, digits and _, and no digit first.'],
    ['probes-x', 'Only letters, digits and _, and no digit first.'],
    ['fn-x', 'Only letters, digits and _, and no digit first.'],
    ['fn_storage', 'The packs sort the hosts by fn_, hw_ and os_: take another start.'],
    ['rack_g03', 'The site has a group of this name already.'],
    // With no block: the hosts say it.
    ['rack_r05', 'The site has a group of this name already.'],
    ['all', 'The site has a group of this name already.'],
  ])('refuses %s for the new group', async (name, why) => {
    await renderPanel({ probe: 'check_bmc', hosts: ['c001'] });
    expect(blocks()).toHaveLength(2);
    type(newName(), name);
    expect(newName()).toBeInvalid();
    expect(newName()).toHaveAccessibleDescription(expect.stringContaining(why));
    expect(blocks()).toEqual([]);
  });

  it('refuses a node set it cannot read, and hosts that are not in the inventory', async () => {
    await renderPanel({ probe: 'check_bmc' });
    someHosts('c[001-');
    expect(hostsField()).toBeInvalid();
    expect(hostsField()).toHaveAccessibleDescription('"[" not closed in "c[001-"');
    expect(blocks()).toEqual([]);
    type(hostsField(), 'c001,c999');
    expect(hostsField()).toHaveAccessibleDescription('Not in the inventory: c999.');
    expect(blocks()).toEqual([]);
    type(hostsField(), 'c[900-999]');
    expect(hostsField()).toHaveAccessibleDescription(
      'Not in the inventory: c[900-907] and 92 more.'
    );
    expect(button('Copy the lines')).toBeDisabled();
  });
});

describe('a site that does not give everything', () => {
  it('without its groups, takes those of the inventory and says what it cannot see', async () => {
    await renderPanel({ probe: 'check_bmc' }, () => ({
      queryProbeGroups: () => Promise.reject(new ReadError('absent', 'No such route.')),
    }));
    fireEvent.focus(groupsField());
    const offered = screen.getAllByRole('option').map((o) => o.textContent);
    expect(offered).toContain('fn_login');
    expect(offered).toContain('os_rocky9');
    // Of a rack, only what the hosts say.
    expect(offered).toContain('rack_g03');
    addGroup('fn_compute');
    expect(panel()).toHaveTextContent(
      '384 hosts. BBUI cannot see whether a failed probe drains these nodes.'
    );
    expect(panel()).toHaveTextContent(
      'BBUI cannot see whether another group sets this probe already.'
    );
    type(count()!, '384');
    expect(marked(block('fn_compute'))).toEqual(['      check_bmc:']);
    const note =
      'If the group has this probe already, replace its line. If its block has no probes: line, add that line too. If it has no block, add the line with its name as well, after every other group. Never add a second bluebanquise_supervision_checks: line.';
    const notes = () => [...panel().querySelectorAll('p')].filter((p) => p.textContent === note);
    expect(notes()).toHaveLength(1);
    expect([...notes()[0].querySelectorAll('.font-mono')].map((el) => el.textContent)).toEqual([
      'probes:',
      'bluebanquise_supervision_checks:',
    ]);
    // Several groups give it once.
    addGroup('fn_login');
    type(count()!, '388');
    expect(blocks()).toHaveLength(2);
    expect(notes()).toHaveLength(1);
    expect(panel()).toHaveTextContent(
      'To take it back: remove these lines, or put back the line you replaced, and apply the role again.'
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    // The group made for some hosts is new, whatever the site has.
    someHosts('c001');
    expect(panel()).toHaveTextContent('To take it back: remove these lines and apply the role');
    expect(newName()).toHaveAccessibleDescription(
      'BBUI cannot see every group of the site: check that this name is free.'
    );
  });

  it('asks the groups again after another failure, and does without them meanwhile', async () => {
    const queryProbeGroups = vi
      .fn<() => Promise<ProbeGroup[]>>()
      .mockRejectedValueOnce(new ReadError('down', 'Supervision does not answer.'))
      .mockResolvedValue([]);
    await renderPanel({ probe: 'check_bmc' }, () => ({ queryProbeGroups }));
    addGroup('fn_compute');
    expect(panel()).toHaveTextContent('Supervision does not answer.');
    expect(panel()).toHaveTextContent('BBUI cannot see whether');
    type(count()!, '384');
    await click(button('Try again'));
    expect(count()).toHaveValue('');
    expect(queryProbeGroups).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    // The button is gone: the focus stays in the panel.
    expect(screen.getByRole('heading', { name: 'Where' })).toHaveFocus();
    expect(panel()).not.toHaveTextContent('BBUI cannot see whether');
  });

  it('gives no lines and no reach while the groups are asked', async () => {
    const { answer, resolve } = heldAnswer<ProbeGroup[]>();
    await renderPanel({ probe: 'check_bmc' }, () => ({ queryProbeGroups: () => answer }));
    addGroup('fn_login');
    expect(panel()).not.toHaveTextContent('4 hosts.');
    expect(panel()).not.toHaveTextContent('BBUI cannot see');
    expect(panel()).toHaveTextContent('No answer yet from Supervision.');
    expect(blocks()).toEqual([]);
    await act(async () => resolve([]));
    expect(panel()).toHaveTextContent('4 hosts.');
    expect(blocks()).toHaveLength(1);
  });

  it('does not say that nothing is drained before the Slurm pack has answered', async () => {
    await renderPanel({ probe: 'check_bmc', hosts: ['c001'] }, (real) => {
      const now = real.getSnapshot();
      const reads = { ...now.reads, slurmSummary: { asOf: null, failure: null } };
      const unread = { ...now, reads };
      return { getSnapshot: () => unread };
    });
    expect(panel()).toHaveTextContent('BBUI cannot see whether a failed probe drains this host.');
  });

  it('calls no host a node, nor not a node, on a site without the Slurm pack', async () => {
    await renderPanel({ probe: 'check_bmc' }, (real) => {
      const now = real.getSnapshot();
      const failure: ReadFailure = {
        kind: 'absent',
        message: 'No such route.',
        since: now.now,
        count: 1,
        refusedLogin: false,
      };
      const without = {
        ...now,
        hosts: now.hosts.map((h) => ({ ...h, slurm: null })),
        sources: { ...now.sources, slurm: { ...now.sources.slurm, asOf: 0, failure } },
        reads: { ...now.reads, slurmSummary: { asOf: null, failure } },
      };
      return { getSnapshot: () => without };
    });
    addGroup('fn_compute');
    expect(panel()).toHaveTextContent(
      '384 hosts. BBUI cannot see whether a failed probe drains these hosts.'
    );
    expect(panel()).not.toHaveTextContent('Slurm nodes');
    // No on_fail reaches a storage server: nothing drains it, whatever Slurm would say.
    someHosts('io[07-08]');
    expect(panel()).toHaveTextContent('No group drains them. A failed probe puts them in error.');
  });

  it('calls no host unknown before the host list has come', async () => {
    await renderPanel({ probe: 'check_bmc', hosts: ['c001'] }, (real) => {
      const now = real.getSnapshot();
      const reads = { ...now.reads, inventory: { asOf: null, failure: null } };
      const empty = { ...now, hosts: [], reads };
      return { getSnapshot: () => empty };
    });
    expect(hostsField()).toBeValid();
    expect(panel()).toHaveTextContent('No answer yet from the host list.');
    expect(blocks()).toEqual([]);
  });
});

describe('a copy', () => {
  /** What the panel says of a refusal. The button has an alert of its own, "Failed", before it. */
  const refusal = () =>
    screen.getByText(/^The browser refused the copy\./, { selector: '[role=alert]' });

  it('leaves its button as wide as it was', async () => {
    await renderPanel({ probe: 'check_bmc', hosts: ['c001'] });
    const pressed = button('Copy the lines');
    const written = pressed.textContent;
    await click(pressed);
    expect(pressed).toHaveAccessibleName('Copied');
    // Both labels are there all along, one over the other: the wider one gives the width.
    expect(pressed).toHaveTextContent(written);
  });

  it('works over http, where the page has no clipboard', async () => {
    setClipboard(undefined);
    let copied: string | undefined;
    document.execCommand = vi.fn(() => {
      copied = (document.activeElement as HTMLTextAreaElement).value;
      return true;
    });
    await renderPanel({ probe: 'check_bmc', hosts: ['c001'] });
    // As a press does in a browser: the copy gives the focus back to what had it.
    button('Copy the lines').focus();
    await click(button('Copy the lines'));
    expect(copied).toBe('  probes_check_bmc:\n    probes:\n      check_bmc:\n');
    expect(button('Copied')).toHaveFocus();
  });

  /** What a screen reader hears of a copy: Cosmos's fields have a status of their own. */
  const said = () => screen.getAllByRole('status').filter((el) => el.textContent === 'Copied');

  it('is said, and said again for one more', async () => {
    await renderPanel({ probe: 'check_bmc', hosts: ['c001'] });
    expect(said()).toEqual([]);
    await click(button('Copy the lines'));
    const [status] = said();
    const first = status.firstChild;
    await click(button('Copy the whole block'));
    expect(said()).toEqual([status]);
    // A new node: the same text left in place would not be read again.
    expect(status.firstChild).not.toBe(first);
    type(newName(), 'probes_other');
    expect(said()).toEqual([]);
  });

  it('says so each time the browser refuses it', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    await renderPanel({ probe: 'check_bmc', hosts: ['c001'] });
    const pressed = button('Copy the lines');
    await click(pressed);
    const first = refusal();
    expect(first).toHaveTextContent(
      /^The browser refused the copy\. Select the lines and copy them\.$/
    );
    expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
    expect(said()).toEqual([]);
    await click(pressed);
    expect(refusal()).not.toBe(first);
  });

  it('sends to the blocks when the whole block of several groups is refused', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    await renderPanel({ probe: 'check_bmc' });
    addGroup('fn_login');
    addGroup('fn_service');
    await click(button('Copy the whole block'));
    expect(refusal()).toHaveTextContent(
      /^The browser refused the copy\. Copy each block instead\.$/
    );
    await click(within(block('fn_login')).getByRole('button', { name: 'Copy' }));
    expect(refusal()).toHaveTextContent('Select the lines and copy them.');
  });
});

describe('the way out', () => {
  it('closes on its cross and on Escape, but Escape closes an open list first', async () => {
    const { onClose } = await renderPanel();
    for (const field of [probe(), groupsField()]) {
      onClose.mockClear();
      fireEvent.focus(field);
      expect(field).toHaveAttribute('aria-expanded', 'true');
      fireEvent.keyDown(field, { key: 'Escape' });
      expect(field).toHaveAttribute('aria-expanded', 'false');
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.keyDown(field, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);
    }
    onClose.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /^Close/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('writes a count of thousands with a space', async () => {
    const large = createSimulatorSource(createWorld(Date.now(), DEFAULT_SEED, 'large'));
    await renderPanel({}, () => large);
    fireEvent.focus(probe());
    fireEvent.mouseDown(
      screen.getByRole('option', { name: 'Filesystem mounted ssh_check_fs_mount' })
    );
    type(args(), MOUNT);
    addGroup('fn_compute');
    expect(panel()).toHaveTextContent('8 960 hosts. All of them are Slurm nodes');
    expect(panel()).toHaveTextContent('nothing was tried on these 8 960 hosts.');
  }, 20_000);

  it('gives the focus back to its opener', async () => {
    function Opener() {
      const opener = useRef<HTMLButtonElement>(null);
      const [open, setOpen] = useState(false);
      return (
        <>
          <button ref={opener} onClick={() => setOpen(true)}>
            Open
          </button>
          {open && <AddProbePanel onClose={() => setOpen(false)} returnFocus={opener} />}
        </>
      );
    }
    render(
      <DataSourceProvider source={createSimulatorSource()}>
        <Opener />
      </DataSourceProvider>
    );
    await click(button('Open'));
    expect(screen.getByRole('heading', { name: 'Add a probe' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(button('Open')).toHaveFocus());
  });
});
