// The site that `make measure-speed` puts BBUI in front of: one process that plays the packs, the
// federator, Alertmanager, Prometheus, Loki and slurmrestd on a world of the simulator, and the Apache
// in front of them and of BBUI. It answers from memory, so that the time measured is BBUI's.
//
// Its time is the machine's, plus what it was told to skip: the runner moves the clock of the page by
// as much (browser.spec.ts), and the `Date` of each answer is this time, which the page follows. BBUI's
// server keeps the machine's own time. The world stands still between two calls of /speed/advance:
// every read between them finds its answer made.
import { Agent, createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { pipeline } from 'node:stream';
import { createGzip } from 'node:zlib';
import type { Reply } from '../../lab/site/http/router';
import { catchUp, TICK_MS } from '../../src/sim/drive';
import type { ClusterSize } from '../../src/sim/site';
import { createWorld, DEFAULT_SEED } from '../../src/sim/world';
import { packAnswer, toolAnswer } from './answers';

const PORT = 8000;
const BBUI = new URL(process.env.SPEED_BBUI ?? 'http://bbui:8080');
const SIZES: Record<string, ClusterSize> = { '488': 'medium', '10000': 'large' };
const size = SIZES[process.env.SPEED_SIZE ?? ''];
if (size === undefined) throw new Error('SPEED_SIZE must be 488 or 10000');

let skipped = 0;
const now = () => Date.now() + skipped;

const world = createWorld(now(), DEFAULT_SEED, size);
let lastTick = world.now;

/** The answers of the world as it stands, by the whole address: `pack` or `tool`, path and query. */
const kept = new Map<string, { status: number; body: Buffer }>();
/** Those asked for at the last step, made again before the next one is announced. */
const steady = new Set<string>();

/** Requests and bytes, by who was asked: `pack slurm`, `tool prometheus`, `bbui store`... */
const counts = new Map<string, { requests: number; bytes: number }>();
/** What was asked and could not be answered: the run is worth nothing. */
const unknown = new Set<string>();

function count(name: string, bytes: number) {
  const so = counts.get(name) ?? { requests: 0, bytes: 0 };
  counts.set(name, { requests: so.requests + 1, bytes: so.bytes + bytes });
}

function make(address: string): Reply | null {
  const { pathname, searchParams } = new URL(address, 'http://site');
  const [, kind, name, path] = /^\/(webui|tools)\/([^/]+)\/(.*)$/.exec(pathname)!;
  return kind === 'webui'
    ? packAnswer(world, name, path, searchParams)
    : toolAnswer(world, name, path, searchParams);
}

function answerOf(address: string) {
  const known = kept.get(address);
  if (known !== undefined) return known;
  const reply = make(address);
  if (reply === null) return null;
  const answer = { status: reply.status, body: Buffer.from(JSON.stringify(reply.body)) };
  kept.set(address, answer);
  return answer;
}

function play(address: string, res: ServerResponse) {
  const [, kind, name] = address.split('/');
  const answer = answerOf(address);
  if (answer === null) {
    unknown.add(address);
    res.writeHead(404).end();
    return;
  }
  // A question with a time in it is never asked again as it is.
  if (!address.includes('?') || address.includes('exclude_alerts')) steady.add(address);
  count(`${kind === 'webui' ? 'pack' : 'tool'} ${name}`, answer.body.length);
  res.writeHead(answer.status, {
    'Content-Type': 'application/json',
    'Content-Length': answer.body.length,
    Date: new Date(now()).toUTCString(),
  });
  res.end(answer.body);
}

const agent = new Agent({ keepAlive: true });

/** What a request to BBUI asks for: `relay prometheus`, `store board`, or its own files. */
function askedOf(path: string): string {
  const [, relay] = /^\/webui\/bbui\/relay\/([^/]+)\//.exec(path) ?? [];
  if (relay !== undefined) return `relay ${relay}`;
  return path.startsWith('/webui/bbui/api/') ? 'store' : 'files';
}

/** As Apache does (wiki/install/start.md): the relay's JSON compressed, the rest as it comes. */
function forward(req: IncomingMessage, res: ServerResponse) {
  const path = req.url ?? '/';
  const asked = askedOf(path);
  const out = request(
    {
      host: BBUI.hostname,
      port: BBUI.port,
      agent,
      method: req.method,
      path,
      headers: { ...req.headers, 'x-forwarded-for': req.socket.remoteAddress ?? '' },
    },
    (from) => {
      const headers = { ...from.headers, date: new Date(now()).toUTCString() };
      let bytes = 0;
      from.on('data', (chunk: Buffer) => (bytes += chunk.length));
      from.on('end', () => count(`bbui ${asked}`, bytes));
      const isJson = from.headers['content-type']?.startsWith('application/json') === true;
      const zips = asked.startsWith('relay ') && isJson && !from.headers['content-encoding'];
      if (zips && /\bgzip\b/.test(String(req.headers['accept-encoding']))) {
        delete headers['content-length'];
        res.writeHead(from.statusCode ?? 502, { ...headers, 'content-encoding': 'gzip' });
        pipeline(from, createGzip(), res, () => {});
      } else {
        res.writeHead(from.statusCode ?? 502, headers);
        pipeline(from, res, () => {});
      }
    }
  );
  out.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
  res.on('close', () => out.destroy());
  pipeline(req, out, () => {});
}

/**
 * Skips `ms` and plays the world up to there, a tick a second. The answers that every page reads
 * again are made before it returns: no reader waits for them.
 */
function advanceBy(ms: number) {
  skipped += ms;
  const to = now();
  while (to - lastTick >= TICK_MS) {
    // A gap of more than a minute would be jumped over: played a minute at a time.
    lastTick = catchUp(world, lastTick, Math.min(to, lastTick + 60 * TICK_MS));
  }
  kept.clear();
  for (const address of steady) answerOf(address);
}

function control(req: IncomingMessage, res: ServerResponse) {
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://site');
  const json = (body: unknown) =>
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (pathname === '/speed/advance') {
    advanceBy(Number(searchParams.get('ms') ?? 0));
    json({ now: world.now });
  } else if (pathname === '/speed/counts') {
    json({ counts: Object.fromEntries(counts), unknown: [...unknown] });
    if (searchParams.has('reset')) counts.clear();
  } else if (pathname === '/speed/hosts') {
    json(world.hosts.map(({ inv }) => inv.name));
  } else res.writeHead(404).end();
}

createServer((req, res) => {
  const url = req.url ?? '/';
  if (url.startsWith('/webui/bbui/')) forward(req, res);
  else if (/^\/(?:webui|tools)\/[^/]+\/./.test(url)) play(url, res);
  else control(req, res);
}).listen(PORT, () => process.stderr.write(`site: ${world.hosts.length} hosts on ${PORT}\n`));
