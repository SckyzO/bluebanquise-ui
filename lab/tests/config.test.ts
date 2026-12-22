import { describe, expect, it } from 'vitest';
import type { SupervisionGroups, SupervisionHostConfig } from '../../src/data/wire';
import { call, HTTP, PASSWORDS } from './lab';

// The probe configuration, two routes proposed to the Supervision pack (proposal 6 of
// lab/reference/README.md), through Apache.

const SUPERVISION = `${HTTP}/webui/supervision`;
const akim = { user: 'akim', password: PASSWORDS.akim };
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

describe('the probe configuration behind Apache', () => {
  it('gives an operator the configuration of a host, each setting with its group', async () => {
    const res = await call(`${SUPERVISION}/api/hosts/g042/config`, jdoe);
    expect(res.status).toBe(200);
    const config = (await res.json()) as SupervisionHostConfig;
    expect(config.host).toBe('g042');
    expect(config.probes.ssh_check_fs_usage).toEqual({
      value: '/ 95',
      group: 'rack_g03',
      overrides: [{ group: 'fn_gpu', value: '/ 90' }],
    });
  });

  it('gives an operator the block of each group', async () => {
    const res = await call(`${SUPERVISION}/api/groups`, jdoe);
    expect(res.status).toBe(200);
    const { groups } = (await res.json()) as SupervisionGroups;
    expect(groups).toHaveLength(12);
    expect(groups.find((g) => g.name === 'rack_g03')?.hosts).toHaveLength(16);
  });

  it.each(['api/hosts/g042/config', 'api/groups'])('refuses a viewer %s with 403', async (path) => {
    expect((await call(`${SUPERVISION}/${path}`, akim)).status).toBe(403);
  });

  it.each(['api/hosts/g042/config', 'api/groups'])(
    'answers %s with 401 without a login',
    async (path) => {
      expect((await call(`${SUPERVISION}/${path}`)).status).toBe(401);
    }
  );
});
