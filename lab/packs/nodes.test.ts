import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { clearFaults, setFault, sshAnswers, startProbes } from './nodes.ts';

let folder: string;
let servers: Server[];
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'faults-'));
  servers = [];
});
afterEach(async () => {
  await Promise.all(servers.map((server) => new Promise((done) => server.close(done))));
  rmSync(folder, { recursive: true });
});

/** A server that says `banner()` to each connection, or nothing. */
async function listen(banner: () => string | null): Promise<number> {
  const server = createServer((socket) => {
    socket.on('error', () => {});
    const line = banner();
    if (line === null) return;
    socket.end(line);
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return (server.address() as AddressInfo).port;
}

it('sets and clears the faults of a node', () => {
  setFault('c001', 'dmesg', 'crit|x', folder);
  expect(readFileSync(join(folder, 'c001', 'dmesg'), 'utf8')).toBe('crit|x\n');
  clearFaults('c001', folder);
  expect(existsSync(join(folder, 'c001'))).toBe(false);
  clearFaults('c001', folder);
});

it('takes a node for up only once it speaks SSH', async () => {
  expect(await sshAnswers('127.0.0.1', 1)).toBe(false);
  expect(await sshAnswers('127.0.0.1', await listen(() => 'HTTP/1.1 400\r\n'))).toBe(false);
  expect(await sshAnswers('127.0.0.1', await listen(() => 'SSH-2.0-OpenSSH_9.9\r\n'))).toBe(true);
});

it('does not let the probe daemon start while a node is silent', async () => {
  let up = false;
  let asked = 0;
  const ready = await listen(() => 'SSH-2.0-x\r\n');
  const slow = await listen(() => {
    asked += 1;
    return up ? 'SSH-2.0-x\r\n' : 'starting\r\n';
  });
  const probed: string[] = [];
  const started = startProbes({
    nodes: [
      { host: '127.0.0.1', port: ready },
      { host: '127.0.0.1', port: ready },
      { host: '127.0.0.1', port: slow },
    ],
    probed: async (host) => {
      expect(existsSync(join(folder, 'start-probes'))).toBe(true);
      probed.push(host);
      return true;
    },
    folder,
  });
  // The slow node was asked again: the first answer did not let the daemon start.
  await expect.poll(() => asked).toBeGreaterThan(2);
  expect(existsSync(join(folder, 'start-probes'))).toBe(false);
  up = true;
  await started;
  expect(existsSync(join(folder, 'start-probes'))).toBe(true);
  expect(probed).toHaveLength(3);
});
