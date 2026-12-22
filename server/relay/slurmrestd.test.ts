import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { freePort } from '../testing/port';
import { createRelay, RELAY_TIMEOUT_MS, type RelayAnswer } from './relay';
import { createSlurmJobs, SLURM_SHARE_MS } from './slurmrestd';

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.first.sig';
const REFUSED = `{"error":"slurmrestd refused BBUI's request"}`;

let dir: string;
let tokenFile: string;
let logs: string[];
let clock: number;
let tool: Server;
let url: string;
/** What the stand-in was asked, and how it answers. */
let asked: {
  url: string | undefined;
  user: unknown;
  token: unknown;
  accept: unknown;
  encoding: unknown;
}[];
let answer: RequestListener;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bbui-slurm-'));
  tokenFile = join(dir, 'token');
  writeFileSync(tokenFile, `${TOKEN}\n`);
  logs = [];
  clock = 0;
  asked = [];
  answer = (_req, res) => res.end('{"jobs":[]}');
  tool = createServer((req, res) => {
    asked.push({
      url: req.url,
      user: req.headers['x-slurm-user-name'],
      token: req.headers['x-slurm-user-token'],
      accept: req.headers.accept,
      encoding: req.headers['accept-encoding'],
    });
    answer(req, res);
  });
  await new Promise<void>((ready) => tool.listen(0, '127.0.0.1', ready));
  url = `http://127.0.0.1:${(tool.address() as AddressInfo).port}`;
});
afterEach(async () => {
  tool.closeAllConnections();
  await new Promise((done) => tool.close(done));
  rmSync(dir, { recursive: true });
});

function slurmJobs(more: { url?: string; timeoutMs?: number } = {}) {
  return createSlurmJobs({
    settings: { url: more.url ?? url, version: 'v0.0.46', user: 'bbui-reader', tokenFile },
    fetch,
    now: () => clock,
    // Long enough for a loaded machine: only the tests of the delay shorten it.
    timeoutMs: more.timeoutMs ?? RELAY_TIMEOUT_MS,
    log: (line) => void logs.push(line),
  });
}

const text = ({ body }: RelayAnswer) => {
  // Several readers get the same body: a stream would serve the first one only.
  expect(Buffer.isBuffer(body)).toBe(true);
  return String(body);
};

describe('the token', () => {
  it('goes without its line feed', async () => {
    writeFileSync(tokenFile, 'abc\n');
    const got = await slurmJobs()();
    expect(got.status).toBe(200);
    expect(got.type).toBe('application/json');
    expect(text(got)).toBe('{"jobs":[]}');
    expect(asked).toEqual([
      {
        url: '/slurm/v0.0.46/jobs',
        user: 'bbui-reader',
        token: 'abc',
        accept: 'application/json',
        encoding: 'identity',
      },
    ]);
    expect(logs).toEqual([]);
  });

  it('is read again when the file changes', async () => {
    const jobs = slurmJobs();
    await jobs();
    // A renewed token is as long as the one before it.
    const renewed = TOKEN.replace('first', 'other');
    writeFileSync(tokenFile, `${renewed}\n`);
    utimesSync(tokenFile, 2_000_000_000, 2_000_000_000);
    clock = SLURM_SHARE_MS + 1;
    await jobs();
    expect(asked.map(({ token }) => token)).toEqual([TOKEN, renewed]);
  });

  it('is refused when its file cannot be read, until it can', async () => {
    rmSync(tokenFile);
    const jobs = slurmJobs();
    const [first, second] = await Promise.all([jobs(), jobs()]);
    expect(first.status).toBe(502);
    expect(text(first)).toBe(REFUSED);
    expect(second).toEqual(first);
    expect(asked).toEqual([]);
    expect(logs).toEqual([`Can not use slurmrestd's token file ${tokenFile}: ENOENT`]);

    writeFileSync(tokenFile, TOKEN);
    expect((await jobs()).status).toBe(200);
  });

  it('is refused when its file is empty', async () => {
    writeFileSync(tokenFile, ' \n');
    const got = await slurmJobs()();
    expect(got.status).toBe(502);
    expect(text(got)).toBe(REFUSED);
    expect(asked).toEqual([]);
    expect(logs).toEqual([`Can not use slurmrestd's token file ${tokenFile}: it is empty`]);
  });

  it.each([
    ['a control character', 'abc\u0001def'],
    ['a line feed inside', 'abc\ndef'],
    ['a character beyond Latin-1', 'abc€def'],
  ])('is refused, and not shown, with %s', async (_name, token) => {
    writeFileSync(tokenFile, token);
    const got = await slurmJobs()();
    expect(got.status).toBe(502);
    expect(text(got)).toBe(REFUSED);
    expect(asked).toEqual([]);
    expect(logs).toEqual([
      `Can not use slurmrestd's token file ${tokenFile}: it holds a character no header can carry`,
    ]);
  });
});

describe('the shared answer', () => {
  it('is one request for ten readers together, then none for 15 seconds', async () => {
    const jobs = slurmJobs();
    // The 15 seconds run from the answer, not from the request.
    answer = (_req, res) => {
      clock = 4_000;
      res.end('{"jobs":[]}');
    };
    const together = await Promise.all(Array.from({ length: 10 }, () => jobs()));
    expect(together.map(text)).toEqual(Array(10).fill('{"jobs":[]}'));
    expect(asked).toHaveLength(1);

    clock = 4_000 + 15_000;
    expect(text(await jobs())).toBe('{"jobs":[]}');
    expect(asked).toHaveLength(1);

    clock = 4_000 + 15_001;
    await jobs();
    expect(asked).toHaveLength(2);
  });

  it.each([400, 404, 422, 429, 500, 503])(
    'is passed on but not kept when it is a %i',
    async (status) => {
      answer = (_req, res) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end('{"errors":[]}');
      };
      const jobs = slurmJobs();
      for (const got of await Promise.all([jobs(), jobs()])) {
        expect(got.status).toBe(status);
        expect(got.type).toBe('application/json; charset=utf-8');
        expect(text(got)).toBe('{"errors":[]}');
      }
      expect(asked).toHaveLength(1);
      await jobs();
      expect(asked).toHaveLength(2);
      expect(logs).toEqual([]);
    }
  );

  it('does not stop for a reader who leaves', async () => {
    let give = () => {};
    const arrived = new Promise<void>((resolve) => {
      answer = (_req, res) => {
        give = () => res.end('{"jobs":[]}');
        resolve();
      };
    });
    const relay = createRelay({
      tools: { alertmanager: url, prometheus: url, loki: null, slurmrestd: null },
      slurmJobs: slurmJobs(),
      fetch,
      timeoutMs: RELAY_TIMEOUT_MS,
      log: (line) => void logs.push(line),
    });
    const leaving = new AbortController();
    const route = { tool: 'slurmrestd', path: 'jobs' } as const;
    const first = relay(route, '', leaving.signal);
    const second = relay(route, '', new AbortController().signal);
    await arrived;
    leaving.abort();
    give();
    expect(text(await second)).toBe('{"jobs":[]}');
    await first;
    expect(asked).toHaveLength(1);
    expect(logs).toEqual([]);
  });
});

describe('a failure', () => {
  /** Two readers share it with one log line, and the next one asks again. */
  async function shared(jobs: () => Promise<RelayAnswer>, status: number, what: string) {
    const [first, second] = await Promise.all([jobs(), jobs()]);
    expect(first.status).toBe(status);
    expect(first.type).toBe('application/json');
    expect(text(first)).toBe(JSON.stringify({ error: `slurmrestd ${what}` }));
    expect(second).toEqual(first);
    expect(asked).toHaveLength(1);
    expect(logs).toHaveLength(1);
    expect(logs.join()).not.toContain(TOKEN);
    expect(logs.join()).not.toContain(url);

    answer = (_req, res) => res.end('{"jobs":[]}');
    expect((await jobs()).status).toBe(200);
    expect(asked).toHaveLength(2);
  }

  it('is shared by those who wait, then forgotten', async () => {
    answer = (req) => req.socket.destroy();
    await shared(slurmJobs(), 502, 'does not answer');
    expect(logs).toEqual(['slurmrestd does not answer: UND_ERR_SOCKET']);
  });

  it.each([401, 403])('is a %i of the tool', async (status) => {
    answer = (_req, res) => {
      res.writeHead(status);
      res.end('who are you?');
    };
    await shared(slurmJobs(), 502, "refused BBUI's request");
    expect(logs).toEqual([`slurmrestd refused BBUI's request (${status})`]);
  });

  it('is a redirect, which would take the token elsewhere', async () => {
    answer = (_req, res) => {
      res.writeHead(302, { Location: `${url}/elsewhere` });
      res.end();
    };
    await shared(slurmJobs(), 502, 'gave an unexpected answer (302)');
  });

  it('is an answer that breaks off, never half of it', async () => {
    answer = (_req, res) => {
      res.writeHead(200, { 'Content-Length': 100 });
      res.write('{"jobs":[', () => res.destroy());
    };
    await shared(slurmJobs(), 502, 'does not answer');
    expect(logs).toEqual(['slurmrestd broke off its answer: UND_ERR_SOCKET']);
  });

  it('is no answer in time', async () => {
    answer = () => {};
    await shared(slurmJobs({ timeoutMs: 500 }), 504, 'took more than 30 seconds');
    expect(logs).toEqual(['slurmrestd took more than 30 seconds']);
  });

  it('is an answer that does not end in time', async () => {
    answer = (_req, res) => void res.write('{"jobs":[');
    await shared(slurmJobs({ timeoutMs: 500 }), 504, 'took more than 30 seconds');
    expect(logs).toEqual(["slurmrestd's answer was cut after 30 seconds"]);
  });

  it('is nobody there, and the log does not hold the address', async () => {
    const got = await slurmJobs({ url: `http://127.0.0.1:${await freePort()}/s3cr/et` })();
    expect(got.status).toBe(502);
    expect(text(got)).toBe('{"error":"slurmrestd does not answer"}');
    expect(logs).toEqual(['slurmrestd does not answer: ECONNREFUSED']);
  });
});

it('keeps the prefix of the address', async () => {
  await slurmJobs({ url: `${url}/slurm-api` })();
  expect(asked[0]?.url).toBe('/slurm-api/slurm/v0.0.46/jobs');
});
