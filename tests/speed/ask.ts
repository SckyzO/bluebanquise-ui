// Requests to BBUI's server with nothing in front of it, or to the stand-in, from this process.
import { Agent, request } from 'node:http';
import { authorization } from './sites';

export const API = '/webui/bbui/api/v1';
export const RELAY = '/webui/bbui/relay';

/** How many readers ask at the same instant. */
export const READERS = 20;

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
