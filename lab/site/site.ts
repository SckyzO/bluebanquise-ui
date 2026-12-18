import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { StoredUser } from '../../server/auth/users';
import type { World } from '../../src/sim/world';
import { OPERATION_ROUTES } from './http/operation';
import { createPackHandler } from './http/pack';
import { SLURM_ROUTES } from './http/slurm';
import { createSlurmrestdHandler, type SlurmrestdLogin } from './http/slurmrestd';
import { SUPERVISION_ROUTES } from './http/supervision';

// The site's listeners: one port per pack, as the packs' waitress servers listen on mg1, and one
// for slurmrestd.

export type SitePorts = {
  supervision: number;
  operation: number;
  slurm: number;
  slurmrestd: number;
};

/** The packs' default ports, and slurmrestd's. */
export const SITE_PORTS: SitePorts = {
  supervision: 8091,
  operation: 8092,
  slurm: 8095,
  slurmrestd: 6820,
};

export class SiteError extends Error {}

type SiteDeps = {
  world: World;
  users(): ReadonlyMap<string, StoredUser>;
  slurmrestd: SlurmrestdLogin;
  host: string;
  ports: SitePorts;
  log(line: string): void;
  /** Called once a write or an audited refusal may have changed the world. */
  afterWrite(): void;
};

export type Site = { ports: SitePorts; stop(): Promise<void> };

function listen(handler: RequestListener, host: string, port: number): Promise<Server> {
  const server = createServer(handler);
  return new Promise((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) =>
      reject(
        new SiteError(
          error.code === 'EADDRINUSE'
            ? `port ${port} is already taken`
            : `cannot listen on ${host}:${port}: ${error.code ?? error.message}`
        )
      )
    );
    server.listen(port, host, () => {
      server.removeAllListeners('error');
      resolve(server);
    });
  });
}

/** Closes a server as S1's does: idle connections at once, the others after 5 s. */
function stopServer(server: Server): Promise<void> {
  return new Promise((done) => {
    // A client keeps its connection open: without this, close() would wait for it.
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

/**
 * Opens the site's listeners: Supervision, Operation, Slurm, then slurmrestd. A port it cannot
 * listen on closes those already open, then rejects with a SiteError.
 */
export async function startSite(deps: SiteDeps): Promise<Site> {
  const { world, users, log, afterWrite } = deps;
  const pack = { world, users, log, afterWrite };
  const handlers: Record<keyof SitePorts, RequestListener> = {
    supervision: createPackHandler({ ...pack, pack: 'supervision', routes: SUPERVISION_ROUTES }),
    operation: createPackHandler({ ...pack, pack: 'operation', routes: OPERATION_ROUTES }),
    slurm: createPackHandler({ ...pack, pack: 'slurm', routes: SLURM_ROUTES }),
    slurmrestd: createSlurmrestdHandler({ world, login: deps.slurmrestd, log }),
  };
  const open: Server[] = [];
  const ports = { ...deps.ports };
  try {
    for (const name of Object.keys(handlers) as (keyof SitePorts)[]) {
      const server = await listen(handlers[name], deps.host, deps.ports[name]);
      open.push(server);
      ports[name] = (server.address() as AddressInfo).port;
    }
  } catch (error) {
    await Promise.all(open.map(stopServer));
    throw error;
  }
  return {
    ports,
    async stop() {
      await Promise.all(open.map(stopServer));
    },
  };
}

/** Whether every listener gives an HTTP answer, whatever its status, within 2 s. */
export async function siteAnswers(host: string, ports: SitePorts): Promise<boolean> {
  const answers = Object.values(ports).map(async (port) => {
    try {
      const res = await fetch(`http://${host}:${port}/`, { signal: AbortSignal.timeout(2000) });
      await res.arrayBuffer();
      return true;
    } catch {
      // Not answering is the result this check reports, not an error to pass on.
      return false;
    }
  });
  return (await Promise.all(answers)).every(Boolean);
}
