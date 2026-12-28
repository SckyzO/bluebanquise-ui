import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { StoredUser } from '../../server/auth/users';
import { oneLine } from '../../server/oneLine';
import { closeServer, listenOn } from '../../server/serve';
import type { World } from '../../src/sim/world';
import { createExporterHandler } from './http/exporters';
import { FEDERATOR_ROUTES } from './http/federator';
import { OPERATION_ROUTES } from './http/operation';
import { createPackHandler } from './http/pack';
import { SLURM_ROUTES } from './http/slurm';
import { createSlurmrestdHandler, type SlurmrestdLogin } from './http/slurmrestd';
import { supervisionRoutes } from './http/supervision';
import type { Proposed } from './proposed';

// The site's listeners: one port per pack, as the packs' waitress servers listen on mg1, one for
// slurmrestd, one per kind of exporter, and the control API's.

export type SitePorts = {
  federator: number;
  supervision: number;
  operation: number;
  slurm: number;
  slurmrestd: number;
  node: number;
  dcgm: number;
  ipmi: number;
  slurmExporter: number;
  supervisionExporter: number;
  /** The lab's control API. */
  control: number;
};

/** The packs' default ports, slurmrestd's, the exporters' and the control API's. */
export const SITE_PORTS: SitePorts = {
  federator: 8090,
  supervision: 8091,
  operation: 8092,
  slurm: 8095,
  slurmrestd: 6820,
  node: 9100,
  dcgm: 9400,
  ipmi: 9290,
  slurmExporter: 9341,
  supervisionExporter: 9810,
  control: 8081,
};

export class SiteError extends Error {}

type SiteDeps = {
  world(): World;
  users(): ReadonlyMap<string, StoredUser>;
  slurmrestd: SlurmrestdLogin;
  proposed: Proposed;
  /** The control API's handler: the site only gives it its port. */
  control: RequestListener;
  host: string;
  ports: SitePorts;
  log(line: string): void;
  /** Prints a line of the packs' journal as it is, on stdout. */
  print(line: string): void;
  /** Called once a write or an audited refusal may have changed the world. */
  afterWrite(): void;
};

export type Site = { ports: SitePorts; stop(): Promise<void> };

/**
 * A server for `handler`, listening on `host:port`. Once it listens, an error of the server (it
 * cannot accept a connection…) is one log line: unheard, it would end the process.
 */
async function listen(
  handler: RequestListener,
  host: string,
  port: number,
  log: (line: string) => void
): Promise<Server> {
  const server = createServer(handler);
  try {
    await listenOn(server, port, host);
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    throw new SiteError(
      code === 'EADDRINUSE'
        ? `port ${port} is already taken`
        : `cannot listen on ${host}:${port}: ${code ?? message}`
    );
  }
  const bound = (server.address() as AddressInfo).port;
  server.on('error', (error) => log(`the listener on port ${bound} failed: ${oneLine(error)}`));
  return server;
}

/**
 * Opens the site's listeners: the federator, Supervision, Operation, Slurm, slurmrestd, the
 * exporters, then the control API. A port it cannot listen on closes those already open, then
 * rejects with a SiteError.
 */
export async function startSite(deps: SiteDeps): Promise<Site> {
  const { world, users, proposed, log, print, afterWrite } = deps;
  const pack = { world, users, log, print, afterWrite };
  const exporter = { world, proposed, log };
  const federatorRoutes = FEDERATOR_ROUTES(proposed);
  const handlers: Record<keyof SitePorts, RequestListener> = {
    federator: createPackHandler({ ...pack, pack: 'cluster', routes: () => federatorRoutes }),
    supervision: createPackHandler({
      ...pack,
      pack: 'supervision',
      routes: () => supervisionRoutes(proposed),
    }),
    operation: createPackHandler({ ...pack, pack: 'operation', routes: () => OPERATION_ROUTES }),
    slurm: createPackHandler({ ...pack, pack: 'slurm', routes: () => SLURM_ROUTES }),
    slurmrestd: createSlurmrestdHandler({ world, login: deps.slurmrestd, log }),
    node: createExporterHandler('node', exporter),
    dcgm: createExporterHandler('dcgm', exporter),
    ipmi: createExporterHandler('ipmi', exporter),
    slurmExporter: createExporterHandler('slurm', exporter),
    supervisionExporter: createExporterHandler('supervision', exporter),
    control: deps.control,
  };
  const open: Server[] = [];
  const ports = { ...deps.ports };
  try {
    for (const name of Object.keys(handlers) as (keyof SitePorts)[]) {
      const server = await listen(handlers[name], deps.host, deps.ports[name], log);
      open.push(server);
      ports[name] = (server.address() as AddressInfo).port;
    }
  } catch (error) {
    await Promise.all(open.map(closeServer));
    throw error;
  }
  return {
    ports,
    async stop() {
      await Promise.all(open.map(closeServer));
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
