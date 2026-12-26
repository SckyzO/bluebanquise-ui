import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  addToConsole,
  clearFaults,
  openConsole,
  setController,
  setFault,
  sshAnswers,
  startProbes,
  startSlurm,
  startWorker,
} from './nodes.ts';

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

it('writes the console of a host as conmand does, and adds to it', () => {
  mkdirSync(join(folder, 'console'));
  const log = () => readFileSync(join(folder, 'console', 'c001.log'), 'utf8');
  openConsole('c001', folder);
  const opened = log();
  expect(opened).toMatch(/^\r\n<ConMan> Console \[c001\] log opened at .* UTC\.\r\n/);
  expect(opened).toMatch(/ c001 login: $/);
  addToConsole('c001', 'root\r\n', folder);
  expect(log()).toBe(`${opened}root\r\n`);
  // A fault cleared leaves the logs.
  clearFaults('c001', folder);
  expect(log()).not.toBe('');
});

it("lets Operation's worker start, and Slurm's", () => {
  startWorker(folder);
  expect(existsSync(join(folder, 'start-worker'))).toBe(true);
  expect(existsSync(join(folder, 'start-slurm'))).toBe(false);
  startSlurm(folder);
  expect(existsSync(join(folder, 'start-slurm'))).toBe(true);
});

it('slows or stops the Slurm controller, and puts it back', () => {
  const file = join(folder, 'slurm-ctld');
  setController('slow', folder);
  expect(readFileSync(file, 'utf8')).toBe('slow\n');
  setController('dead', folder);
  expect(readFileSync(file, 'utf8')).toBe('dead\n');
  setController(null, folder);
  expect(existsSync(file)).toBe(false);
  setController(null, folder);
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
