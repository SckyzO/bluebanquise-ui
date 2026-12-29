import { once } from 'node:events';
import { createServer, type RequestListener, type Server, type ServerResponse } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolSettings } from '../settings';
import { freePort } from '../testing/port';
import { createRelay, failed, RELAY_TIMEOUT_MS, sendRelay, type RelayAnswer } from './relay';

let servers: Server[];
let logs: string[];
/** What `front` sends: a reader may see its connection cut before the line is logged. */
let sent: Promise<void>[];
let responses: ServerResponse[];
const log = (line: string) => void logs.push(line);
beforeEach(() => {
  servers = [];
  logs = [];
  sent = [];
  responses = [];
});
afterEach(async () => {
  for (const server of servers) {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
});

async function serve(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

type Deps = Parameters<typeof createRelay>[0];

function relayTo(prometheus: string, more: Partial<Deps> = {}) {
  const tools: ToolSettings = {
    alertmanager: prometheus,
    prometheus,
    loki: null,
    slurmrestd: null,
  };
  // Long enough for a loaded machine: only the tests of the delay shorten it.
  return createRelay({ tools, slurmJobs: null, fetch, timeoutMs: RELAY_TIMEOUT_MS, log, ...more });
}

type Asked = Parameters<ReturnType<typeof createRelay>>[0];
const QUERY: Asked = { tool: 'prometheus', path: 'api/v1/query', reader: 'viewer' };
const staying = () => new AbortController().signal;
const read = (answer: RelayAnswer) =>
  new Response(answer.body as ConstructorParameters<typeof Response>[0]).text();

/** BBUI's side as the handler plays it: the signal aborts when the reader's connection closes. */
function front(relay: ReturnType<typeof createRelay>) {
  return serve((req, res) => {
    const gone = new AbortController();
    res.once('close', () => gone.abort());
    responses.push(res);
    sent.push(
      relay(QUERY, (req.url ?? '').split('?')[1] ?? '', gone.signal).then((answer) =>
        sendRelay(res, answer, log)
      )
    );
  });
}

/** A reader on a bare socket, which shows when it reads and how it leaves. */
async function rawReader(url: string): Promise<Socket> {
  const socket = connect(Number(new URL(url).port), '127.0.0.1');
  // The other side cuts some of them: that is what the tests look at.
  socket.on('error', () => {});
  await once(socket, 'connect');
  socket.write('GET / HTTP/1.1\r\nHost: bbui\r\n\r\n');
  return socket;
}

/** Writes to a response as fast as it takes, until it closes. */
function flood(res: ServerResponse): void {
  const chunk = Buffer.alloc(1 << 20, ' ');
  const more = () => {
    while (!res.destroyed && res.write(chunk));
  };
  res.on('drain', more);
  more();
}

/** A tool that hands its answers to the test, which decides what they send and when. */
async function toolInHand() {
  const waiting: ((res: ServerResponse) => void)[] = [];
  const url = await serve((_req, res) => waiting.shift()?.(res));
  return { url, next: () => new Promise<ServerResponse>((got) => waiting.push(got)) };
}

describe('createRelay', () => {
  it('passes the query as it is', async () => {
    const tool = await serve((req, res) => res.end(req.url));
    const query = 'query=up%7Bhost%3D%22c017%22%7D&x=a+b';
    const answer = await relayTo(tool)(QUERY, query, staying());
    expect(answer.status).toBe(200);
    expect(await read(answer)).toBe(`/api/v1/query?${query}`);
  });

  it('keeps the prefix of the address, and adds no question mark of its own', async () => {
    const tool = await serve((req, res) => res.end(req.url));
    const answer = await relayTo(`${tool}/prom`)(QUERY, '', staying());
    expect(await read(answer)).toBe('/prom/api/v1/query');
  });

  it('never sends the login', async () => {
    const tool = await serve((req, res) => res.end(JSON.stringify([req.method, req.headers])));
    const url = await front(relayTo(tool));
    const response = await fetch(url, {
      headers: {
        Authorization: 'Basic amRvZTpzZWNyZXQ=',
        Cookie: 'session=1',
        'X-Forwarded-For': '10.0.0.1',
        'X-Forwarded-User': 'jdoe',
      },
    });
    const [method, headers] = (await response.json()) as [string, Record<string, string>];
    expect(method).toBe('GET');
    expect(headers.accept).toBe('application/json');
    const names = Object.keys(headers);
    expect(names.filter((name) => /^(authorization|cookie|x-)/.test(name))).toEqual([]);
  });

  it('asks for an answer that is not compressed', async () => {
    const tool = await serve((req, res) => res.end(req.headers['accept-encoding']));
    expect(await read(await relayTo(tool)(QUERY, '', staying()))).toBe('identity');
  });

  it.each([400, 404, 422, 429, 500, 503])('passes a %i with its body', async (status) => {
    const tool = await serve((_req, res) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end('{"status":"error","error":"parse error"}');
    });
    const answer = await relayTo(tool)(QUERY, '', staying());
    expect(answer.status).toBe(status);
    expect(answer.type).toBe('application/json; charset=utf-8');
    expect(await read(answer)).toBe('{"status":"error","error":"parse error"}');
    expect(logs).toEqual([]);
  });

  it('says JSON when the tool gives no type', async () => {
    const tool = await serve((_req, res) => res.end('{}'));
    expect((await relayTo(tool)(QUERY, '', staying())).type).toBe('application/json');
  });

  it.each([401, 403])('hides a %i', async (status) => {
    const tool = await serve((_req, res) => {
      res.writeHead(status, { 'WWW-Authenticate': 'Basic realm="tool"' });
      res.end('who are you?');
    });
    const response = await fetch(await front(relayTo(tool)));
    expect(response.status).toBe(502);
    expect(response.headers.has('www-authenticate')).toBe(false);
    expect(await response.text()).toBe(`{"error":"Prometheus refused BBUI's request"}`);
    expect(logs).toEqual([`Prometheus refused BBUI's request (${status})`]);
  });

  it('does not follow a redirect', async () => {
    let asked = 0;
    const second = await serve((_req, res) => {
      asked += 1;
      res.end();
    });
    const tool = await serve((_req, res) => {
      res.writeHead(302, { Location: `${second}/api/v1/query` });
      res.end();
    });
    const answer = await relayTo(tool)(QUERY, '', staying());
    expect(answer.status).toBe(502);
    expect(await read(answer)).toBe('{"error":"Prometheus gave an unexpected answer (302)"}');
    expect(asked).toBe(0);
  });

  it.each([302, 401])('lets go of the connection of a %i it does not pass on', async (status) => {
    const tool = await toolInHand();
    const asked = tool.next();
    const answering = relayTo(tool.url)(QUERY, '', staying());
    const res = await asked;
    const closed = once(res, 'close');
    // A body that never ends: only the relay can close it.
    res.writeHead(status, { Location: '/' });
    res.write('more to come');
    expect((await answering).status).toBe(502);
    await closed;
  });

  it('says when nobody is there, and logs neither the address nor its path', async () => {
    const relay = relayTo(`http://127.0.0.1:${await freePort()}/s3cr/et`);
    const answer = await relay(QUERY, 'query=up', staying());
    expect(answer.status).toBe(502);
    expect(answer.type).toBe('application/json');
    expect(await read(answer)).toBe('{"error":"Prometheus does not answer"}');
    expect(logs).toEqual(['Prometheus does not answer: ECONNREFUSED']);
  });

  it('says the same of a tool that hangs up before its answer', async () => {
    const tool = await serve((req) => req.socket.destroy());
    const answer = await relayTo(tool)(QUERY, '', staying());
    expect(answer.status).toBe(502);
    expect(await read(answer)).toBe('{"error":"Prometheus does not answer"}');
    expect(logs).toEqual(['Prometheus does not answer: UND_ERR_SOCKET']);
  });

  it('gives up on a tool that never answers', async () => {
    const tool = await serve(() => {});
    const answer = await relayTo(tool, { timeoutMs: 50 })(QUERY, '', staying());
    expect(answer.status).toBe(504);
    expect(await read(answer)).toBe('{"error":"Prometheus took more than 30 seconds"}');
    expect(logs).toEqual(['Prometheus took more than 30 seconds']);
  });

  it('says when a tool is not configured', async () => {
    const relay = relayTo('http://127.0.0.1:9');
    const loki = await relay(
      { tool: 'loki', path: 'loki/api/v1/query_range', reader: 'operator' },
      '',
      staying()
    );
    expect(loki.status).toBe(404);
    expect(await read(loki)).toBe('{"error":"Loki is not configured"}');
    const slurm = await relay(
      { tool: 'slurmrestd', path: 'jobs', reader: 'operator' },
      '',
      staying()
    );
    expect(slurm.status).toBe(404);
    expect(await read(slurm)).toBe('{"error":"slurmrestd is not configured"}');
    expect(logs).toEqual([]);
  });

  it("gives slurmrestd's shared answer to a reader when another one leaves", async () => {
    let give = (_answer: RelayAnswer) => {};
    const shared = new Promise<RelayAnswer>((resolve) => (give = resolve));
    const relay = relayTo('http://127.0.0.1:9', { slurmJobs: () => shared });
    const jobs: Asked = { tool: 'slurmrestd', path: 'jobs', reader: 'operator' };
    const leaving = new AbortController();
    const first = relay(jobs, '', leaving.signal);
    const second = relay(jobs, '', staying());
    leaving.abort();
    const answer = { status: 200, type: 'application/json', body: Buffer.from('{"jobs":[]}') };
    give(answer);
    expect(await second).toEqual(answer);
    await first;
    expect(logs).toEqual([]);
  });

  it('stops the request of a reader who leaves before the answer', async () => {
    const tool = await toolInHand();
    const asked = tool.next();
    const leaving = new AbortController();
    const answering = relayTo(tool.url)(QUERY, '', leaving.signal);
    const closed = once(await asked, 'close');
    const left = performance.now();
    leaving.abort();
    await closed;
    expect(performance.now() - left).toBeLessThan(1000);
    await answering;
    expect(logs).toEqual([]);
  });

  it('asks nothing for a reader who already left', async () => {
    let asked = 0;
    const tool = await serve((_req, res) => {
      asked += 1;
      res.end();
    });
    await relayTo(tool)(QUERY, '', AbortSignal.abort());
    expect(asked).toBe(0);
    expect(logs).toEqual([]);
  });
});

describe('sendRelay', () => {
  it("sends the server's headers, and of the tool's own only its type", async () => {
    const tool = await serve((_req, res) => {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        'Set-Cookie': 'tool=1',
        'X-Prometheus': 'yes',
      });
      res.end('{"status":"success"}');
    });
    const response = await fetch(await front(relayTo(tool)));
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"status":"success"}');
    const own = ['date', 'connection', 'keep-alive', 'transfer-encoding', 'content-length'];
    const headers = [...response.headers].filter(([name]) => !own.includes(name));
    expect(Object.fromEntries(headers)).toEqual({
      'cache-control': 'no-store',
      'content-security-policy': expect.stringContaining("default-src 'self'"),
      'content-type': 'application/json; charset=utf-8',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
    });
  });

  it('sends a compressed answer whole', async () => {
    const text = JSON.stringify({ data: 'c017 '.repeat(5000) });
    const tool = await serve((_req, res) => {
      const body = gzipSync(text);
      res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Length': body.length });
      res.end(body);
    });
    const response = await fetch(await front(relayTo(tool)));
    expect(response.headers.has('content-encoding')).toBe(false);
    expect(await response.text()).toBe(text);
  });

  it.each([200, 204, 503])('sends a %i with no body', async (status) => {
    const tool = await serve((_req, res) => {
      res.writeHead(status);
      res.end();
    });
    const response = await fetch(await front(relayTo(tool)));
    expect(response.status).toBe(status);
    expect(await response.text()).toBe('');
    await Promise.all(sent);
    expect(logs).toEqual([]);
  });

  it('cuts the connection when the tool breaks off, and serves the next request', async () => {
    const tool = await toolInHand();
    const url = await front(relayTo(tool.url));

    const asked = tool.next();
    const reading = fetch(url);
    const res = await asked;
    res.writeHead(200, { 'Content-Length': 100 });
    res.write('half');
    // The tool hangs up once the reader has the first half.
    const response = await reading;
    expect(response.status).toBe(200);
    const body = response.body!.getReader();
    expect(Buffer.from((await body.read()).value!).toString()).toBe('half');
    res.destroy();
    await expect(body.read()).rejects.toThrow();
    await Promise.all(sent);
    expect(logs).toEqual(['Prometheus broke off its answer: UND_ERR_SOCKET']);

    const again = tool.next();
    const next = fetch(url);
    (await again).end('{}');
    expect((await next).status).toBe(200);
  });

  // Sending a little at a time does not buy more time: the delay covers the whole answer.
  it.each([
    ['stalls', 0],
    ['trickles', 20],
  ])('cuts the connection of an answer that %s past the delay', async (_name, everyMs) => {
    const tool = await serve((_req, res) => {
      res.write('[');
      if (everyMs === 0) return;
      const more = setInterval(() => res.write(' '), everyMs);
      res.once('close', () => clearInterval(more));
    });
    // Time enough for the headers to come first on a loaded machine.
    const response = await fetch(await front(relayTo(tool, { timeoutMs: 500 })));
    expect(response.status).toBe(200);
    await expect(response.text()).rejects.toThrow();
    await Promise.all(sent);
    expect(logs).toEqual(["Prometheus's answer was cut after 30 seconds"]);
  });

  it('cuts a reader who does not read past the delay', async () => {
    const tool = await serve((_req, res) => flood(res));
    const reader = await rawReader(await front(relayTo(tool, { timeoutMs: 500 })));
    reader.pause();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    // Settles with the connection cut, though the reader never resumes.
    await Promise.all(sent);
    await vi.waitFor(() => expect(responses[0]?.closed).toBe(true));
    expect(logs).toEqual(["Prometheus's answer was cut after 30 seconds"]);
    reader.destroy();
  });

  const LEAVING: Record<string, (reader: Socket) => void> = {
    'ends its side': (reader) => reader.end(),
    closes: (reader) => reader.destroy(),
    resets: (reader) => reader.resetAndDestroy(),
  };
  const ways = Object.keys(LEAVING);

  it.each(ways)('logs nothing for a reader who %s before the answer', async (way) => {
    const tool = await toolInHand();
    const asked = tool.next();
    const reader = await rawReader(await front(relayTo(tool.url)));
    const closed = once(await asked, 'close');
    LEAVING[way]!(reader);
    await closed;
    await Promise.all(sent);
    expect(logs).toEqual([]);
  });

  it.each(ways)('logs nothing for a reader who %s during a stalled body', async (way) => {
    const tool = await serve((_req, res) => void res.write('['));
    const reader = await rawReader(await front(relayTo(tool)));
    await once(reader, 'data');
    LEAVING[way]!(reader);
    await Promise.all(sent);
    expect(logs).toEqual([]);
  });

  it.each(ways)('logs nothing for a reader who %s while the body flows', async (way) => {
    const tool = await serve((_req, res) => flood(res));
    const reader = await rawReader(await front(relayTo(tool)));
    let got = 0;
    await new Promise<void>((enough) =>
      reader.on('data', (chunk: Buffer) => {
        got += chunk.length;
        if (got > 1 << 22) enough();
      })
    );
    LEAVING[way]!(reader);
    await Promise.all(sent);
    expect(logs).toEqual([]);
  });

  it('logs the code of an error that is neither side leaving, never its message', async () => {
    const url = await serve((_req, res) => {
      const body = new ReadableStream<Uint8Array>({
        pull() {
          throw new TypeError('http://127.0.0.1/s3cr/et');
        },
      });
      sent.push(sendRelay(res, { status: 200, type: 'application/json', body }, log));
    });
    await expect(fetch(url).then((response) => response.text())).rejects.toThrow();
    await Promise.all(sent);
    expect(logs).toEqual(['A relayed answer was cut: TypeError']);
  });

  it("stops the tool's answer when the reader leaves in the middle", async () => {
    const tool = await toolInHand();
    const url = await front(relayTo(tool.url));
    const asked = tool.next();
    const leaving = new AbortController();
    const reading = fetch(url, { signal: leaving.signal });
    const res = await asked;
    res.write('[');
    await reading;
    const closed = once(res, 'close');
    const left = performance.now();
    leaving.abort();
    await closed;
    expect(performance.now() - left).toBeLessThan(1000);
    await Promise.all(sent);
    expect(logs).toEqual([]);
  });

  it('does nothing for a reader who left before the answer came', async () => {
    const tool = await toolInHand();
    const relay = relayTo(tool.url);
    let take = (_res: ServerResponse) => {};
    const url = await serve((_req, res) => take(res));

    /** The response to a reader whose connection is already closed. */
    async function abandoned(): Promise<ServerResponse> {
      const got = new Promise<ServerResponse>((resolve) => (take = resolve));
      const leaving = new AbortController();
      const reading = fetch(url, { signal: leaving.signal }).catch(() => 'left');
      const res = await got;
      const closed = once(res, 'close');
      leaving.abort();
      await closed;
      expect(await reading).toBe('left');
      return res;
    }

    await sendRelay(await abandoned(), failed('loki', 404, 'is not configured'), log);

    const asked = tool.next();
    const answering = relay(QUERY, '', staying());
    const res = await asked;
    res.write('[');
    const answer = await answering;
    const closed = once(res, 'close');
    await sendRelay(await abandoned(), answer, log);
    await closed;
    expect(logs).toEqual([]);
  });
});

describe('the silences', () => {
  const PATH = { tool: 'alertmanager', path: 'api/v2/silences' } as const;
  const SEEN = {
    id: 's-1',
    status: { state: 'active' },
    updatedAt: '2026-12-23T06:05:39.070Z',
    matchers: [{ name: 'host', value: 'c017', isRegex: false, isEqual: true }],
    startsAt: '2026-12-23T06:05:39.070Z',
    endsAt: '2026-12-23T06:15:39.047Z',
  };
  const WHOLE = {
    ...SEEN,
    status: { state: 'active', reason: 'DIMM swap' },
    matchers: [{ ...SEEN.matchers[0], note: 'DIMM swap' }],
    createdBy: 'jdoe',
    comment: 'DIMM swap — été',
    annotations: { ticket: 'RMA #4471' },
    added: 'by a later Alertmanager',
  };
  const answering = (body: string) => serve((_req, res) => res.end(body));

  it('reach a viewer without their author, their comment or any other field', async () => {
    const tool = await answering(JSON.stringify([WHOLE, { ...WHOLE, id: 's-2' }]));
    const answer = await relayTo(tool)({ ...PATH, reader: 'viewer' }, '', staying());
    expect([answer.status, answer.type]).toEqual([200, 'application/json']);
    const body = await read(answer);
    expect(JSON.parse(body)).toEqual([SEEN, { ...SEEN, id: 's-2' }]);
    expect(body).not.toMatch(/jdoe|DIMM|RMA|later/);
    expect(logs).toEqual([]);
  });

  it.each(['operator', 'admin'] as const)('reach an %s as they came', async (reader) => {
    const body = JSON.stringify([WHOLE], null, 2);
    const answer = await relayTo(await answering(body))({ ...PATH, reader }, '', staying());
    expect(await read(answer)).toBe(body);
  });

  it('keep their query for a viewer', async () => {
    const tool = await serve((req, res) => res.end(JSON.stringify([{ ...WHOLE, id: req.url }])));
    const answer = await relayTo(tool)({ ...PATH, reader: 'viewer' }, 'active=true', staying());
    expect(JSON.parse(await read(answer))).toEqual([
      { ...SEEN, id: '/api/v2/silences?active=true' },
    ]);
  });

  it.each([
    ['no JSON', '<p>DIMM swap</p>'],
    ['cut short', JSON.stringify([WHOLE]).slice(0, -1)],
    ['no list', JSON.stringify(WHOLE)],
    ['nothing', ''],
    ['one item that is no object', JSON.stringify([WHOLE, 'DIMM swap'])],
    ['a status that is no object', JSON.stringify([{ ...WHOLE, status: 'DIMM swap' }])],
    ['matchers that are no list', JSON.stringify([{ ...WHOLE, matchers: 'DIMM swap' }])],
    ['a matcher that is no object', JSON.stringify([{ ...WHOLE, matchers: ['DIMM swap'] }])],
  ])('that cannot be read are never passed to a viewer: %s', async (_, body) => {
    const relay = relayTo(await answering(body));
    const answer = await relay({ ...PATH, reader: 'viewer' }, '', staying());
    expect(answer.status).toBe(500);
    expect(await read(answer)).toBe('{"error":"Alertmanager gave an answer BBUI cannot read"}');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/^Alertmanager gave an answer BBUI cannot read: /);
    expect(logs[0]).not.toContain('DIMM');
  });

  it("give a viewer Alertmanager's own error", async () => {
    const tool = await serve((_req, res) => {
      res.statusCode = 400;
      res.end('"bad matcher"');
    });
    const answer = await relayTo(tool)({ ...PATH, reader: 'viewer' }, '', staying());
    expect([answer.status, await read(answer)]).toEqual([400, '"bad matcher"']);
  });

  it('say that Alertmanager broke off, or took too long', async () => {
    const start = (then: (res: ServerResponse) => void) =>
      serve((_req, res) => {
        res.write(`[${JSON.stringify(WHOLE)},`);
        setTimeout(() => then(res), 20);
      });
    const cut = await start((res) => res.destroy());
    const broken = await relayTo(cut)({ ...PATH, reader: 'viewer' }, '', staying());
    expect(broken.status).toBe(502);
    expect(await read(broken)).toBe('{"error":"Alertmanager does not answer"}');
    const slow = await start(() => {});
    const late = await relayTo(slow, { timeoutMs: 100 })(
      { ...PATH, reader: 'viewer' },
      '',
      staying()
    );
    expect(late.status).toBe(504);
    expect(await read(late)).toBe('{"error":"Alertmanager took more than 30 seconds"}');
    expect(logs).toEqual([
      expect.stringMatching(/^Alertmanager broke off its answer: /),
      "Alertmanager's answer was cut after 30 seconds",
    ]);
  });

  it('log nothing when the viewer leaves midway', async () => {
    const tool = await toolInHand();
    const asked = tool.next();
    const leaving = new AbortController();
    let arrived = () => {};
    const begun = new Promise<void>((done) => (arrived = done));
    // The start of the body has to be in: before it, only the request would be stopped.
    const heard: typeof fetch = async (...request) => {
      const answer = await fetch(...request);
      const body = answer.body!.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, out) {
            out.enqueue(chunk);
            arrived();
          },
        })
      );
      return new Response(body, answer);
    };
    const waiting = relayTo(tool.url, { fetch: heard })(
      { ...PATH, reader: 'viewer' },
      '',
      leaving.signal
    );
    const res = await asked;
    const closed = once(res, 'close');
    res.write(`[${JSON.stringify(WHOLE)},`);
    await begun;
    leaving.abort();
    await closed;
    expect(await read(await waiting)).not.toContain('DIMM');
    expect(logs).toEqual([]);
  });
});
