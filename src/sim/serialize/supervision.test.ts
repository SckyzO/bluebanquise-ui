import { describe, expect, it } from 'vitest';
import { NODE_TEMPERATURE } from '../../data/promql';
import { probe, probePass } from '../supervision';
import { advance, createWorld, host, pushEvent, stopPrometheus } from '../world';
import { packJobs } from './jobs';
import {
  supervisionConfig,
  supervisionEvents,
  supervisionGroups,
  supervisionHost,
  supervisionHosts,
  supervisionSummary,
} from './supervision';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const ON_FAIL =
  'sudo /usr/bin/scontrol update nodename=$SUPERVISION_HOST state=drain ' +
  'reason="supervision: $SUPERVISION_PROBES"';

describe('supervisionConfig', () => {
  it('gives the merged configuration of g042, each setting with its group', () => {
    const from = <T>(group: string, value: T) => ({ value, group, overrides: [] });
    expect(supervisionConfig(createWorld(NOW), 'g042')).toEqual({
      host: 'g042',
      groups: [
        { name: 'fn_gpu', hosts: 64 },
        { name: 'hw_dell_xe8640', hosts: 64 },
        { name: 'os_rocky9', hosts: 488 },
        { name: 'rack_g03', hosts: 16 },
      ],
      probes: {
        ssh_check_dmesg_errors: from('fn_gpu', 'crit'),
        ssh_check_fs_usage: {
          value: '/ 95',
          group: 'rack_g03',
          overrides: [{ group: 'fn_gpu', value: '/ 90' }],
        },
        ssh_check_services: from('fn_gpu', 'sshd,slurmd,nvidia-persistenced'),
        ssh_check_gpu_nvidia: from('fn_gpu', '85'),
        'check_prometheus@node_temperature': from('fn_gpu', `'${NODE_TEMPERATURE}' above 95`),
        ssh_check_ib_errors: from('fn_gpu', null),
        check_bmc: from('hw_dell_xe8640', null),
        ssh_check_pcie_aer_errors: from('hw_dell_xe8640', null),
        ssh_check_disk_smart: from('hw_dell_xe8640', null),
      },
      drift_check: from('fn_gpu', true),
      actions: { on_fail: from('fn_gpu', ON_FAIL) },
      ssh_username: from('os_rocky9', 'root'),
    });
  });

  it("does not list a host's rack group when the inventory sets no check on it", () => {
    const w = createWorld(NOW);
    expect(supervisionConfig(w, 'c017').groups.map((g) => g.name)).toEqual([
      'fn_compute',
      'hw_supermicro_as2125',
      'os_rocky9',
    ]);
    expect(supervisionGroups(w).groups).toHaveLength(12);
  });
});

describe('supervisionGroups', () => {
  it('gives the block of each group before any merge, in the order written', () => {
    const { groups } = supervisionGroups(createWorld(NOW));
    expect(groups.map((g) => g.name)).toEqual([
      'fn_compute',
      'fn_gpu',
      'fn_storage',
      'fn_login',
      'fn_service',
      'fn_management',
      'hw_supermicro_as2125',
      'hw_dell_xe8640',
      'hw_dell_r760xd2',
      'hw_dell_r660',
      'os_rocky9',
      'rack_g03',
    ]);
    expect(groups.at(-1)).toEqual({
      name: 'rack_g03',
      hosts: Array.from({ length: 16 }, (_, i) => `g0${33 + i}`),
      probes: { ssh_check_fs_usage: '/ 95' },
      drift_check: null,
      actions: {},
      ssh_username: null,
    });
    expect(groups[2]).toMatchObject({ drift_check: false, actions: {}, ssh_username: null });
  });
});

describe('the last pass', () => {
  it('gives the result of SSH as a boolean, and no probe of that name', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    const pass = () => {
      probePass(w, h, NOW);
      return supervisionHost(w, 'c001', true).probes!;
    };
    expect(pass().ssh).toBe(true);
    h.power = { state: 'off', detail: '' };
    expect(pass()).toMatchObject({
      ssh: false,
      failed: expect.arrayContaining(['ssh']) as string[],
    });
    expect(pass().probes).not.toHaveProperty('ssh');
  });
});

describe('the drift check of a pass', () => {
  const driftOf = (change: (h: ReturnType<typeof host>) => void) => {
    const w = createWorld(NOW);
    const h = host(w, 'c001');
    change(h);
    probePass(w, h, NOW);
    return supervisionHost(w, 'c001', true).probes!.drift;
  };

  it('gives why it was skipped in stderr, with no finding, as the pack does', () => {
    expect(driftOf((h) => (h.power = { state: 'off', detail: '' }))).toMatchObject({
      error: true,
      findings: [],
      stderr: 'Skipped: SSH connection to the host failed',
    });
  });

  it('gives what differs as findings', () => {
    expect(driftOf((h) => (h.faults.drift = 'kernel differs'))).toMatchObject({
      error: true,
      findings: ['kernel differs'],
      stderr: '',
    });
  });
});

describe('a probe that could not check', () => {
  const ID = 'check_prometheus@node_temperature';
  const silent = () => {
    const w = createWorld(NOW);
    const h = host(w, 'g001');
    stopPrometheus(w, true);
    return { w, h, pass: () => probePass(w, h, w.now) };
  };
  const listed = (w: ReturnType<typeof createWorld>) =>
    supervisionHosts(w, true).hosts.find(({ host }) => host === 'g001')!;
  const textOf = (w: ReturnType<typeof createWorld>) =>
    supervisionSummary(w, supervisionHosts(w, true), w.now).hosts.g001;

  it('ends with 3 and no error, and is in the lists of the host', () => {
    const { w, h, pass } = silent();
    const lastPass = new Date(h.sup.last).toISOString();
    pass();
    const { summary, probes } = supervisionHost(w, 'g001', true);
    expect(probes!.probes[ID]).toEqual({
      args: `'${NODE_TEMPERATURE}' above 95`,
      exit_code: 3,
      error: false,
      duration: 0,
      stdout: '',
      stderr: 'Prometheus did not answer (http://mg1:9090, timeout after 10 s)',
      last_checked: { time: lastPass, error: false },
    });
    expect(probes!.failed).toEqual([]);
    expect(summary).toMatchObject({ state: 'ok', failed: [], not_checked: [ID] });
    expect(listed(w)).toEqual(summary);
    expect(textOf(w)).toMatchObject({ state: 'ok', text: 'ok' });
  });

  it('says what it last found, and that nobody knows on a host never probed before', () => {
    const lastChecked = (w: ReturnType<typeof createWorld>) =>
      supervisionHost(w, 'g001', true).probes!.probes[ID].last_checked;
    const failed = silent();
    failed.h.sup.failed = { [ID]: 'Value too high (97.4, threshold 95)' };
    const time = new Date(failed.h.sup.last).toISOString();
    failed.pass();
    expect(lastChecked(failed.w)).toEqual({ time, error: true });

    const first = silent();
    first.h.sup.probed = false;
    first.pass();
    expect(lastChecked(first.w)).toBeNull();
  });

  it('is on the probes not checked alone', () => {
    const { w, pass } = silent();
    pass();
    const { probes } = supervisionHost(w, 'g001', true).probes!;
    const having = Object.keys(probes).filter((id) => 'last_checked' in probes[id]);
    expect(having).toEqual([ID]);
  });

  it('gives an empty list where every probe was checked', () => {
    const w = createWorld(NOW);
    expect(supervisionHosts(w, true).hosts.every((h) => h.not_checked?.length === 0)).toBe(true);
    expect(supervisionHost(w, 'c001', true).summary.not_checked).toEqual([]);
  });

  it('is what the summary says of a host with nothing else, and not "never probed"', () => {
    const { w, h, pass } = silent();
    h.checks = { ...h.checks, probes: h.checks.probes.filter(({ id }) => id === ID) };
    pass();
    expect(textOf(w)).toMatchObject({ state: 'unknown', text: '1 not checked' });
    h.sup.probed = false;
    expect(textOf(w)).toMatchObject({ state: 'unknown', text: 'never probed' });
  });
});

// What a site without proposals 9 and 10 answers: it never ran the probe on a query.
describe("today's pack, for a host with a probe on a query", () => {
  const ID = 'check_prometheus@node_temperature';
  const NAME = 'g001';
  const silent = () => {
    const w = createWorld(NOW);
    stopPrometheus(w, true);
    return { w, h: host(w, NAME) };
  };
  const everything = (w: ReturnType<typeof createWorld>) => {
    const list = supervisionHosts(w, false);
    return JSON.stringify([
      list,
      supervisionSummary(w, list, w.now),
      w.hosts.map((h) => supervisionHost(w, h.inv.name, false)),
      supervisionEvents(w, false),
      packJobs(w, false),
    ]);
  };

  it('has neither the probe nor a list of what was not checked, and is ok', () => {
    const { w, h } = silent();
    probePass(w, h, w.now);
    expect(everything(w)).not.toMatch(/check_prometheus|not.checked|last_checked/);
    const { summary, probes } = supervisionHost(w, NAME, false);
    expect(summary).toMatchObject({ state: 'ok', failed: [] });
    expect(Object.keys(probes!.probes)).toHaveLength(h.checks.probes.length - 3);
    // The world itself keeps the probe: the proposals may be on again at the next request.
    expect(supervisionHost(w, NAME, true).summary.not_checked).toEqual([ID]);
  });

  it('ends the job of a probe as today', () => {
    const { w } = silent();
    const job = probe(w, [NAME], 'jdoe');
    const both = probe(w, [NAME, 'g002'], 'jdoe');
    advance(w, w.now + 3000);
    const jobs = (proposed: boolean) => packJobs(w, proposed).supervision;
    const one = (proposed: boolean) => jobs(proposed).find((j) => j.job === job.id)!;
    expect(one(true).message).toBe('g001: 10 of 11 passed, 1 not checked');
    expect(one(false)).toEqual({ ...one(true), message: 'g001: every probe passed' });
    expect(jobs(false).find((j) => j.job === both.id)!.results).toEqual({
      g001: { ok: true, detail: 'every probe passed' },
      g002: { ok: true, detail: 'every probe passed' },
    });
  });

  it('fails for the other probes alone', () => {
    const { w, h } = silent();
    h.sup.failed = { [ID]: 'Value too high (97.4, threshold 95)', ssh_check_services: 'down' };
    h.sup.notChecked = {};
    h.sup.latched = true;
    const list = supervisionHosts(w, false);
    const failed = ['ssh_check_services'];
    expect(list.hosts.find((x) => x.host === NAME)).toMatchObject({ state: 'error', failed });
    expect(supervisionSummary(w, list, w.now).hosts[NAME].text).toBe('failed: ssh_check_services');
    expect(supervisionHost(w, NAME, false)).toMatchObject({
      summary: { failed },
      probes: { failed },
    });
  });

  it('is not in error, nor counted so, for that probe alone once it is acknowledged', () => {
    const { w, h } = silent();
    const { counts } = supervisionHosts(w, false);
    h.sup.failed = { [ID]: 'Value too high (97.4, threshold 95)' };
    expect(supervisionHosts(w, false).counts).toEqual(counts);
    expect(supervisionHosts(w, true).counts.error).toBe(counts.error + 1);
  });

  it('names the other probes in an error, and keeps whole one that names that probe alone', () => {
    const { w } = silent();
    for (const text of [`Failed: ${ID}, ssh_check_services`, `Failed: ${ID}`]) {
      const about = { ts: w.now, host: NAME, src: 'supervision', user: 'supervision' } as const;
      pushEvent(w, { ...about, kind: 'Error', text });
    }
    const texts = (proposed: boolean) =>
      supervisionEvents(w, proposed)[NAME].events.map((e) => e.message);
    expect(texts(true)).toEqual([`Failed: ${ID}, ssh_check_services`, `Failed: ${ID}`]);
    // The host is latched, and may be drained, for it: hiding why would tell nobody.
    expect(texts(false)).toEqual(['Failed: ssh_check_services', `Failed: ${ID}`]);
  });
});

describe('the configuration routes', () => {
  it('give no credential', () => {
    const w = createWorld(NOW);
    const answers = JSON.stringify([supervisionConfig(w, 'g042'), supervisionGroups(w)]);
    expect(answers).not.toMatch(/password|user"|protocol|bmcIp/);
  });

  it('configure what a pass runs, on each kind of host', () => {
    const w = createWorld(NOW);
    for (const name of ['c001', 'g042', 'io01', 'login1', 'mg1', 'svc1']) {
      probePass(w, host(w, name), NOW);
      const pass = supervisionHost(w, name, true).probes!;
      const config = supervisionConfig(w, name);
      expect(Object.keys(pass.probes), name).toEqual(Object.keys(config.probes).sort());
      expect(pass.drift !== undefined, name).toBe(config.drift_check.value);
    }
  });
});
