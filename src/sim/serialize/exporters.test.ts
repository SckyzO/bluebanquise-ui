import { describe, expect, it } from 'vitest';
import { HOUR } from '../../data/validate';
import { computeAlerts } from '../alerts';
import { gpuSample, hostSample, sampleMetrics } from '../metrics';
import { power } from '../operation';
import { mulberry32 } from '../rng';
import { STEPS } from '../steps';
import { probePass } from '../supervision';
import { advance, createWorld, host, stopPrometheus, tick, type World } from '../world';
import { slurmHosts } from './slurm';
import {
  bmcName,
  dcgmMetrics,
  hostAnswers,
  ipmiMetrics,
  nodeExporterMetrics,
  slurmExporterMetrics,
  supervisionExporterMetrics,
} from './exporters';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

// The sample lines of a text, by `name{labels}`.
function samples(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    const at = line.lastIndexOf(' ');
    out.set(line.slice(0, at), Number(line.slice(at + 1)));
  }
  return out;
}

const count = (text: string, name: string) =>
  [...samples(text).keys()].filter((k) => k.startsWith(`${name}{`)).length;

function reset(w: World, name: string): void {
  power(w, [name], 'reset', 'jdoe');
  advance(w, w.now + 1300);
}

describe('hostAnswers', () => {
  it('is false for a host that is off', () => {
    const w = createWorld(NOW);
    expect(nodeExporterMetrics(w, 'c212')).toBeNull();
  });

  it('is false while a reset host boots, and the browser raises no NodeDown for it', () => {
    const w = createWorld(NOW);
    reset(w, 'c001');
    const h = host(w, 'c001');
    advance(w, h.upAt - 1);
    expect(w.now).toBe(h.upAt - 1);
    expect(nodeExporterMetrics(w, 'c001')).toBeNull();
    computeAlerts(w, w.now);
    expect(w.alerts.some((a) => a.name === 'NodeDown' && a.host === 'c001')).toBe(false);
    advance(w, h.upAt);
    expect(nodeExporterMetrics(w, 'c001')).not.toBeNull();
  });

  it('is false for the dcgm view of a GPU host while it boots', () => {
    const w = createWorld(NOW);
    reset(w, 'g001');
    advance(w, host(w, 'g001').upAt - 1);
    expect(dcgmMetrics(w, 'g001')).toBeNull();
  });

  it('is false for a host that lost its power, even resumed in Slurm; true for a mute BMC, even down in Slurm', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c010');
    h.power = { state: 'bmc', detail: 'no answer' };
    expect(hostAnswers(w, h)).toBe(true);
    // Slurm's down state does not say the host is dark: it still runs.
    h.slurm!.down = true;
    expect(hostAnswers(w, h)).toBe(true);
    h.slurm!.down = false;
    // Resumed during the outage, the node is in production again: it still runs nothing.
    h.power = { state: 'bmc', detail: 'no route to host (rack power lost)', lost: true };
    expect(h.slurm).toMatchObject({ down: false, drain: false });
    expect(hostAnswers(w, h)).toBe(false);
    expect(nodeExporterMetrics(w, 'c010')).toBeNull();
    expect(host(w, 'c330').power.state).toBe('bmc');
    expect(nodeExporterMetrics(w, 'c330')).not.toBeNull();
  });
});

describe('node_exporter view', () => {
  const w = createWorld(NOW);

  it('has the shared file systems and its own disk on the login hosts only', () => {
    const login = samples(nodeExporterMetrics(w, 'login1')!);
    const of = (name: string) => [...login].filter(([key]) => key.startsWith(`${name}{`));
    const sizes = of('node_filesystem_size_bytes');
    const free = of('node_filesystem_avail_bytes');
    expect(sizes.map(([key]) => /mountpoint="(.*)"/.exec(key)![1])).toEqual([
      ...['/scratch', '/archive', '/home', '/software'],
      '/',
    ]);
    expect(sizes[0]![0]).toBe(
      'node_filesystem_size_bytes{device="storage:/scratch",fstype="lustre",mountpoint="/scratch"}'
    );
    expect(1 - free[0]![1] / sizes[0]![1]).toBeCloseTo(0.91);
    expect(nodeExporterMetrics(w, 'c001')).not.toContain('node_filesystem');
  });

  it('has a series per CPU and mode on the login and service hosts only', () => {
    for (const name of ['login1', 'svc1']) {
      expect(count(nodeExporterMetrics(w, name)!, 'node_cpu_seconds_total')).toBe(256);
    }
    for (const name of ['c001', 'g001', 'mg1', 'io01']) {
      expect(nodeExporterMetrics(w, name)).not.toContain('node_cpu_seconds_total');
    }
  });

  it('follows the world', () => {
    const h = host(w, 'c001');
    const i = w.metrics.index.get('c001')!;
    const [load, mem, temp] = hostSample(h, i, w.now, 0);
    const m = samples(nodeExporterMetrics(w, 'c001')!);
    expect(m.get('node_load1')).toBeCloseTo(load, 6);
    expect(m.get('node_hwmon_temp_celsius{chip="platform_coretemp_0",sensor="temp1"}')).toBeCloseTo(
      temp,
      6
    );
    expect(m.get('node_hwmon_temp_celsius{chip="platform_coretemp_0",sensor="temp2"}')).toBeCloseTo(
      temp - 2,
      6
    );
    expect(m.get('node_memory_MemAvailable_bytes')).toBeCloseTo(274877906944 * (1 - mem / 100), -1);
    expect(m.get('node_memory_MemTotal_bytes')).toBe(274877906944);
    expect(m.get('node_boot_time_seconds')).toBe(Math.floor(h.upAt / 1000));
  });

  it('averages the load over 5 and 15 minutes', () => {
    const h = host(w, 'c001');
    const i = w.metrics.index.get('c001')!;
    const mean = (n: number) =>
      Array.from({ length: n }, (_, k) => hostSample(h, i, w.now - k * 60_000, 0)[0]).reduce(
        (a, b) => a + b
      ) / n;
    const m = samples(nodeExporterMetrics(w, 'c001')!);
    expect(m.get('node_load5')).toBeCloseTo(mean(5), 6);
    expect(m.get('node_load15')).toBeCloseTo(mean(15), 6);
  });

  it('grows the idle CPU time of login1 by 0.65 per second', () => {
    const v = createWorld(NOW);
    const key = 'node_cpu_seconds_total{cpu="0",mode="idle"}';
    const before = samples(nodeExporterMetrics(v, 'login1')!).get(key)!;
    advance(v, v.now + 15_000);
    const after = samples(nodeExporterMetrics(v, 'login1')!).get(key)!;
    expect(after - before).toBeCloseTo(0.65 * 15, 6);
  });
});

// The production memory rules (lab/config/rules/prod/memory.yml) on what Prometheus scrapes of
// node_exporter, every 15 s as the lab's global scrape interval says.
describe('the production memory rules on a quiet cluster', () => {
  const SCRAPE_MS = 15_000;
  // Three hours at rest: predict_linear's hour filled three times over, and jobs ending and
  // starting on every busy node all along.
  const QUIET_MS = 3 * HOUR;
  const QUIET_RUN_TIMEOUT = 60_000;

  // predict_linear(v[1h], ahead) as Prometheus computes it: the least-squares line through the
  // samples, read `ahead` seconds after the evaluation time.
  function predictLinear(series: [number, number][], at: number, ahead: number): number {
    let sx = 0;
    let sy = 0;
    let sxy = 0;
    let sxx = 0;
    for (const [t, v] of series) {
      const x = (t - at) / 1000;
      sx += x;
      sy += v;
      sxy += x * v;
      sxx += x * x;
    }
    const n = series.length;
    const slope = (sxy - (sx * sy) / n) / (sxx - (sx * sx) / n);
    return sy / n - slope * (sx / n) + slope * ahead;
  }

  it(
    'meets the condition of HostOutOfMemory on mg1 alone, at every scrape, the warning only, and of HostMemoryWillExhaustIn4Hours nowhere',
    () => {
      const w = createWorld(NOW);
      // node_memory_MemAvailable_bytes over the last hour, by host.
      const scraped = new Map<string, [number, number][]>();
      const met = new Set<string>();
      // mg1 is out of memory from the baseline on: its scrapes, and those under each threshold.
      const mg1 = { scrapes: 0, warning: 0, critical: 0, available: new Set<number>() };
      let rounds = 0;
      let highestUsed = 0;
      for (let next = w.now; w.now < NOW + QUIET_MS;) {
        tick(w, w.now + 1000, STEPS);
        if (w.now < next) continue;
        next += SCRAPE_MS;
        rounds++;
        for (const h of w.hosts) {
          const text = nodeExporterMetrics(w, h.inv.name);
          if (text === null) continue;
          const m = samples(text);
          const available = m.get('node_memory_MemAvailable_bytes')!;
          // instance:node_memory_available:percent
          const percent = (available / m.get('node_memory_MemTotal_bytes')!) * 100;
          if (h.inv.name === 'mg1') {
            mg1.scrapes++;
            if (percent < 10) mg1.warning++;
            if (percent < 5) mg1.critical++;
            mg1.available.add(available);
          } else {
            highestUsed = Math.max(highestUsed, 100 - percent);
          }
          const series = scraped.get(h.inv.name) ?? [];
          scraped.set(h.inv.name, series);
          series.push([w.now, available]);
          while (series[0][0] <= w.now - HOUR) series.shift();
          // The warning, under 10 %, holds wherever the critical, under 5 %, does.
          if (percent < 10) met.add(`HostOutOfMemory ${h.inv.name}`);
          if (series.length > 1 && predictLinear(series, w.now, 4 * 3600) < 0 && percent < 20) {
            met.add(`HostMemoryWillExhaustIn4Hours ${h.inv.name}`);
          }
        }
      }
      expect([...met].sort()).toEqual(['HostOutOfMemory mg1']);
      // mg1 stays under 10 % available all along, and never under 5 %: the warning alone fires, after
      // its 5 min.
      expect(mg1).toMatchObject({ scrapes: rounds, warning: rounds, critical: 0 });
      // And it stays at one value, as it is under the 20 % of HostMemoryWillExhaustIn4Hours:
      // predict_linear on it never falls, from a Prometheus that has only two samples of it to one
      // that has hours, whenever that Prometheus starts. Noise would tilt the first minutes' line
      // down at random, and that rule could then fire.
      expect(mg1.available.size).toBe(1);
      // The run read every host but c212, which is off, and the busy nodes still use most of their
      // memory: it read a loaded cluster.
      expect(scraped.size).toBe(w.hosts.length - 1);
      expect(scraped.has('c212')).toBe(false);
      expect(highestUsed).toBeGreaterThan(65);
    },
    QUIET_RUN_TIMEOUT
  );
});

describe('dcgm-exporter view', () => {
  it('heats GPU 2 only', () => {
    const w = createWorld(NOW);
    host(w, 'g042').heat = 24;
    const m = samples(dcgmMetrics(w, 'g042')!);
    const temp = (g: number) =>
      [...m].find(([k]) => k.startsWith(`DCGM_FI_DEV_GPU_TEMP_CELSIUS{gpu="${g}"`))![1];
    expect(temp(2)).toBeGreaterThan(91);
    expect(temp(2)).toBeLessThan(93);
    for (const g of [0, 1, 3]) expect(temp(g)).toBeLessThan(80);
  });

  it('keeps a heated GPU 2 as hot on a host whose jobs have left', () => {
    const w = createWorld(NOW);
    const g042 = host(w, 'g042');
    g042.heat = 24;
    g042.slurm!.alloc = 0;
    g042.slurm!.gpuAlloc = 0;
    const m = samples(dcgmMetrics(w, 'g042')!);
    const temp = (g: number) =>
      [...m].find(([k]) => k.startsWith(`DCGM_FI_DEV_GPU_TEMP_CELSIUS{gpu="${g}"`))![1];
    expect(temp(2)).toBeGreaterThan(91);
    expect(temp(2)).toBeLessThan(93);
    // The other GPUs follow the load: they cool.
    for (const g of [0, 1, 3]) expect(temp(g)).toBeLessThan(45);
  });

  it('reports the Xid of a GPU', () => {
    const w = createWorld(NOW);
    host(w, 'g042').xid[2] = 79;
    const text = dcgmMetrics(w, 'g042')!;
    expect(text).toContain(
      'DCGM_FI_DEV_XID_ERROR{gpu="2",device="nvidia2",modelName="NVIDIA H100 80GB HBM3",pci_bus_id="00000000:C1:00.0",hostname="g042"} 79'
    );
  });

  const FAMILIES = [
    'DCGM_FI_DEV_SM_CLOCK_HERTZ',
    'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS',
    'DCGM_FI_DEV_GPU_TEMP_CELSIUS',
    'DCGM_FI_DEV_BOARD_POWER_WATTS',
    'DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL',
    'DCGM_FI_DEV_PCIE_REPLAY_TOTAL',
    'DCGM_FI_DEV_GPU_UTIL_RATIO',
    'DCGM_FI_DEV_XID_ERROR',
    'DCGM_FI_DEV_FB_CAPACITY_BYTES',
    'DCGM_FI_DEV_FB_USED_BYTES',
  ];

  it('serves the ten families of each GPU, with its labels', () => {
    const w = createWorld(NOW);
    const text = dcgmMetrics(w, 'g042')!;
    const names = text
      .split('\n')
      .filter((l) => l.startsWith('# TYPE '))
      .map((l) => l.split(' ')[2]);
    expect(names).toEqual(FAMILIES);
    for (const f of FAMILIES) {
      expect(count(text, f)).toBe(4);
    }
    expect(text).toContain(
      'DCGM_FI_DEV_GPU_UTIL_RATIO{gpu="1",device="nvidia1",modelName="NVIDIA H100 80GB HBM3",pci_bus_id="00000000:'
    );
    expect(text).toContain('hostname="g042"}');
    expect(text).toContain('# TYPE DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL counter');
    expect(text).toContain('# TYPE DCGM_FI_DEV_PCIE_REPLAY_TOTAL counter');
  });

  it('serves the values of gpuSample at the world time', () => {
    const w = createWorld(NOW);
    const m = samples(dcgmMetrics(w, 'g042')!);
    const util = [...m].find(([k]) => k.startsWith('DCGM_FI_DEV_GPU_UTIL_RATIO{gpu="0"'))![1];
    const i = w.metrics.index.get('g042')!;
    expect(util).toBe(Number(String(gpuSample(host(w, 'g042'), i, 0, w.now).utilization)));
  });

  it('serves counters that only grow', () => {
    const w = createWorld(NOW);
    host(w, 'g042').heat = 24;
    const read = () => {
      const m = samples(dcgmMetrics(w, 'g042')!);
      const at = (f: string) => [...m].find(([k]) => k.startsWith(`${f}{gpu="2"`))![1];
      return [at('DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL'), at('DCGM_FI_DEV_PCIE_REPLAY_TOTAL')];
    };
    const [energy, replays] = read();
    sampleMetrics(w, w.now + 5000);
    const [energy2, replays2] = read();
    expect(energy2).toBeGreaterThan(energy);
    expect(replays2).toBeGreaterThan(replays);
  });

  it('serves each gauge family from its gpuSample field', () => {
    const w = createWorld(NOW);
    const h = host(w, 'g042');
    const m = samples(dcgmMetrics(w, 'g042')!);
    const v = gpuSample(h, w.metrics.index.get('g042')!, 0, w.now);
    const table: [string, number][] = [
      ['DCGM_FI_DEV_SM_CLOCK_HERTZ', v.smClockHz],
      ['DCGM_FI_DEV_MEMORY_TEMP_CELSIUS', v.memoryTemperature],
      ['DCGM_FI_DEV_GPU_TEMP_CELSIUS', v.temperature],
      ['DCGM_FI_DEV_BOARD_POWER_WATTS', v.powerW],
      ['DCGM_FI_DEV_GPU_UTIL_RATIO', v.utilization],
      ['DCGM_FI_DEV_FB_USED_BYTES', v.memoryUsedBytes],
    ];
    for (const [family, field] of table) {
      const got = [...m].find(([k]) => k.startsWith(`${family}{gpu="0"`))![1];
      expect(got, family).toBe(Number(String(field)));
    }
  });

  it('has no view for a host with no GPU', () => {
    expect(dcgmMetrics(createWorld(NOW), 'c001')).toBeNull();
  });
});

describe('ipmi_exporter view', () => {
  const w = createWorld(NOW);
  const down = ['bmc', 'chassis', 'dcmi', 'ipmi'].map((c) => `ipmi_up{collector="${c}"}`);

  it('names the BMC of a host', () => {
    expect(bmcName('c001')).toBe('c001-bmc');
  });

  it.each(['c330-bmc', 'nope-bmc'])('gives four ipmi_up at 0 for %s, and nothing else', (t) => {
    const m = samples(ipmiMetrics(w, t));
    expect([...m.keys()]).toEqual(down);
    expect([...m.values()]).toEqual([0, 0, 0, 0]);
  });

  it('reads an off host as up with no power', () => {
    const m = samples(ipmiMetrics(w, 'c212-bmc'));
    expect([...m]).toEqual([
      ...down.map((k) => [k, 1]),
      ['ipmi_chassis_power_state', 0],
      ['ipmi_dcmi_power_consumption_watts', 0],
    ]);
  });

  it('reads the watts of a host that is on', () => {
    const i = w.metrics.index.get('c001')!;
    const m = samples(ipmiMetrics(w, 'c001-bmc'));
    expect(m.get('ipmi_chassis_power_state')).toBe(1);
    expect(m.get('ipmi_dcmi_power_consumption_watts')).toBeCloseTo(
      hostSample(host(w, 'c001'), i, w.now, 0)[3],
      6
    );
  });
});

// A sample line of the text format.
const SAMPLE =
  /^[a-zA-Z_:][a-zA-Z0-9_:]*(\{[a-zA-Z_][a-zA-Z0-9_]*="(\\.|[^"\\\n])*"(,[a-zA-Z_][a-zA-Z0-9_]*="(\\.|[^"\\\n])*")*\})? (NaN|[-+]?[0-9.e+-]+)$/;

describe('the text format', () => {
  const w = createWorld(NOW);
  const views = {
    node: nodeExporterMetrics(w, 'login1')!,
    dcgm: dcgmMetrics(w, 'g042')!,
    ipmi: ipmiMetrics(w, 'c001-bmc'),
    mute: ipmiMetrics(w, 'c330-bmc'),
  };

  it.each(Object.entries(views))('%s: HELP and TYPE before each family, valid samples', (_, t) => {
    const seen = new Set<string>();
    const helped = new Set<string>();
    const typed = new Set<string>();
    for (const line of t.split('\n')) {
      if (line === '') continue;
      if (line.startsWith('# HELP ')) helped.add(line.split(' ')[2]);
      else if (line.startsWith('# TYPE ')) {
        expect(helped.has(line.split(' ')[2])).toBe(true);
        typed.add(line.split(' ')[2]);
      } else {
        expect(line).toMatch(SAMPLE);
        const name = line.split(/[{ ]/)[0];
        expect(typed.has(name)).toBe(true);
        seen.add(name);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });
});

describe('slurm_exporter view', () => {
  const w = createWorld(NOW);
  const m = samples(slurmExporterMetrics(w));

  it('totals the CPUs and GPUs of the cluster', () => {
    expect(m.get('slurm_cpus_total')).toBe(55296);
    expect(m.get('slurm_gpus_total')).toBe(256);
    expect(m.get('slurm_cpus_alloc')! + m.get('slurm_cpus_idle')!).toBeLessThanOrEqual(55296);
    expect(m.get('slurm_gpus_idle')!).toBeLessThanOrEqual(256 - m.get('slurm_gpus_alloc')!);
  });

  it('gives a down node in every partition it belongs to', () => {
    for (const partition of ['cpu', 'preempt']) {
      expect(
        m.get(`slurm_node_cpu_total{node="c145",status="down*",partition="${partition}"}`)
      ).toBe(128);
    }
    expect(m.get('slurm_nodes_down{partition="cpu"}')).toBe(1);
    expect(m.get('slurm_nodes_down{partition="bigmem"}')).toBe(0);
  });

  it('gives the reason and the time of a drain', () => {
    expect(
      m.get(
        'slurm_node_drain_reason_info{node="c098",reason="[mlefevre] IB link flapping, investigating"}'
      )
    ).toBe(1);
    expect(m.get('slurm_node_drain_since_timestamp_seconds{node="c098"}')).toBe(
      Math.floor((NOW - 26 * 3_600_000) / 1000)
    );
  });

  it('gives each node the status of its slurm_state', () => {
    const status = new Map<string, string>();
    for (const k of m.keys()) {
      const r = /^slurm_node_cpu_total\{node="([^"]+)",status="([^"]+)"/.exec(k);
      if (r) status.set(r[1], r[2]);
    }
    const nodes = slurmHosts(w).hosts;
    expect(status.size).toBe(nodes.length);
    for (const n of nodes) expect(status.get(n.host)).toBe(n.slurm_state);
  });

  it('counts the jobs', () => {
    expect(m.get('slurm_jobs_pending')).toBe(w.pending.length);
    expect(m.get('slurm_jobs_running')).toBe(w.running.size);
  });

  it('serves no scheduler job statistics', () => {
    expect(slurmExporterMetrics(w)).not.toContain('slurm_scheduler_jobs');
  });

  it('escapes the label values (Review Focus 1)', () => {
    const x = createWorld(NOW);
    const node = host(x, 'c001').slurm!;
    node.drain = true;
    node.reason = '[jdoe] say "hi" \\ back';
    node.reasonAt = x.now;
    const t = slurmExporterMetrics(x);
    expect(t).toContain(
      'slurm_node_drain_reason_info{node="c001",reason="[jdoe] say \\"hi\\" \\\\ back"} 1'
    );
    node.reason = 'a\nb';
    expect(slurmExporterMetrics(x)).toContain('reason="a\\nb"');
    for (const line of t.split('\n')) {
      if (line !== '' && !line.startsWith('#')) expect(line).toMatch(SAMPLE);
    }
  });
});

describe('Supervision exporter view', () => {
  const NOT_CHECKED = 'bluebanquise_supervision_probe_not_checked';
  const w = createWorld(NOW);
  const m = samples(supervisionExporterMetrics(w, true));
  const state = (h: string, g: string, s: string) =>
    m.get(`bluebanquise_supervision_host_state{host="${h}",group="${g}",state="${s}"}`);

  it('has one state set per host', () => {
    expect(state('c017', 'fn_compute', 'error')).toBe(1);
    expect(state('c017', 'fn_compute', 'ok')).toBe(0);
    expect(state('c211', 'fn_compute', 'maintenance')).toBe(1);
    expect(m.get('bluebanquise_supervision_host_maintenance{host="c211",group="fn_compute"}')).toBe(
      1
    );
    expect(m.get('bluebanquise_supervision_host_latched{host="c145",group="fn_compute"}')).toBe(1);
  });

  it('gives the probes of a host', () => {
    const p = (probe: string) =>
      m.get(`bluebanquise_supervision_probe_ok{host="c017",group="fn_compute",probe="${probe}"}`);
    expect(p('ssh_check_dmesg_errors')).toBe(0);
    expect(p('ssh')).toBe(1);
  });

  it('labels a probe with the name the pack gives it', () => {
    const gpuProbe =
      'bluebanquise_supervision_probe_ok{host="g042",group="fn_gpu",probe="ssh_check_gpu_nvidia"}';
    expect(m.get(gpuProbe)).toBe(1);
  });

  it('gives no result for a probe that was not checked, and says so of that probe alone', () => {
    const silent = createWorld(NOW);
    stopPrometheus(silent, true);
    probePass(silent, host(silent, 'g042'), NOW);
    const text = supervisionExporterMetrics(silent, true);
    const labels = 'host="g042",group="fn_gpu",probe="check_prometheus@node_temperature"';
    expect(samples(text).has(`bluebanquise_supervision_probe_ok{${labels}}`)).toBe(false);
    expect(text.split('\n').filter((l) => l.startsWith(`${NOT_CHECKED}{`))).toEqual([
      `${NOT_CHECKED}{${labels}} 1`,
    ]);
    expect(supervisionExporterMetrics(w, true)).not.toContain(NOT_CHECKED);
  });

  it('has neither the probe on a query nor the metric with the proposals off', () => {
    const silent = createWorld(NOW);
    stopPrometheus(silent, true);
    probePass(silent, host(silent, 'g042'), NOW);
    const today = supervisionExporterMetrics(silent, false);
    expect(today).not.toMatch(/check_prometheus|not_checked/);
    // Nothing else moves.
    const other = (l: string) => !/check_prometheus|not_checked/.test(l);
    const proposed = supervisionExporterMetrics(silent, true).split('\n').filter(other);
    expect(today.split('\n')).toEqual(proposed);
  });

  it('gives the time of the last probe', () => {
    const c001 = host(w, 'c001');
    expect(
      m.get(
        'bluebanquise_supervision_host_last_probe_timestamp_seconds{host="c001",group="fn_compute"}'
      )
    ).toBe(Math.floor(c001.sup.last / 1000));
  });
});

describe('a scrape', () => {
  it('never moves the world', () => {
    const a = createWorld(NOW);
    const b = createWorld(NOW);
    const pick = mulberry32(7);
    const names = a.hosts.map((h) => h.inv.name);
    for (let i = 0; i < 1000; i++) {
      if (pick() < 0.3) {
        tick(a, a.now + 1000, STEPS);
        tick(b, b.now + 1000, STEPS);
      }
      const name = names[Math.floor(pick() * names.length)];
      const view = Math.floor(pick() * 5);
      if (view === 0) nodeExporterMetrics(a, name);
      else if (view === 1) dcgmMetrics(a, name);
      else if (view === 2) ipmiMetrics(a, bmcName(name));
      else if (view === 3) slurmExporterMetrics(a);
      else supervisionExporterMetrics(a, true);
    }
    for (let k = 0; k < 5; k++) expect(a.rand()).toBe(b.rand());
    expect(slurmHosts(a)).toEqual(slurmHosts(b));
  }, 30_000);
});
