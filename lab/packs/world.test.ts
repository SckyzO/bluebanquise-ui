import { createServer, type AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { metrics } from './world.ts';

/** What `metrics` gives with a server that does `answer` on each connection. */
async function against(answer: Parameters<typeof createServer>[1]): Promise<string | null> {
  const server = createServer(answer);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    return await metrics((server.address() as AddressInfo).port, 'c001', '127.0.0.1', 200);
  } finally {
    server.close();
  }
}

it('takes a cut connection for a node that is off', async () => {
  expect(await against((socket) => socket.once('data', () => socket.destroy()))).toBeNull();
});

it('gives up on a site that never answers, instead of holding the machine lock', async () => {
  await expect(against((socket) => void socket.on('error', () => {}))).rejects.toThrow(
    /abort|timeout/i
  );
});
