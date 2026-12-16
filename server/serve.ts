import { createServer, type RequestListener } from 'node:http';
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

export function startServer(settings: Settings, handler: RequestListener): Promise<Running> {
  const server = createServer(handler);
  return new Promise((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) => reject(explain(error, settings)));
    server.listen(settings.port, settings.host, () => {
      server.removeAllListeners('error');
      resolve({
        port: (server.address() as AddressInfo).port,
        stop() {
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
        },
      });
    });
  });
}
