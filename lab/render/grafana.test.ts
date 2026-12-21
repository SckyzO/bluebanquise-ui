import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const LAB = join(__dirname, '..');
const read = (path: string): unknown => parse(readFileSync(join(LAB, path), 'utf8'));

interface Source {
  name: string;
  type: string;
  uid: string;
  access: string;
  url: string;
  isDefault?: boolean;
  jsonData?: Record<string, unknown>;
}
const provisioned = read('config/grafana/provisioning/datasources/lab.yml') as {
  apiVersion: number;
  datasources: Source[];
};
const compose = read('compose.yml') as {
  services: Record<string, { environment?: Record<string, string> }>;
};

describe("Grafana's provisioned data sources", () => {
  it('holds exactly the three sources, Prometheus the default', () => {
    expect(provisioned.apiVersion).toBe(1);
    expect(provisioned.datasources).toEqual([
      {
        name: 'Prometheus',
        type: 'prometheus',
        uid: 'lab-prometheus',
        access: 'proxy',
        url: 'http://prometheus:9090',
        isDefault: true,
      },
      {
        name: 'Loki',
        type: 'loki',
        uid: 'lab-loki',
        access: 'proxy',
        url: 'http://loki:3100',
      },
      {
        name: 'Alertmanager',
        type: 'alertmanager',
        uid: 'lab-alertmanager',
        access: 'proxy',
        url: 'http://alertmanager:9093',
        jsonData: { implementation: 'prometheus', handleGrafanaManagedAlerts: false },
      },
    ]);
    expect(provisioned.datasources.filter((s) => s.isDefault).map((s) => s.name)).toEqual([
      'Prometheus',
    ]);
  });

  it("names a service of compose.yml, on the port that service's URL gives the site", () => {
    const siteEnv = compose.services.site.environment ?? {};
    const siteUrl: Record<string, string> = {
      prometheus: siteEnv.LAB_PROMETHEUS_URL,
      loki: siteEnv.LAB_LOKI_URL,
      alertmanager: siteEnv.LAB_ALERTMANAGER_URL,
    };
    const ports: Record<string, string> = {
      prometheus: '9090',
      loki: '3100',
      alertmanager: '9093',
    };
    for (const source of provisioned.datasources) {
      const url = new URL(source.url);
      expect(Object.keys(compose.services), source.name).toContain(url.hostname);
      expect(url.port, source.name).toBe(ports[url.hostname]);
      expect(source.url, source.name).toBe(siteUrl[url.hostname]);
    }
  });
});
