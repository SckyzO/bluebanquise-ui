import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BadBody, readJson } from './body';

const LIMIT = 20;

let server: Server;
/** What each body gave, or was refused with. */
let read: Promise<unknown>[];

beforeEach(async () => {
  read = [];
  server = createServer((req, res) => {
    const body = readJson(req, LIMIT);
    read.push(body.catch((error: unknown) => error));
    body.then(
      () => res.end(),
      () => res.writeHead(400).end()
    );
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

/** Sends a body with the headers given, and hangs up neither way. */
async function post(headers: string, ...parts: (string | Buffer)[]): Promise<Socket> {
  const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
  socket.on('error', () => {});
  await once(socket, 'connect');
  socket.write(`POST / HTTP/1.1\r\nHost: bbui\r\n${headers}\r\n\r\n`);
  for (const part of parts) socket.write(part);
  return socket;
}

const sized = (body: string | Buffer) =>
  post(`Content-Length: ${Buffer.byteLength(body)}`, body).then(() => outcome());
const chunked = (...chunks: string[]) =>
  post(
    'Transfer-Encoding: chunked',
    ...chunks.map((chunk) => `${Buffer.byteLength(chunk).toString(16)}\r\n${chunk}\r\n`),
    '0\r\n\r\n'
  ).then(() => outcome());

async function outcome(): Promise<unknown> {
  await vi.waitFor(() => expect(read).toHaveLength(1));
  return read[0];
}

async function expectBad(given: Promise<unknown>, status: number, message: string) {
  const error = await given;
  expect(error).toBeInstanceOf(BadBody);
  expect(error).toMatchObject({ status, message });
}

describe('readJson', () => {
  it('reads a body of the limit, with its length or in chunks', async () => {
    const body = '{"text":"0123456é"}';
    expect(Buffer.byteLength(body)).toBe(LIMIT);
    expect(await sized(body)).toEqual({ text: '0123456é' });
    read = [];
    expect(await chunked(body)).toEqual({ text: '0123456é' });
  });

  it('puts the chunks together before it decodes them', async () => {
    expect(await chunked('{"text"', ':"abc"}')).toEqual({ text: 'abc' });
  });

  it.each([
    ['nothing', ''],
    ['no JSON', '{"text":'],
    ['bytes that are not UTF-8', Buffer.from([0x22, 0xff, 0x22])],
  ])('refuses %s, and quotes none of it', async (_name, body) => {
    await expectBad(sized(body), 400, 'The body is not valid JSON.');
  });

  it('refuses one byte more', async () => {
    await expectBad(sized(`"${'x'.repeat(LIMIT - 1)}"`), 413, 'The body is over 20 bytes.');
  });

  it('refuses one byte more in chunks', async () => {
    await expectBad(
      chunked(`"${'x'.repeat(9)}`, `${'x'.repeat(10)}"`),
      413,
      'The body is over 20 bytes.'
    );
  });

  it('refuses a length over the limit before the body comes', async () => {
    await post('Content-Length: 21');
    await expectBad(outcome(), 413, 'The body is over 20 bytes.');
  });

  it('settles when the client leaves halfway', async () => {
    const socket = await post('Content-Length: 10', '{"te');
    await vi.waitFor(() => expect(read).toHaveLength(1));
    socket.destroy();
    await expectBad(outcome(), 400, 'The body did not come whole.');
  });
});

it('settles when the client left before the body was read', async () => {
  const late = createServer((req, res) => {
    // Once the request's own `close` has passed too, as after a slow login.
    res.once('close', () =>
      setImmediate(() => read.push(readJson(req, LIMIT).catch((error: unknown) => error)))
    );
  });
  await new Promise<void>((ready) => late.listen(0, '127.0.0.1', ready));
  try {
    const socket = connect((late.address() as AddressInfo).port, '127.0.0.1');
    const asked = once(late, 'request');
    socket.write('POST / HTTP/1.1\r\nHost: bbui\r\nContent-Length: 10\r\n\r\n{"te');
    await asked;
    socket.destroy();
    await expectBad(outcome(), 400, 'The body did not come whole.');
  } finally {
    await new Promise((done) => late.close(done));
  }
});
