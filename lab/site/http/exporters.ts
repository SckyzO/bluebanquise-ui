import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { oneLine } from '../../../server/oneLine';
import { GROUPS } from '../../../src/sim/inventory';
import {
  dcgmMetrics,
  ipmiMetrics,
  nodeExporterMetrics,
  slurmExporterMetrics,
  supervisionExporterMetrics,
  TEXT_FORMAT,
} from '../../../src/sim/serialize/exporters';
import type { World } from '../../../src/sim/world';
import type { Proposed } from '../proposed';

// The exporters of the site, as Prometheus scrapes them: one listener per kind. node_exporter and
// dcgm-exporter run on each host, so the host is told by the Host header, as a scrape of
// `c001:9100` sends it; ipmi_exporter takes the BMC as a `target` parameter. A host that does not
// answer gets no response at all: the connection is cut, and Prometheus sees `up` at 0. Whatever
// throws is a 500 and one log line.

export type ExporterKind = 'node' | 'dcgm' | 'ipmi' | 'slurm' | 'supervision';

export type ExporterDeps = {
  /** The world, read once by each request as it starts: a reset may renew it between two. */
  world(): World;
  /** Read by each request too: Supervision's exporter answers as today's pack without them. */
  proposed: Proposed;
  log(line: string): void;
};

const TEXT_TYPE = { 'Content-Type': 'text/plain; charset=utf-8' };
const MODULES = new Set(GROUPS.map((g) => g.hw));

function send(
  res: ServerResponse,
  status: number,
  headers: Readonly<Record<string, string>>,
  body: string
): void {
  res.writeHead(status, { ...headers, 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

const text = (res: ServerResponse, status: number, body: string): void =>
  send(res, status, TEXT_TYPE, body);

/** The host of a request: the Host header without its port, in lower case. */
function hostOf(req: IncomingMessage): string {
  const header = req.headers.host ?? '';
  const cut = header.lastIndexOf(':');
  // An IPv6 literal ends in `]`: a colon before it is not a port's.
  const name = cut > header.lastIndexOf(']') ? header.slice(0, cut) : header;
  return name.toLowerCase();
}

function answer(
  kind: ExporterKind,
  req: IncomingMessage,
  res: ServerResponse,
  w: World,
  proposed: boolean
): void {
  if (req.method !== 'GET') {
    send(res, 405, { ...TEXT_TYPE, Allow: 'GET' }, 'Method not allowed\n');
    return;
  }
  const url = new URL(req.url ?? '/', 'http://exporter');
  if (url.pathname !== (kind === 'ipmi' ? '/ipmi' : '/metrics')) {
    text(res, 404, 'Not found\n');
    return;
  }
  let body: string | null;
  if (kind === 'node' || kind === 'dcgm') {
    const name = hostOf(req);
    const known = w.byName.get(name);
    if (known === undefined || (kind === 'dcgm' && known.group.gpus === 0)) {
      text(res, 404, `unknown host ${name}\n`);
      return;
    }
    body = kind === 'node' ? nodeExporterMetrics(w, name) : dcgmMetrics(w, name);
    if (body === null) {
      // Nothing is written: Prometheus gets no response.
      req.socket.destroy();
      return;
    }
  } else if (kind === 'ipmi') {
    const module = url.searchParams.get('module') ?? '';
    if (!MODULES.has(module)) {
      text(res, 400, `unknown module "${module}"\n`);
      return;
    }
    const target = url.searchParams.get('target') ?? '';
    if (target === '') {
      text(res, 400, 'target is needed\n');
      return;
    }
    body = ipmiMetrics(w, target);
  } else {
    body = kind === 'slurm' ? slurmExporterMetrics(w) : supervisionExporterMetrics(w, proposed);
  }
  send(res, 200, { 'Content-Type': TEXT_FORMAT }, body);
}

export function createExporterHandler(kind: ExporterKind, deps: ExporterDeps): RequestListener {
  return (req, res) => {
    try {
      answer(kind, req, res, deps.world(), deps.proposed.on());
    } catch (error) {
      // A throw in a request listener ends the process.
      if (!res.headersSent) text(res, 500, 'Internal error\n');
      deps.log(
        `${req.method ?? ''} ${req.url ?? ''} on the ${kind} exporter failed: ${oneLine(error)}`
      );
    }
  };
}
