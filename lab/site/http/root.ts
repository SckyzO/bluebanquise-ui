import type { ServerResponse } from 'node:http';
import { send } from './body';
import type { Pack } from './pack';
import { PAGE_HEADERS } from './page-headers';
import type { Route } from './router';

// The page at a pack's root. The real pack serves its web page there; the lab plays its API only,
// so this page says so and gives addresses to open. Its links are relative to the root, and its
// look is the control page's stylesheet, which Apache serves beside the packs.

const PACKS: Readonly<Record<Pack, { name: string; plays: string }>> = {
  cluster: {
    name: 'Cluster',
    plays: 'the hosts of the inventory, with their groups and network interfaces',
  },
  supervision: {
    name: 'Supervision',
    plays: 'the state, probes and events of each host, probe now, acknowledge and maintenance',
  },
  operation: {
    name: 'Operation',
    plays: 'the console of each host, power and boot actions, and their jobs',
  },
  slurm: {
    name: 'Slurm',
    plays: 'the state of the nodes, drain and resume, and their jobs',
  },
};

/** The reads with no parameter in their path: the ones a browser can open as they are. */
function addresses(routes: readonly Route[]): string {
  return routes
    .filter((route) => route.method === 'GET' && !route.path.includes(':'))
    .map(({ path, level }) => {
      const note = level === 'viewer' ? '' : ` <span class="dim">(${level} login)</span>`;
      return `        <li><a href="${path}">${path}</a>${note}</li>`;
    })
    .join('\n');
}

export function sendRoot(res: ServerResponse, pack: Pack, routes: readonly Route[]): void {
  const { name, plays } = PACKS[pack];
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${name} API, BlueBanquise lab</title>
    <link rel="stylesheet" href="/lab/control.css" />
  </head>
  <body>
    <main>
      <h1>${name} API</h1>
      <div>The lab plays this pack's API on a simulated cluster: ${plays}.</div>
      <div>It does not have the pack's web pages.</div>
      <div>Addresses to try, each one answering in JSON:</div>
      <ul>
${addresses(routes)}
      </ul>
      <div><a href="/lab/">Back to the control page</a></div>
    </main>
  </body>
</html>
`;
  send(res, 200, { ...PAGE_HEADERS, 'Content-Type': 'text/html; charset=utf-8' }, html);
}
