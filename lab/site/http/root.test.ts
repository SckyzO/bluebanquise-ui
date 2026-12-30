import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { send } from '../../../server/testing/http';
import { createWorld } from '../../../src/sim/world';
import { createProposed } from '../proposed';
import { FEDERATOR_ROUTES } from './federator';
import { OPERATION_ROUTES } from './operation';
import { createPackHandler } from './pack';
import { PAGE_CSP } from './page-headers';
import { SLURM_ROUTES } from './slurm';
import { supervisionRoutes } from './supervision';
import { NOW, PASSWORDS, users, type Login } from './testing';

// The page at each pack's root, through the pack's handler.

const proposed = createProposed(true);
const PACKS = [
  { pack: 'cluster', name: 'Cluster', routes: FEDERATOR_ROUTES(proposed), reads: ['api/hosts'] },
  {
    pack: 'supervision',
    name: 'Supervision',
    routes: supervisionRoutes(proposed),
    reads: ['api/summary', 'api/hosts', 'api/groups', 'api/probes'],
  },
  { pack: 'operation', name: 'Operation', routes: OPERATION_ROUTES, reads: ['api/summary'] },
  { pack: 'slurm', name: 'Slurm', routes: SLURM_ROUTES, reads: ['api/summary'] },
] as const;

describe.each(PACKS)('the root of $pack', ({ pack, name, routes, reads }) => {
  let server: Server;

  beforeEach(async () => {
    const world = createWorld(NOW);
    server = createServer(
      createPackHandler({
        pack,
        routes: () => routes,
        world: () => world,
        users,
        log: () => {},
        print: () => {},
        afterWrite: () => {},
      })
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  afterEach(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function get(path: string, as?: Login, method = 'GET') {
    const headers: Record<string, string> = {};
    if (as !== undefined) {
      const pair = `${as}:${PASSWORDS[as]}`;
      headers.Authorization = `Basic ${Buffer.from(pair).toString('base64')}`;
    }
    if (method !== 'GET') headers['Content-Type'] = 'application/json';
    const res = await send(server, `/webui/${pack}/${path}`, { method, headers });
    return { status: res.status, headers: res.headers, text: res.body.toString('utf8') };
  }

  it('asks for a login first, as every path of the pack does', async () => {
    const res = await get('');
    expect(res.status).toBe(401);
    expect(res.text).toBe('Authentication required\n');
  });

  it('gives a viewer a page that says it is an API, with a link to the control page', async () => {
    const res = await get('', 'akim');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['content-security-policy']).toBe(PAGE_CSP);
    expect(res.text).toContain(`<h1>${name} API</h1>`);
    expect(res.text).toContain("does not have the pack's web pages");
    expect(res.text).toContain('href="/lab/"');
    expect(res.text).not.toMatch(/<style\b|<script\b|\sstyle\s*=/i);
  });

  it('lists addresses that answer an operator, and marks the ones a viewer may not read', async () => {
    const { text } = await get('', 'akim');
    const items = [...text.matchAll(/<li><a href="(api\/[^"]+)">[^<]*<\/a>(.*)<\/li>/g)];
    expect(items.map((m) => m[1])).toEqual(expect.arrayContaining([...reads]));
    for (const [, path, note] of items) {
      expect((await get(path, 'jdoe')).status, path).toBe(200);
      const viewer = (await get(path, 'akim')).status;
      expect(viewer, path).toBe(note.includes('operator') ? 403 : 200);
    }
  });

  it('keeps the JSON 404 for an unknown path, and for a write to the root', async () => {
    for (const [path, method] of [
      ['nope', 'GET'],
      ['api/', 'GET'],
      ['', 'POST'],
    ]) {
      const res = await get(path, 'jdoe', method);
      expect(res.status, `${method} ${path}`).toBe(404);
      expect(res.headers['content-type']).toBe('application/json');
      expect(JSON.parse(res.text)).toEqual({ error: 'Not found' });
    }
  });
});
