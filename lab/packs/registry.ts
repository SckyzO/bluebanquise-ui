// The packs that make lab-packs compares, in the order it asks them. A new one is an entry here.
import {
  expectedOf as federatorExpected,
  readRule,
  SITUATIONS as FEDERATOR_SITUATIONS,
} from './cases/federator.ts';
import { SITUATIONS as OPERATION_SITUATIONS, withoutConsoles } from './cases/operation.ts';
import { SITUATIONS as SLURM_SITUATIONS } from './cases/slurm.ts';
import { askPack, expectedCases, type PackCases } from './cases/situation.ts';
import { expectedOf, SITUATIONS } from './cases/supervision.ts';
import { Client, EXPORTER, WEBUI } from './client.ts';
import { FEDERATOR, OPERATION, SLURM, SUPERVISION } from './exceptions.ts';
import { SupervisionClient } from './supervision.ts';

export const PACKS: readonly PackCases[] = [
  {
    pack: 'cluster',
    ask: (side) =>
      askPack(
        'cluster',
        new Client(side, `${WEBUI[side]}/cluster`),
        FEDERATOR_SITUATIONS,
        readRule
      ),
    expected: federatorExpected(FEDERATOR_SITUATIONS),
    exceptions: FEDERATOR,
  },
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
