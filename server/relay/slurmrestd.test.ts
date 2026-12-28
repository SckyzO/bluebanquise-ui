import { execFileSync } from 'node:child_process';
import {
  closeSync,
  constants,
  mkdtempSync,
  openSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromSlurmrestd } from '../../src/data/normalize/slurmrestd';
import { UNKNOWN_USER_HASH, verifyPassword } from '../auth/hash';
import { send } from '../testing/http';
import { freePort } from '../testing/port';
import { createRelay, RELAY_TIMEOUT_MS, sendRelay, type RelayAnswer } from './relay';
import { createSlurmJobs, SLURM_SHARE_MS } from './slurmrestd';

// The real ones, counted.
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  return { ...real, stat: vi.fn(real.stat), readFile: vi.fn(real.readFile) };
});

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
/** The server's stop. */
let stop: AbortController;

beforeEach(async () => {
  vi.mocked(stat).mockReset();
  vi.mocked(readFile).mockReset();
  stop = new AbortController();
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
  // A test that failed may have left reads waiting on its FIFO: a writer who comes and goes ends
  // them, and the next ones in line take their threads.
  while (statSync(tokenFile, { throwIfNoEntry: false })?.isFIFO()) {
    try {
      closeSync(openSync(tokenFile, constants.O_WRONLY | constants.O_NONBLOCK));
      await new Promise((resolve) => setTimeout(resolve, 20));
    } catch {
      break; // ENXIO: nobody reads it
    }
  }
  tool.closeAllConnections();
  await new Promise((done) => tool.close(done));
  rmSync(dir, { recursive: true });
});

type More = {
  url?: string;
  timeoutMs?: number;
  tokenTimeoutMs?: number;
  fetch?: typeof globalThis.fetch;
};
function slurmJobs(more: More = {}) {
  return createSlurmJobs({
    settings: { url: more.url ?? url, version: 'v0.0.46', user: 'bbui-reader', tokenFile },
    fetch: more.fetch ?? fetch,
    now: () => clock,
    // Long enough for a loaded machine: only the tests of the delay shorten it.
    timeoutMs: more.timeoutMs ?? RELAY_TIMEOUT_MS,
    tokenTimeoutMs: more.tokenTimeoutMs ?? RELAY_TIMEOUT_MS,
    stop: stop.signal,
    log: (line) => void logs.push(line),
  });
}

/** Puts a FIFO in place of the token file: with nobody to write, opening it to read never ends. */
function fifo(): void {
  rmSync(tokenFile);
  execFileSync('mkfifo', [tokenFile]);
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

  it('is read again when only the ctime of its file moves', async () => {
    const past = new Date(1_600_000_000_000);
    utimesSync(tokenFile, past, past);
    const before = statSync(tokenFile);
    const jobs = slurmJobs();
    await jobs();
    // A kernel may stamp a file's times a few milliseconds apart at best.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const renewed = TOKEN.replace('first', 'other');
    writeFileSync(tokenFile, `${renewed}\n`);
    utimesSync(tokenFile, past, past);
    const after = statSync(tokenFile);
    expect([after.mtimeMs, after.size]).toEqual([before.mtimeMs, before.size]);
    clock = SLURM_SHARE_MS + 1;
    await jobs();
    expect(asked.map(({ token }) => token)).toEqual([TOKEN, renewed]);
  });

  it('has its file looked at once per request, and read once while nothing changes', async () => {
    const jobs = slurmJobs();
    for (const requests of [1, 2, 3]) {
      await Promise.all([jobs(), jobs()]);
      expect(asked).toHaveLength(requests);
      expect(stat).toHaveBeenCalledTimes(requests);
      clock += SLURM_SHARE_MS + 1;
    }
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  it('is refused when its file is not a regular one, which is never opened', async () => {
    fifo();
    const got = await slurmJobs()();
    expect(got.status).toBe(502);
    expect(text(got)).toBe(REFUSED);
    expect(readFile).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
    expect(logs).toEqual([
      `Can not use slurmrestd's token file ${tokenFile}: it is not a regular file`,
    ]);
  });

  it('has one read at a time: a stuck one keeps one thread, and readers are told', async () => {
    fifo();
    // A file on a mount that stopped answering: regular, and its read does not come back.
    vi.mocked(stat).mockImplementation(async () =>
      Object.assign(statSync(tokenFile, { bigint: true }), { isFile: () => true })
    );
    const jobs = slurmJobs({ tokenTimeoutMs: 50 });
    // One more than Node has threads for the files and the passwords.
    for (let request = 1; request <= 5; request += 1) {
      const got = await jobs();
      expect(got.status).toBe(502);
      expect(text(got)).toBe(REFUSED);
      expect(logs).toHaveLength(request);
    }
    expect(new Set(logs)).toEqual(
      new Set([`Can not use slurmrestd's token file ${tokenFile}: it was not read in 0.05 s`])
    );
    expect(await verifyPassword(UNKNOWN_USER_HASH, 'unknown user', () => {})).toBe(true);
    expect(stat).toHaveBeenCalledTimes(1);
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(asked).toEqual([]);

    // The read comes back: the next one is a new one.
    const writer = openSync(tokenFile, constants.O_WRONLY | constants.O_NONBLOCK);
    rmSync(tokenFile);
    writeFileSync(tokenFile, TOKEN);
    closeSync(writer);
    await vi.waitFor(async () => expect((await jobs()).status).toBe(200));
    expect(asked.map(({ token }) => token)).toEqual([TOKEN]);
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

/** The fields the pages read, as slurmrestd writes them. */
const PAGE_JOB = {
  account: 'ai-lab',
  cpus: { set: true, infinite: false, number: 96 },
  job_id: 48107,
  job_state: ['RUNNING'],
  name: 'train_llm',
  nodes: 'g042',
  partition: 'gpu',
  start_time: { set: true, infinite: false, number: 1_794_727_590 },
  state_reason: 'None',
  submit_time: { set: true, infinite: false, number: 1_794_727_500 },
  user_name: 'cnguyen',
};
const SECRET = '/home/cnguyen/secret';
/** A job as slurmrestd gives it, with more than the pages read. */
const job = (more: object = {}) => ({
  ...PAGE_JOB,
  command: `${SECRET}/run.sh --key=abc`,
  current_working_directory: SECRET,
  time_limit: { set: true, infinite: false, number: 2880 },
  ...more,
});
const answerJson = (body: unknown) => {
  answer = (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
};
const jobsIn = (got: RelayAnswer) => (JSON.parse(text(got)) as { jobs: unknown[] }).jobs;

describe('the jobs', () => {
  it('keep the fields the pages read, and nothing else', async () => {
    answerJson({ jobs: [job()], errors: [], warnings: [{ description: SECRET }], meta: {} });
    const got = await slurmJobs()();
    expect(got.status).toBe(200);
    expect(JSON.parse(text(got))).toEqual({ jobs: [PAGE_JOB] });
    expect(logs).toEqual([]);
  });

  it('are the running and pending ones, in their order', async () => {
    const states = [
      ['RUNNING'],
      ['COMPLETED'],
      ['PENDING'],
      ['COMPLETED', 'COMPLETING'],
      ['PENDING', 'REQUEUED'],
    ];
    answerJson({ jobs: states.map((job_state) => job({ job_state })) });
    expect(jobsIn(await slurmJobs()())).toEqual(
      [['RUNNING'], ['PENDING'], ['PENDING', 'REQUEUED']].map((job_state) => ({
        ...PAGE_JOB,
        job_state,
      }))
    );
  });

  it('read as unset where slurmrestd leaves a field out or null', async () => {
    const { job_id, job_state } = PAGE_JOB;
    answerJson({ jobs: [{ job_id, job_state }, job({ account: null, cpus: null })] });
    const got = await slurmJobs()();
    expect(got.status).toBe(200);
    const { running } = fromSlurmrestd(JSON.parse(text(got)));
    const unset = { name: '', user: '', account: '', partition: '', nodes: '', reason: '' };
    expect(running[0]).toEqual({ id: job_id, ...unset, cpus: null, start: null, submit: null });
    expect(running[1]).toMatchObject({ name: 'train_llm', account: '', cpus: null });
  });

  it('have their numbers without what else slurmrestd puts beside them', async () => {
    const more = { path: SECRET };
    const { cpus, start_time, submit_time } = PAGE_JOB;
    answerJson({
      jobs: [
        job({
          cpus: { ...cpus, ...more },
          start_time: { ...start_time, ...more },
          submit_time: { ...submit_time, ...more },
        }),
      ],
    });
    expect(jobsIn(await slurmJobs()())).toEqual([PAGE_JOB]);
  });

  it("reach the reader with headers of the new body, not slurmrestd's", async () => {
    const whole = gzipSync(JSON.stringify({ jobs: [job({ name: 'été' })] }));
    answer = (_req, res) => {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=latin1',
        'Content-Encoding': 'gzip',
        'Content-Length': whole.length,
        ETag: '"whole"',
        'Last-Modified': 'Mon, 28 Dec 2026 10:00:00 GMT',
      });
      res.end(whole);
    };
    const jobs = slurmJobs();
    const front = createServer((_req, res) => {
      void jobs().then((got) => sendRelay(res, got, (line) => void logs.push(line)));
    });
    await new Promise<void>((ready) => front.listen(0, '127.0.0.1', ready));
    try {
      const { headers, body } = await send(front, '/');
      expect(JSON.parse(String(body))).toEqual({ jobs: [{ ...PAGE_JOB, name: 'été' }] });
      expect(headers['content-type']).toBe('application/json');
      expect(headers['content-length']).toBe(String(body.length));
      for (const name of ['content-encoding', 'etag', 'last-modified']) {
        expect(headers).not.toHaveProperty(name);
      }
    } finally {
      front.closeAllConnections();
      front.close();
    }
  });
});

describe('an answer that comes in pieces', () => {
  // One quote alone: two would leave the brackets in a text even for a reader who ignores escapes.
  const NAME = '\\ a" é€😀 }]{[ \\';
  const more = { name: NAME, job_resources: [[1, [{}]], { nodes: [{ cores: ['}'] }] }] };
  const states = [['RUNNING'], ['COMPLETED'], ['PENDING']];
  const beside = { meta: { slurm: { version: [{ major: '26' }] } }, warnings: [[SECRET], {}] };
  const whole = (errors: unknown) =>
    Buffer.from(
      JSON.stringify({
        ...beside,
        errors,
        jobs: states.map((job_state) => job({ ...more, job_state })),
        last_update: { set: true },
      })
    );
  const good = whole([]);

  /** What the reader gets of these pieces. */
  async function read(...pieces: Uint8Array[]) {
    const body = ReadableStream.from(pieces);
    const got = await slurmJobs({ fetch: () => Promise.resolve(new Response(body)) })();
    return got.status === 200 ? jobsIn(got) : got.status;
  }
  const kept = [['RUNNING'], ['PENDING']].map((job_state) => ({
    ...PAGE_JOB,
    name: NAME,
    job_state,
  }));
  const bytesOf = (bytes: Buffer) => Array.from(bytes, (_, at) => bytes.subarray(at, at + 1));

  it('is the same wherever it is cut', async () => {
    for (let at = 0; at <= good.length; at++) {
      expect(await read(good.subarray(0, at), good.subarray(at)), `cut at ${at}`).toEqual(kept);
    }
    expect(await read(...bytesOf(good))).toEqual(kept);
    expect(logs).toEqual([]);
  });

  it.each([
    ['a list', [{ error: '{' }]],
    ['an object', { error: { a: 1 } }],
  ])('has its errors seen in %s wherever it is cut', async (_name, errors) => {
    const bad = whole(errors);
    for (let at = 0; at <= bad.length; at++) {
      expect(await read(bad.subarray(0, at), bad.subarray(at)), `cut at ${at}`).toBe(500);
    }
    expect(await read(...bytesOf(bad))).toBe(500);
    expect(new Set(logs)).toEqual(
      new Set(['slurmrestd gave an answer BBUI cannot read: its errors are not empty'])
    );
  });

  it('is refused when it stops anywhere before its end', async () => {
    for (let at = 0; at < good.length; at++) {
      expect(await read(good.subarray(0, at)), `stops at ${at}`).toBe(500);
    }
  });

  it.each(['{}', ']', '}', '"', 'null', '{"jobs":[]}'])(
    'is refused with %s after its end',
    async (after) => {
      expect(await read(good, Buffer.from(after))).toBe(500);
    }
  );

  it('is refused with a piece of a character after its end', async () => {
    expect(await read(good, Buffer.from('é').subarray(0, 1))).toBe(500);
  });

  it('is refused as soon as a job is no JSON, and the rest is not awaited', async () => {
    const left = new Promise<void>((resolve) => {
      answer = (_req, res) => {
        res.once('close', resolve);
        res.write('{"jobs":[{"job_id":x}');
      };
    });
    const got = await slurmJobs()();
    expect(text(got)).toBe('{"error":"slurmrestd gave an answer BBUI cannot read"}');
    expect(logs).toEqual(['slurmrestd gave an answer BBUI cannot read: SyntaxError']);
    await left;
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
    // One cut as well: they have the same bytes, not equal ones.
    expect(new Set(together.map(({ body }) => body)).size).toBe(1);
    expect(asked).toHaveLength(1);

    clock = 4_000 + 15_000;
    expect(text(await jobs())).toBe('{"jobs":[]}');
    expect(asked).toHaveLength(1);

    clock = 4_000 + 15_001;
    await jobs();
    expect(asked).toHaveLength(2);
  });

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
    const route = { tool: 'slurmrestd', path: 'jobs', reader: 'operator' } as const;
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
  /** Two readers share it, with one log line. */
  async function together(jobs: () => Promise<RelayAnswer>, status: number, what: string) {
    const [first, second] = await Promise.all([jobs(), jobs()]);
    expect(first.status).toBe(status);
    expect(first.type).toBe('application/json');
    expect(text(first)).toBe(JSON.stringify({ error: `slurmrestd ${what}` }));
    expect(second).toEqual(first);
    expect(asked).toHaveLength(1);
    expect(logs).toHaveLength(1);
    expect(logs.join()).not.toContain(TOKEN);
    expect(logs.join()).not.toContain(url);
  }

  /** The next reader asks again. */
  async function shared(jobs: () => Promise<RelayAnswer>, status: number, what: string) {
    await together(jobs, status, what);

    answer = (_req, res) => res.end('{"jobs":[]}');
    expect((await jobs()).status).toBe(200);
    expect(asked).toHaveLength(2);
  }

  /** As a good answer, it serves every reader for 15 seconds: it costs a whole one. */
  async function unreadable() {
    const jobs = slurmJobs();
    await together(jobs, 500, 'gave an answer BBUI cannot read');
    clock = SLURM_SHARE_MS;
    expect((await jobs()).status).toBe(500);
    expect(asked).toHaveLength(1);
    expect(logs).toHaveLength(1);

    answer = (_req, res) => res.end('{"jobs":[]}');
    clock = SLURM_SHARE_MS + 1;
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

  // slurmrestd can fail while it writes the jobs, and sends those it has with the error.
  it.each([400, 404, 422, 429, 500, 503])(
    'is a %i of slurmrestd, and nothing of its body shows',
    async (status) => {
      const body = JSON.stringify({ jobs: [job()], errors: [{ error: SECRET }] });
      answer = (_req, res) => void res.writeHead(status).end(body);
      await shared(slurmJobs(), status, `gave an unexpected answer (${status})`);
      expect(logs).toEqual([`slurmrestd gave an unexpected answer (${status})`]);
    }
  );

  it('is an error whose body does not end, which is not read', async () => {
    const left = new Promise<void>((resolve) => {
      answer = (_req, res) => {
        res.once('close', resolve);
        res.writeHead(500).write('{"jobs":[');
      };
    });
    const got = await slurmJobs()();
    expect(got.status).toBe(500);
    await left;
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

  const without = (field: string) =>
    Object.fromEntries(Object.entries(job()).filter(([name]) => name !== field));
  it.each<[string, string, unknown]>([
    ['is not JSON', 'SyntaxError', undefined],
    ['is not an object', 'it is not an object', null],
    ['has no jobs', 'it has no list of jobs', { last_update: SECRET }],
    ['has errors', 'its errors are not empty', { jobs: [job()], errors: [{ error: SECRET }] }],
    ['has odd errors', 'its errors are not empty', { jobs: [job()], errors: { error: SECRET } }],
    ['has a job that is null', 'a job is not an object', { jobs: [job(), null] }],
    ['has a job that is a list', 'a job is not an object', { jobs: [[SECRET], job()] }],
    ['has a job with no state', 'job_state of a job', { jobs: [without('job_state')] }],
    ['has a job of an empty state', 'job_state of a job', { jobs: [job({ job_state: [] })] }],
    ['has an odd state', 'job_state of a job', { jobs: [job({ job_state: [{ a: SECRET }] })] }],
    // A text has an `includes` as well.
    ['has a state in text', 'job_state of a job', { jobs: [job({ job_state: 'RUNNING' })] }],
    ['has a job with no number', 'job_id of a job', { jobs: [without('job_id')] }],
    ['has a name that is no text', 'name of a job', { jobs: [job({ name: { a: SECRET } })] }],
    ['has CPUs that are a number', 'cpus of a job', { jobs: [job({ cpus: 96 })] }],
    ['has CPUs that are a list', 'cpus of a job', { jobs: [job({ cpus: [] })] }],
    [
      'has a time in text',
      'start_time of a job',
      { jobs: [job({ start_time: { set: true, number: SECRET } })] },
    ],
    ['has an odd mark', 'cpus of a job', { jobs: [job({ cpus: { set: SECRET, number: 1 } })] }],
    ['has an odd limit', 'cpus of a job', { jobs: [job({ cpus: { infinite: { a: SECRET } } })] }],
  ])('is an answer that %s, and nothing of it shows', async (_name, why, body) => {
    answer = (_req, res) => res.end(body === undefined ? SECRET : JSON.stringify(body));
    await unreadable();
    expect(logs).toEqual([`slurmrestd gave an answer BBUI cannot read: ${why}`]);
  });

  it('is an answer with no body', async () => {
    answer = (_req, res) => void res.writeHead(204).end();
    await unreadable();
  });

  it('is no answer in time', async () => {
    answer = () => {};
    await shared(slurmJobs({ timeoutMs: 2000 }), 504, 'took more than 30 seconds');
    expect(logs).toEqual(['slurmrestd took more than 30 seconds']);
  });

  it('is an answer that does not end in time', async () => {
    answer = (_req, res) => void res.write('{"jobs":[');
    await shared(slurmJobs({ timeoutMs: 2000 }), 504, 'took more than 30 seconds');
    expect(logs).toEqual(["slurmrestd's answer was cut after 30 seconds"]);
  });

  it('is the stop of the server while the tool is silent, with no log line', async () => {
    const left = new Promise<void>((resolve) => {
      answer = (_req, res) => {
        res.once('close', resolve);
        stop.abort();
      };
    });
    const got = await slurmJobs()();
    await left;
    expect(got.status).toBe(502);
    expect(text(got)).toBe('{"error":"slurmrestd does not answer"}');
    expect(logs).toEqual([]);
  });

  it('is the stop of the server in the middle of an answer, with no log line', async () => {
    answer = (_req, res) => void res.write('{"jobs":[');
    let begun = () => {};
    const headers = new Promise<void>((resolve) => (begun = resolve));
    const asking = slurmJobs({
      fetch: async (...request) => {
        const response = await fetch(...request);
        // Once the body is being read.
        setImmediate(begun);
        return response;
      },
    })();
    await headers;
    stop.abort();
    const got = await asking;
    expect(got.status).toBe(502);
    expect(text(got)).toBe('{"error":"slurmrestd does not answer"}');
    expect(logs).toEqual([]);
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
