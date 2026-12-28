// The AUDIT lines of the pack APIs, as Loki streams.
import type { LokiQueryResponse } from '../../data/wire';
import type { World } from '../world';

// One stream per pack API: the packs run on the management node.
export function audit(w: World): LokiQueryResponse {
  const result: LokiQueryResponse['data']['result'] = [];
  for (const pack of ['supervision', 'operation', 'slurm'] as const) {
    const values = w.journal
      .filter((l) => l.pack === pack)
      .map((l): [string, string] => [`${Math.floor(l.ts)}000000`, l.line]);
    const app = `bluebanquise-${pack}-api`;
    if (values.length > 0) {
      result.push({ stream: { job: 'syslog', host: 'mg1', app, level: 'info' }, values });
    }
  }
  return { status: 'success', data: { resultType: 'streams', result } };
}
