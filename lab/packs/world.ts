// The lab's world, moved to a situation: its control API, its power API, and the exporters of its
// nodes, which say when a change has taken effect.
import { request } from 'node:http';
import { text } from 'node:stream/consumers';
import { until, type Client } from './client.ts';

const CONTROL = 'http://site:8081/lab/api/';
const POWER = 'http://apache/webui/operation/api/power';
const NODE_EXPORTER = 9100;
const DCGM_EXPORTER = 9400;
const CHANGE_MS = 60_000;

async function post(url: string, body: unknown, status: number, login?: string): Promise<void> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (login !== undefined) {
    headers.Authorization = `Basic ${Buffer.from(login).toString('base64')}`;
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const answer = await res.text();
  if (res.status !== status) throw new Error(`POST ${url}: ${res.status}: ${answer}`);
}

/** The metrics of a node, null when it does not answer: the site cuts the connection. */
export function metrics(
  port: number,
  host: string,
  site = 'site',
  timeout = 20_000
): Promise<string | null> {
  return new Promise((done, fail) => {
    // fetch does not let the Host header be set.
    const req = request(
      {
        host: site,
        port,
        path: '/metrics',
        headers: { Host: host },
        signal: AbortSignal.timeout(timeout),
      },
      (res) => {
        text(res).then(done, fail);
      }
    );
    req.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNRESET') done(null);
      else fail(error);
    });
    req.end();
  });
}

/** A new world. Its events are numbered from 1 again, so the client's marks go. */
export async function reset(c: Client): Promise<void> {
  await post(`${CONTROL}reset`, {}, 200);
  c.rememberEvents();
}

/** Selects the scenario, before its first step. */
export const select = (id: 'gpu'): Promise<void> => post(`${CONTROL}scenario`, { id }, 200);

export const nextStep = (): Promise<void> => post(`${CONTROL}scenario/next`, {}, 200);

/** Switches a node on or off through its BMC, and waits until it has started or stopped. */
export async function power(host: string, to: 'on' | 'off'): Promise<void> {
  await post(POWER, { action: to, hosts: host }, 202, 'jdoe:jdoe-lab');
  await until(
    `${host} to be ${to}`,
    async () => ((await metrics(NODE_EXPORTER, host)) !== null) === (to === 'on'),
    CHANGE_MS
  );
}

/** Waits until a GPU is hotter than `celsius`. */
export async function gpuAbove(host: string, gpu: number, celsius: number): Promise<void> {
  const series = new RegExp(
    `^DCGM_FI_DEV_GPU_TEMP_CELSIUS\\{[^}]*gpu="${gpu}"[^}]*\\} (\\S+)`,
    'm'
  );
  await until(
    `GPU ${gpu} of ${host} above ${celsius} °C`,
    async () => {
      const found = series.exec((await metrics(DCGM_EXPORTER, host)) ?? '');
      return found !== null && Number(found[1]) > celsius;
    },
    CHANGE_MS
  );
}
