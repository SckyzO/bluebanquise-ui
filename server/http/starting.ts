import type { RequestListener } from 'node:http';
import { createFront, readTarget } from './front';
import type { Metrics } from './metrics';

/** Live mode's handler while its database opens: alive, and not ready whatever is asked. */
export function createStartingHandler({ metrics }: { metrics: Metrics }): RequestListener {
  const front = createFront({ basePath: '/', metrics });
  return (req, res) => {
    const path = readTarget(req.url ?? '')?.path ?? '';
    if (front.status(req, res, path)) return;
    front.text(req, res, path === '/readyz' ? 'readyz' : 'other', 503, 'BBUI is starting\n');
  };
}
