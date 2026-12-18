import { describe, expect, it } from 'vitest';
import { computeAlerts } from '../alerts';
import { hostSample } from '../metrics';
import { power } from '../operation';
import { advance, createWorld, host, type World } from '../world';
import {
  bmcName,
  dcgmMetrics,
  hostAnswers,
  ipmiMetrics,
  nodeExporterMetrics,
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

  it('is false for a mute BMC when Slurm lost the node, true when Slurm has it', () => {
    const w = createWorld(NOW);
    const h = host(w, 'c010');
    h.power = { state: 'bmc', detail: 'no answer' };
    expect(hostAnswers(w, h)).toBe(true);
    h.slurm!.down = true;
    expect(hostAnswers(w, h)).toBe(false);
    expect(nodeExporterMetrics(w, 'c010')).toBeNull();
    expect(host(w, 'c330').power.state).toBe('bmc');
    expect(nodeExporterMetrics(w, 'c330')).not.toBeNull();
  });
});

describe('node_exporter view', () => {
  const w = createWorld(NOW);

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

  it('reports the Xid of a GPU', () => {
    const w = createWorld(NOW);
    host(w, 'g042').xid[2] = 79;
    const text = dcgmMetrics(w, 'g042')!;
    expect(text).toContain(
      'DCGM_FI_DEV_XID_ERROR{gpu="2",device="nvidia2",modelName="NVIDIA H100 80GB HBM3",pci_bus_id="00000000:C1:00.0",hostname="g042"} 79'
    );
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

describe('the text format', () => {
  const w = createWorld(NOW);
  const SAMPLE =
    /^[a-zA-Z_:][a-zA-Z0-9_:]*(\{[a-zA-Z_][a-zA-Z0-9_]*="(\\.|[^"\\\n])*"(,[a-zA-Z_][a-zA-Z0-9_]*="(\\.|[^"\\\n])*")*\})? (NaN|[-+]?[0-9.e+-]+)$/;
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
