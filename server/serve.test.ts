import { once } from 'node:events';
import { Agent, request, type RequestListener } from 'node:http';
import { connect } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { RELAY_TIMEOUT_MS } from './relay/relay';
import { TOKEN_TIMEOUT_MS } from './relay/slurmrestd';
import { STALL_TIMEOUT_MS, startServer } from './serve';
import { freePort } from './testing/port';

describe('startServer', () => {
  it('stops in under a second while a client holds a keep-alive connection', async () => {
    const port = await freePort();
    const server = await startServer({ host: '127.0.0.1', port, basePath: '/' }, (_req, res) =>
      res.end('ok')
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

  /** Serves `handler` for the time of `during`, with a limit short enough for a test. */
  async function serving(
    stallMs: number,
    handler: RequestListener,
    during: (port: number) => Promise<void>
  ): Promise<void> {
    const port = await freePort();
    const server = await startServer({ host: '127.0.0.1', port, basePath: '/' }, handler, stallMs);
    try {
      await during(port);
    } finally {
      await server.stop();
    }
  }

  it('cuts a reader who stops reading', async () => {
    const cut = vi.fn();
    // More than the two sockets hold: the rest waits for a reader who does not read.
    const page = Buffer.alloc(16 * 1024 * 1024);
    const handler: RequestListener = (_req, res) => {
      res.once('close', () => cut(res.writableFinished));
      res.end(page);
    };
    await serving(200, handler, async (port) => {
      const socket = connect(port, '127.0.0.1');
      socket.on('error', () => {});
      await once(socket, 'connect');
      socket.pause();
      socket.write('GET / HTTP/1.1\r\nHost: bbui\r\n\r\n');
      await expect.poll(() => cut.mock.calls, { timeout: 3000 }).toEqual([[false]]);
      socket.destroy();
    });
  });

  it('leaves a slow answer and a slow reader alone', async () => {
    const body = Buffer.alloc(16 * 1024 * 1024);
    const handler: RequestListener = (_req, res) => void setTimeout(() => res.end(body), 500);
    await serving(1000, handler, async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/`);
      let read = 0;
      let pauses = 0;
      for await (const chunk of response.body!) {
        read += chunk.length;
        // Longer than the limit in all, never at once.
        if (read > pauses * 4 * 1024 * 1024) {
          pauses += 1;
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
      }
      expect(read).toBe(body.length);
      expect(pauses).toBeGreaterThan(3);
    });
  });

  it('gives a relayed answer well over its own limits before it calls it a stall', () =>
    // The rest is for the login, which waits behind the other password checks.
    expect(STALL_TIMEOUT_MS).toBeGreaterThan(2 * (RELAY_TIMEOUT_MS + TOKEN_TIMEOUT_MS)));
});
