import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, loadConfig } from './config';

const respond = (body: string, init: { status?: number; type?: string } = {}) =>
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(body, {
        status: init.status ?? 200,
        headers: { 'Content-Type': init.type ?? 'application/json' },
      })
    )
  );

describe('loadConfig', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('invalid JSON gives defaults and a warning', async () => {
    respond('{');
    const { config, warning } = await loadConfig();
    expect(config).toEqual(DEFAULT_CONFIG);
    expect(warning).toMatch(/config\.json/);
  });

  it('a non-http link is rejected with a warning', async () => {
    respond(JSON.stringify({ clusterName: 'hpc', links: { grafana: 'javascript:alert(1)' } }));
    const { config, warning } = await loadConfig();
    expect(config.links.grafana).toBe(DEFAULT_CONFIG.links.grafana);
    expect(config.clusterName).toBe('hpc');
    expect(warning).toMatch(/grafana/);
  });

  it('a missing file gives defaults and no warning', async () => {
    respond('Not found', { status: 404, type: 'text/plain' });
    expect(await loadConfig()).toEqual({ config: DEFAULT_CONFIG, warning: null });
  });

  it('an HTML fallback gives defaults and no warning', async () => {
    respond('<!doctype html><html></html>', { type: 'text/html' });
    expect(await loadConfig()).toEqual({ config: DEFAULT_CONFIG, warning: null });
  });

  it('a valid file overrides the defaults', async () => {
    respond(
      JSON.stringify({ clusterName: 'hpc', links: { explore: 'https://logs.example/explore' } })
    );
    const { config, warning } = await loadConfig();
    expect(config.clusterName).toBe('hpc');
    expect(config.links.explore).toBe('https://logs.example/explore');
    expect(config.links.prometheus).toBe(DEFAULT_CONFIG.links.prometheus);
    expect(warning).toBeNull();
  });

  it('reads the Thanos link, http://mg1:10902 (Thanos Query) by default', async () => {
    expect(DEFAULT_CONFIG.links.thanos).toBe('http://mg1:10902');
    respond(JSON.stringify({ links: { thanos: 'https://thanos.example' } }));
    expect((await loadConfig()).config.links.thanos).toBe('https://thanos.example');
  });
});
