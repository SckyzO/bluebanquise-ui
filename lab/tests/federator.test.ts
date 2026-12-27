import { afterEach, describe, expect, it } from 'vitest';
import type { FederatorHosts } from '../../src/data/wire';
import { call, control, HTTP, PASSWORDS } from './lab';

// The federator behind Apache, and the switch that makes the site answer as today's packs do,
// without what BBUI proposes upstream (proposals 6 and 7 of lab/reference/README.md).

const FEDERATOR = `${HTTP}/webui/cluster`;
const CONFIG = `${HTTP}/webui/supervision/api/hosts/g042/config`;
const akim = { user: 'akim', password: PASSWORDS.akim };
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

async function hosts(): Promise<FederatorHosts['hosts']> {
  const res = await call(`${FEDERATOR}/api/hosts`, akim);
  expect(res.status).toBe(200);
  return ((await res.json()) as FederatorHosts).hosts;
}

async function propose(on: boolean): Promise<void> {
  const res = await control('proposed', { on });
  if (res.status !== 200) throw new Error(`proposed: ${res.status} ${await res.text()}`);
}

describe('the federator behind Apache', () => {
  // config.test.ts reads a proposed route: a test that failed half way must not leave it off.
  afterEach(() => propose(true));

  it('gives a viewer the 488 hosts, each with its groups', async () => {
    const list = await hosts();
    expect(list).toHaveLength(488);
    expect(list.filter(({ groups }) => groups === undefined)).toEqual([]);
  });

  it('is where /webui and /webui/ lead, and BBUI keeps its own address', async () => {
    for (const path of ['/webui', '/webui/']) {
      const res = await fetch(`${HTTP}${path}`, { redirect: 'manual' });
      expect(res.status, path).toBe(302);
      const location = res.headers.get('location') ?? '';
      expect(new URL(location, HTTP).pathname, path).toBe('/webui/cluster/');
    }
    const bbui = await fetch(`${HTTP}/webui/bbui/`, { redirect: 'manual' });
    expect(bbui.status).toBe(200);
    expect(await bbui.text()).toContain('<title>BlueBanquise');
  });

  it('answers as today with the proposals off: no groups, no probe configuration', async () => {
    expect((await call(CONFIG, jdoe)).status).toBe(200);
    await propose(false);
    const list = await hosts();
    expect(list).toHaveLength(488);
    expect(list.filter((host) => 'groups' in host)).toEqual([]);
    expect((await call(CONFIG, jdoe)).status).toBe(404);
  });
});
