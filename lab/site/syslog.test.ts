import { spawn } from 'node:child_process';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { auditLine, MAX_AUDIT_LINE } from '../../server/auth/audit';
import { freePort } from '../../server/testing/port';
import {
  auditMessage,
  createSyslogSender,
  frame,
  hostMessage,
  parseSyslogAddress,
  type SyslogSender,
} from './syslog';

const XID = 'NVRM: Xid (PCI:0000:c1:00): 79, pid=0, name=, GPU has fallen off the bus.';
const T = Date.UTC(2026, 11, 20, 10, 0, 0, 250);

describe('hostMessage', () => {
  it('writes a kernel error as kern facility, severity 3', () => {
    expect(hostMessage({ ts: T, host: 'g042', unit: 'kernel', level: 'error', text: XID })).toBe(
      `<3>1 2026-12-20T10:00:00.250Z g042 kernel - - - ${XID}`
    );
  });

  it('derives the priority from the unit and the level', () => {
    const pri = (unit: string, level: 'info' | 'warning' | 'error') =>
      hostMessage({ ts: T, host: 'c001', unit, level, text: 'x' }).split('>')[0] + '>';
    expect(pri('systemd', 'info')).toBe('<30>');
    expect(pri('kernel', 'warning')).toBe('<4>');
    expect(pri('smartd', 'error')).toBe('<27>');
  });
});

describe('auditMessage', () => {
  it('writes a pack line as the management host daemon', () => {
    const line =
      'AUDIT user="jdoe" pack="supervision" action="probe" hosts="c003" result="ok" job="" message=""';
    expect(auditMessage({ ts: Date.UTC(2026, 11, 20, 10, 0, 1), pack: 'supervision', line })).toBe(
      `<30>1 2026-12-20T10:00:01.000Z mg1 bluebanquise-supervision-api - - - ${line}`
    );
  });
});

describe('frame', () => {
  it('counts the message and its line feed', () => {
    expect(frame('<30>1 x')).toBe('8 <30>1 x\n');
  });

  it('counts bytes, not characters', () => {
    expect(frame('SHA256:q1XkT…Zp4').startsWith('19 ')).toBe(true);
  });

  it('keeps the longest audit line within 8192 bytes', () => {
    const line = auditLine({
      user: 'jdoe',
      pack: 'supervision',
      action: 'probe',
      hosts: 'c003',
      result: 'ok',
      job: '',
      message: 'x'.repeat(9000),
    });
    expect(line.length).toBeLessThanOrEqual(MAX_AUDIT_LINE + '... (cut)'.length);
    const count = Number(
      frame(auditMessage({ ts: T, pack: 'supervision', line })).split(' ', 1)[0]
    );
    expect(count).toBeLessThanOrEqual(8192);
  });
});

describe('parseSyslogAddress', () => {
  it('reads a host and a port', () => {
    expect(parseSyslogAddress('alloy:1514')).toEqual({ host: 'alloy', port: 1514 });
  });

  it.each(['alloy', 'alloy:', ':1514', 'alloy:x', 'alloy:0', 'alloy:65536', 'alloy:15x'])(
    'rejects %j',
    (value) => {
      expect(parseSyslogAddress(value)).toBeNull();
    }
  );
});

// A stand-in Alloy: a TCP server on a free local port that keeps what each connection sends.
type Peer = { socket: Socket; received: Buffer[] };

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

function standIn(onConnection?: (peer: Peer, index: number) => void) {
  const peers: Peer[] = [];
  const server: Server = createServer((socket) => {
    const peer: Peer = { socket, received: [] };
    socket.on('data', (chunk: Buffer) => peer.received.push(chunk));
    socket.on('error', () => {});
    peers.push(peer);
    onConnection?.(peer, peers.length - 1);
  });
  cleanups.push(async () => {
    for (const peer of peers) peer.socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return {
    peers,
    listen: (port = 0) =>
      new Promise<number>((resolve) =>
        server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
      ),
  };
}

/** The messages of the `<n> <n bytes>` frames received so far, counted in bytes. */
function frames(peer: Peer | undefined): string[] {
  const bytes = Buffer.concat(peer?.received ?? []);
  const messages: string[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const space = bytes.indexOf(0x20, offset);
    if (space < 0) break;
    const length = Number(bytes.subarray(offset, space).toString('ascii'));
    if (space + 1 + length > bytes.length) break;
    messages.push(bytes.subarray(space + 1, space + 1 + length - 1).toString('utf8'));
    offset = space + 1 + length;
  }
  return messages;
}

function sender(
  port: number,
  lines: string[],
  extra: { retryMs?: number; queueMax?: number } = {}
): SyslogSender {
  const created = createSyslogSender({
    host: '127.0.0.1',
    port,
    log: (line) => lines.push(line),
    ...extra,
  });
  cleanups.push(() => created.close());
  return created;
}

/**
 * A Node process that creates a sender to the port, then reads its stdin until the test ends it.
 * `result` is its exit code and what it wrote to stderr, once it has ended.
 */
function processWithSender(port: number) {
  const script = [
    `import { createSyslogSender } from ${JSON.stringify(new URL('./syslog.ts', import.meta.url).href)};`,
    `createSyslogSender({ host: '127.0.0.1', port: ${port}, log: () => {} });`,
    'process.stdin.resume();',
  ].join('\n');
  const child = spawn(process.execPath, ['--input-type=module', '--eval', script], {
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  let stderr = '';
  let result: { code: number | null; stderr: string } | null = null;
  child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  child.on('close', (code) => (result = { code, stderr }));
  cleanups.push(async () => {
    child.kill();
  });
  return { stdin: child.stdin, result: () => result };
}

// Sockets, timers and processes of their own, in well under a second: the time left is for a busy machine.
const poll = <T>(read: () => T) => expect.poll(read, { timeout: 10_000 });
const TEST_TIMEOUT = 30_000;

/** The sockets that are opened from now on, and how long each retry waits, ms. */
function watchRetries() {
  const sockets: Socket[] = [];
  const keep = (message: unknown) => sockets.push((message as { socket: Socket }).socket);
  subscribe('net.client.socket', keep);
  const timers = vi.spyOn(globalThis, 'setTimeout');
  cleanups.push(async () => {
    unsubscribe('net.client.socket', keep);
    timers.mockRestore();
  });
  const delays = () => timers.mock.calls.filter(([run]) => run.name === 'open').map(([, ms]) => ms);
  return { sockets, delays };
}

describe('createSyslogSender', { timeout: TEST_TIMEOUT }, () => {
  it('sends the messages in order, byte for byte', async () => {
    const alloy = standIn();
    const port = await alloy.listen();
    const lines: string[] = [];
    const out = sender(port, lines);
    await poll(() => alloy.peers.length).toBe(1);
    const sent = ['<30>1 a one', '<30>1 b SHA256:q1XkT…Zp4', '<30>1 c three'];
    for (const message of sent) out.send(message);
    await poll(() => frames(alloy.peers[0])).toEqual(sent);
    expect(lines).toEqual([]);
  });

  it('waits out an Alloy that is not there yet, and logs the outage once', async () => {
    const port = await freePort();
    const lines: string[] = [];
    const { sockets, delays } = watchRetries();
    const out = sender(port, lines, { retryMs: 50 });
    const sent = ['<30>1 one', '<30>1 two', '<30>1 three'];
    for (const message of sent) out.send(message);
    await poll(() => sockets.length).toBeGreaterThanOrEqual(4); // several failed connections
    expect(new Set(delays())).toEqual(new Set([50]));
    const alloy = standIn();
    await alloy.listen(port);
    await poll(() => frames(alloy.peers[0])).toEqual(sent);
    expect(lines).toEqual([
      `syslog: 127.0.0.1:${port} unreachable (ECONNREFUSED), retrying every 50 ms`,
      `syslog: connected to 127.0.0.1:${port}`,
    ]);
  });

  it('drops the oldest past queueMax and says how many', async () => {
    const port = await freePort();
    const lines: string[] = [];
    const out = sender(port, lines, { retryMs: 50, queueMax: 5 });
    const sent = Array.from({ length: 8 }, (_, index) => `<30>1 message ${index + 1}`);
    for (const message of sent) out.send(message);
    const alloy = standIn();
    await alloy.listen(port);
    await poll(() => frames(alloy.peers[0])).toEqual(sent.slice(3));
    await poll(() => lines.filter((line) => line.includes('dropped'))).toEqual([
      `syslog: 3 lines dropped while 127.0.0.1:${port} was unreachable or not reading`,
    ]);
  });

  it('keeps the newest when Alloy stops reading', async () => {
    const alloy = standIn((peer) => peer.socket.pause());
    const port = await alloy.listen();
    const lines: string[] = [];
    const out = sender(port, lines, { queueMax: 10 });
    await poll(() => alloy.peers.length).toBe(1);
    const text = (index: number) => `<30>1 ${String(index).padStart(3, '0')} ${'x'.repeat(65_000)}`;
    for (let index = 1; index <= 400; index++) {
      out.send(text(index));
      await new Promise(setImmediate);
    }
    alloy.peers[0]?.socket.resume();
    await poll(() => frames(alloy.peers[0]).at(-1)).toBe(text(400));
    const received = frames(alloy.peers[0]);
    expect(received.length).toBeLessThan(400);
    const numbers = received.map((message) => Number(message.slice(6, 9)));
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
    expect(received).toEqual(numbers.map(text));
    await poll(() => lines.filter((line) => line.includes('dropped'))).toEqual([
      `syslog: ${400 - received.length} lines dropped while 127.0.0.1:${port} was unreachable or not reading`,
    ]);
  });

  it('reconnects after the connection is dropped', async () => {
    const alloy = standIn((peer, index) => {
      if (index === 0) peer.socket.destroy();
    });
    const port = await alloy.listen();
    const { delays } = watchRetries();
    const out = sender(port, [], { retryMs: 20 });
    await poll(() => alloy.peers.length).toBe(2);
    expect(delays()).toEqual([20]);
    out.send('<30>1 after');
    await poll(() => frames(alloy.peers[1])).toEqual(['<30>1 after']);
  });

  it('closes without waiting on the peer, and then neither connects nor writes', async () => {
    // A peer that does not read, with a frame it has not read: it never ends its side of the
    // connection, so only a sender that destroys its socket closes.
    const alloy = standIn((peer) => peer.socket.pause());
    const port = await alloy.listen();
    const { sockets } = watchRetries();
    const out = sender(port, [], { retryMs: 20 });
    await poll(() => alloy.peers.length).toBe(1);
    out.send('<30>1 before');
    await poll(() => alloy.peers[0]?.socket.readableLength).toBeGreaterThan(0);
    let closed = false;
    void out.close().then(() => (closed = true));
    expect(sockets.map(({ destroyed }) => destroyed)).toEqual([true]);
    await poll(() => closed).toBe(true);
    out.send('<30>1 late');
    alloy.peers[0]?.socket.resume();
    await new Promise((resolve) => setTimeout(resolve, 200)); // a negative check needs a window
    expect(alloy.peers).toHaveLength(1);
    expect(frames(alloy.peers[0])).toEqual(['<30>1 before']);
  });

  // The site creates its sender before it listens: a start that fails must still end at once.
  it('never keeps the process alive while Alloy is not there', async () => {
    const port = await freePort();
    const child = processWithSender(port);
    child.stdin.end();
    await poll(child.result).toEqual({ code: 0, stderr: '' });
  });

  it('never keeps the process alive once connected', async () => {
    const alloy = standIn();
    const port = await alloy.listen();
    const child = processWithSender(port);
    await poll(() => alloy.peers.length).toBe(1);
    child.stdin.end();
    await poll(child.result).toEqual({ code: 0, stderr: '' });
  });
});
