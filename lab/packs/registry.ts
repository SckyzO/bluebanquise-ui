// The packs that make lab-packs compares, in the order it asks them. A new one is an entry here.
import { SITUATIONS as OPERATION_SITUATIONS, withoutConsoles } from './cases/operation.ts';
import { SITUATIONS as SLURM_SITUATIONS } from './cases/slurm.ts';
import { askPack, expectedCases, type PackCases } from './cases/situation.ts';
import { expectedOf, SITUATIONS } from './cases/supervision.ts';
import { Client } from './client.ts';
import { OPERATION, SLURM, SUPERVISION } from './exceptions.ts';
import type { Side } from './seen.ts';
import { SupervisionClient } from './supervision.ts';

// Never mg1, which is the packs on one network and the site on the other.
const WEBUI: Record<Side, string> = { real: 'http://packs/webui', lab: 'http://apache/webui' };
const EXPORTER: Record<Side, string> = {
  real: 'http://packs:9810/metrics',
  lab: 'http://site:9810/metrics',
};

export const PACKS: readonly PackCases[] = [
  {
    pack: 'supervision',
    ask: (side) =>
      askPack(
        'supervision',
        new SupervisionClient(side, `${WEBUI[side]}/supervision`, EXPORTER[side]),
        SITUATIONS,
        async (c, { name, reads }, host) => {
          if (reads !== false) await c.read(name, host, reads);
        }
      ),
    expected: expectedOf(SITUATIONS),
    exceptions: SUPERVISION,
  },
  {
    pack: 'operation',
    ask: async (side) => {
      const client = new Client(side, `${WEBUI[side]}/operation`);
      return withoutConsoles(await askPack('operation', client, OPERATION_SITUATIONS));
    },
    expected: expectedCases(OPERATION_SITUATIONS),
    exceptions: OPERATION,
  },
  {
    pack: 'slurm',
    ask: (side) => askPack('slurm', new Client(side, `${WEBUI[side]}/slurm`), SLURM_SITUATIONS),
    expected: expectedCases(SLURM_SITUATIONS),
    exceptions: SLURM,
  },
];
