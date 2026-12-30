// BBUI's server as the parts `server` and `worker` see it: asked with nothing in front, and its process
// read in /proc, which this container shares with BBUI's (speed.sh).
import { readdirSync, readFileSync } from 'node:fs';
import { Agent, request } from 'node:http';
import { fold } from '../../src/data/nodeset';
import type { SlurmHosts } from '../../src/data/wire';
import type { Row } from './report';
import { authorization, hostsOf, type Site } from './sites';

/** How many readers ask at the same instant. */
export const READERS = 20;
/** What the store holds when it is measured. */
export const ENTRIES = 2000;
export const CLAIMED = 300;

export type Ask = {
  method?: string;
  path: string;
  body?: string;
  headers?: Record<string, string>;
};
type Answer = { status: number; bytes: number; ms: number; etag?: string; text(): string };

const agent = new Agent({ keepAlive: true, maxSockets: READERS });

function send(base: string, ask: Ask, user = 'jdoe'): Promise<Answer> {
  const { method = 'GET', path, body, headers } = ask;
  const start = performance.now();
  return new Promise((resolve, reject) => {
    const req = request(
      `${base}${path}`,
      {
        agent,
        method,
        headers: {
          authorization: authorization(user),
          ...(body !== undefined && {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
          }),
          ...headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            bytes: chunks.reduce((sum, chunk) => sum + chunk.length, 0),
            ms: performance.now() - start,
            etag: res.headers.etag,
            text: () => Buffer.concat(chunks).toString('utf8'),
          })
        );
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}

export async function must(base: string, ask: Ask, user?: string): Promise<Answer> {
  const answer = await send(base, ask, user);
  if (answer.status >= 400) {
    throw new Error(`${ask.path}: ${answer.status} ${answer.text().slice(0, 300)}`);
  }
  return answer;
}

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** BBUI's server, the first process of the container this one shares. */
const BBUI = '/proc/1';

/** The processor time of BBUI since it started, every thread of it, ms. */
export function cpuMs(): number {
  const tasks = readdirSync(`${BBUI}/task`);
  const ns = tasks.map((task) =>
    Number(readFileSync(`${BBUI}/task/${task}/schedstat`, 'utf8').split(' ')[0])
  );
  return ns.reduce((sum, n) => sum + n, 0) / 1e6;
}

/** `VmRSS`, what BBUI holds now, or `VmHWM`, the most it has held, in MB. */
export const memoryMb = (field: 'VmRSS' | 'VmHWM') =>
  Number(new RegExp(`^${field}:\\s+(\\d+)`, 'm').exec(readFileSync(`${BBUI}/status`, 'utf8'))![1]) /
  1024;

export const row = (what: string, measure: string, unit: string, values: number[]): Row => ({
  what,
  measure,
  unit,
  values,
});

/** The nodes out of production first: a worker leaves the claims on those alone. */
async function nodesToClaim(site: Site): Promise<string[]> {
  const { text } = await must(site.url, { path: '/webui/slurm/api/hosts' });
  const { hosts } = JSON.parse(text()) as SlurmHosts;
  return hosts.flatMap(({ host, state }) => (state === 'ok' ? [] : [host])).slice(0, CLAIMED);
}

export const API = '/webui/bbui/api/v1';
export const RELAY = '/webui/bbui/relay';

/** Claims on nodes that are out, through the API as a page writes them. Gives the nodes. */
export async function claimNodes(site: Site): Promise<string[]> {
  const claimed = await nodesToClaim(site);
  for (let i = 0; i < claimed.length; i += 10) {
    const body = JSON.stringify({ hosts: fold(claimed.slice(i, i + 10)), take_over: false });
    const user = i % 20 === 0 ? 'mlefevre' : 'jdoe';
    await must(site.bbui, { method: 'PUT', path: `${API}/claims`, body }, user);
  }
  return claimed;
}

/** Notes on nodes of the cluster, one in four on a claimed one. Gives the time of each, ms. */
export async function addNotes(site: Site, claimed: readonly string[]): Promise<number[]> {
  const hosts = await hostsOf(site);
  const taken: number[] = [];
  for (let i = 0; i < ENTRIES; i++) {
    const host = i % 4 === 0 ? claimed[i % claimed.length] : hosts[(i * 7919) % hosts.length];
    const body = JSON.stringify({ hosts: host, text: `Checked, note ${i} of the measure` });
    taken.push((await must(site.bbui, { method: 'POST', path: `${API}/notes`, body })).ms);
  }
  return taken;
}
