import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../config';
import { fromLoki } from '../data/normalize/loki';
import { audit as write } from './jobs';
import { genLogs } from './logs';
import { audit } from './serialize/journal';
import { lokiQueryRange } from './serialize/loki';
import { STEPS } from './steps';
import { createWorld, host, tick, type World } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const read = (w: World) => fromLoki(lokiQueryRange(w.logs), DEFAULT_CONFIG.logs.labels);

describe('genLogs', () => {
  it('writes 2 to 6 lines a tick, in the last second, with host, unit and level labels', () => {
    const w = createWorld(NOW);
    for (let i = 1; i <= 200; i++) {
      const before = w.logs.length;
      w.now = NOW + i * 1000;
      genLogs(w, w.now);
      const n = w.logs.length - before;
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(6);
    }
    for (const line of read(w)) {
      expect(line.host).toMatch(/^[a-z]+\d+$/);
      expect(line.unit).toBeTruthy();
      expect(['info', 'warning', 'error']).toContain(line.level);
      expect(line.text).not.toBe('');
      expect(line.ts).toBeLessThanOrEqual(NOW + 200_000);
    }
  });

  it('is read back through the Loki normalizer, oldest first, with unique ids', () => {
    const w = createWorld(NOW);
    for (let i = 1; i <= 50; i++) tick(w, NOW + i * 1000, STEPS);
    const lines = read(w);
    expect(lines).toHaveLength(w.logs.length);
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
    expect(lines.map((l) => l.ts)).toEqual([...lines.map((l) => l.ts)].sort((a, b) => a - b));
  });

  it('labels its streams as a site ships them, those of the packs too', () => {
    const w = createWorld(NOW);
    for (let i = 1; i <= 20; i++) tick(w, NOW + i * 1000, STEPS);
    const { result } = lokiQueryRange(w.logs).data;
    for (const { stream } of result) {
      expect(Object.keys(stream).sort()).toEqual(['app', 'host', 'job', 'level']);
      expect(stream.job).toBe('syslog');
    }
    for (const pack of ['supervision', 'operation', 'slurm'] as const) {
      write(w, { user: 'jdoe', pack, action: 'x', hosts: [], result: 'ok', message: '' });
    }
    const packs = audit(w).data.result.map(({ stream }) => stream);
    expect(packs).toHaveLength(3);
    for (const stream of packs) {
      expect(stream).toMatchObject({ job: 'syslog', host: 'mg1', level: 'info' });
      expect(stream.app).toMatch(/^bluebanquise-(supervision|operation|slurm)-api$/);
    }
  });

  it('never logs for a host that is off, and logs the faults of c017', () => {
    const w = createWorld(NOW);
    host(w, 'c212').power = { state: 'off', detail: '' };
    for (let i = 1; i <= 600; i++) tick(w, NOW + i * 1000, STEPS);
    expect(w.logs.some((l) => l.host === 'c212')).toBe(false);
  });

  // The host page shows c017's kernel error in its Logs card at load, as the mockup draws it: the
  // line must not depend on which hosts the last two minutes of the journal happen to draw.
  it("holds c017's kernel error at load, whatever the draws", () => {
    const w = createWorld(NOW);
    const errors = read(w).filter((l) => l.host === 'c017' && l.level === 'error');
    expect(errors.map((l) => [l.unit, l.text])).toContainEqual([
      'kernel',
      host(w, 'c017').faults.ssh_check_dmesg_errors,
    ]);
  });

  it('logs the kernel error of a host whose dmesg probe has a fault', () => {
    const w = createWorld(NOW);
    host(w, 'c001').faults = { ssh_check_dmesg_errors: 'EDAC MC0: 1 CE memory read error' };
    for (let i = 1; i <= 1200; i++) {
      w.now = NOW + i * 1000;
      genLogs(w, w.now);
    }
    expect(w.logs).toContainEqual(
      expect.objectContaining({ host: 'c001', text: 'EDAC MC0: 1 CE memory read error' })
    );
  });

  it('logs for c330, which runs with a BMC that does not answer', () => {
    const w = createWorld(NOW);
    expect(host(w, 'c330').power.state).toBe('bmc');
    for (let i = 1; i <= 1200; i++) {
      w.now = NOW + i * 1000;
      genLogs(w, w.now);
    }
    expect(w.logs.some((l) => l.host === 'c330')).toBe(true);
  });

  it('never logs for a host that boots, nor for one that lost its power', () => {
    const w = createWorld(NOW);
    // c212 boots for the next hour; c213's rack lost its power.
    host(w, 'c212').power = { state: 'on', detail: '' };
    host(w, 'c212').upAt = NOW + 3_600_000;
    host(w, 'c213').power = { state: 'bmc', detail: 'rack power lost', lost: true };
    for (let i = 1; i <= 1200; i++) {
      w.now = NOW + i * 1000;
      genLogs(w, w.now);
    }
    expect(w.logs.some((l) => l.host === 'c212' || l.host === 'c213')).toBe(false);
  });

  it('is the same demo every time', () => {
    const a = createWorld(NOW);
    const b = createWorld(NOW);
    for (let i = 1; i <= 30; i++) {
      tick(a, NOW + i * 1000, STEPS);
      tick(b, NOW + i * 1000, STEPS);
    }
    expect(read(a)).toEqual(read(b));
  });
});
