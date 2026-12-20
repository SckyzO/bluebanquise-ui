import { request, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

export type RawResponse = { status: number; headers: IncomingHttpHeaders; body: Buffer };

// A request that does not decompress, so tests see the bytes the server sent.
export function send(
  server: Server,
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {}
): Promise<RawResponse> {
  const { port } = server.address() as AddressInfo;
  // Node sends a DELETE body with no length: the server would read it as the next request.
  const headers = { ...options.headers };
  if (options.body !== undefined) {
    headers['Content-Length'] ??= `${Buffer.byteLength(options.body)}`;
  }
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          })
        );
      }
    );
    req.on('error', reject);
    req.end(options.body);
  });
}
