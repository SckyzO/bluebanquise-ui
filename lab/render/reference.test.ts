import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readReference, RenderError } from './reference';

const REAL = join(__dirname, '..', 'reference', 'inventory', 'group_vars', 'all');

describe('readReference', () => {
  it('reads the real reference, and keeps the custom alerts as the text of !unsafe', () => {
    const ref = readReference(REAL);
    expect(ref.prometheus.prometheus_additional_labels).toEqual({ cluster: 'atlas' });
    expect(ref.alerts.additional).toContain('slurm');
    expect(ref.alerts.custom.startsWith('groups:')).toBe(true);
    expect(ref.alerts.custom).toContain('{{ $labels.host }}');
    expect(ref.alertmanager.route).toMatchObject({ receiver: 'sys-admin-team' });
  });

  it("keeps the role's default Alertmanager global settings and receiver", () => {
    const { alertmanager } = readReference(REAL);
    expect(alertmanager.global).toEqual({
      smtp_smarthost: 'localhost:25',
      smtp_from: 'alertmanager@your_domain',
      smtp_require_tls: false,
    });
    expect(alertmanager.receivers).toEqual([
      { name: 'sys-admin-team', email_configs: [{ to: 'sys-admin-team@bluebanquise.com' }] },
    ]);
  });

  it('names the variable of a wrong type', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ref-'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'prometheus.yml'), 'prometheus_server_configuration_global: 3\n');
    writeFileSync(join(dir, 'prometheus_alerts.yml'), 'prometheus_server_additional_alerts: []\n');
    writeFileSync(
      join(dir, 'alertmanager.yml'),
      'prometheus_server_alertmanager_raw_configuration: {}\n'
    );
    expect(() => readReference(dir)).toThrow(RenderError);
    expect(() => readReference(dir)).toThrow(/prometheus_server_configuration_global/);
  });
});
