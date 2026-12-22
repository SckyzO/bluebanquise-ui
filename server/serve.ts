import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Address } from './settings';

export class ServeError extends Error {}

export type Running = { port: number; stop(): Promise<void> };

function explain(error: NodeJS.ErrnoException, { host, port }: Address): ServeError {
  if (error.code === 'EADDRINUSE') {
    return new ServeError(`port ${port} is already taken on ${host} (BBUI_LISTEN)`);
  }
  if (error.code === 'EADDRNOTAVAIL') {
    return new ServeError(`${host} is not an address of this machine (BBUI_LISTEN)`);
  }
  return new ServeError(`cannot listen on ${host}:${port}: ${error.code ?? error.message}`);
}

/** Listens on `host:port`; rejects with the listen's error as Node gives it. */
export function listenOn(server: Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });
}

/** Closes a server: each connection once its answer has gone, and what is left after 5 s. */
export function closeServer(server: Server): Promise<void> {
  return new Promise((done) => {
    // A browser keeps its connection open: without this, close() would wait for it. Again and again,
    // as an answer under way leaves its connection open too when it ends.
    const idle = setInterval(() => server.closeIdleConnections(), 100);
    const force = setTimeout(() => server.closeAllConnections(), 5000);
    idle.unref();
    force.unref();
    server.once('close', () => {
      clearInterval(idle);
      clearTimeout(force);
      done();
    });
    server.close();
    server.closeIdleConnections();
  });
}

/**
 * How long a connection may stay without a byte either way. The wait for an answer counts too, so
 * this is well over the longest one: the login's wait, then a relayed read's 33 s.
 */
export const STALL_TIMEOUT_MS = 120_000;

export async function startServer(
  address: Address,
  handler: RequestListener,
  stallMs = STALL_TIMEOUT_MS
): Promise<Running> {
  const server = createServer(handler);
  // A reader who stops reading would keep the connection and the answer in memory for ever. A slow
  // one is left alone: Node looks at what is left to send when the time is up, and starts it again
  // if some of it went out. So a stalled reader is cut after one to two times this limit.
  server.timeout = stallMs;
  try {
    await listenOn(server, address.port, address.host);
  } catch (error) {
    throw explain(error as NodeJS.ErrnoException, address);
  }
  return { port: (server.address() as AddressInfo).port, stop: () => closeServer(server) };
}
