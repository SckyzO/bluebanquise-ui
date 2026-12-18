import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Settings } from './settings';

export class ServeError extends Error {}

export type Running = { port: number; stop(): Promise<void> };

function explain(error: NodeJS.ErrnoException, { host, port }: Settings): ServeError {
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

/** Closes a server: its idle connections at once, the others after 5 s. */
export function closeServer(server: Server): Promise<void> {
  return new Promise((done) => {
    // A browser keeps its connection open: without this, close() would wait for it.
    const force = setTimeout(() => server.closeAllConnections(), 5000);
    force.unref();
    server.once('close', () => {
      clearTimeout(force);
      done();
    });
    server.close();
    server.closeIdleConnections();
  });
}

export async function startServer(settings: Settings, handler: RequestListener): Promise<Running> {
  const server = createServer(handler);
  try {
    await listenOn(server, settings.port, settings.host);
  } catch (error) {
    throw explain(error as NodeJS.ErrnoException, settings);
  }
  return { port: (server.address() as AddressInfo).port, stop: () => closeServer(server) };
}
