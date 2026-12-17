import { Agent, request } from 'node:http';
import { describe, expect, it } from 'vitest';
import { startServer } from './serve';
import { freePort } from './testing/port';

describe('startServer', () => {
  it('stops in under a second while a client holds a keep-alive connection', async () => {
    const port = await freePort();
    const server = await startServer({ host: '127.0.0.1', port, basePath: '/' }, (_req, res) =>
      res.end('ok'),
    );
    const agent = new Agent({ keepAlive: true });
    await new Promise<void>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, agent }, (res) => {
        res.resume();
        res.on('end', resolve);
      });
      req.on('error', reject);
      req.end();
    });
    const started = Date.now();
    await server.stop();
    agent.destroy();
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
