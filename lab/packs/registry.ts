// The packs that make lab-packs compares, in the order it asks them, and what those of user_interface
// add. A new pack is an entry here.
import {
  expectedOf as federatorExpected,
  readRule,
  SITUATIONS as FEDERATOR_SITUATIONS,
} from './cases/federator.ts';
import { LOGIN } from './cases/login.ts';
import { SITUATIONS as OPERATION_SITUATIONS, withoutConsoles } from './cases/operation.ts';
import { SITUATIONS as SLURM_SITUATIONS } from './cases/slurm.ts';
import { askPack, expectedCases, type PackCases, type Situation } from './cases/situation.ts';
import { expectedOf, SITUATIONS } from './cases/supervision.ts';
import { Client, EXPORTER, WEBUI } from './client.ts';
import { FEDERATOR, OPERATION, SLURM, SUPERVISION, USER_INTERFACE } from './exceptions.ts';
import { SupervisionClient } from './supervision.ts';

/** The packs of bluebanquise/bluebanquise, which the sites install: the lab plays these. */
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
    ...slurm(SLURM_SITUATIONS),
    exceptions: SLURM,
  },
];

function slurm(situations: Situation<Client>[]): Pick<PackCases, 'ask' | 'expected'> {
  return {
    ask: (side) => askPack('slurm', new Client(side, `${WEBUI[side]}/slurm`), situations),
    expected: expectedCases(situations),
  };
}

/** The same, from bluebanquise/user_interface, where they are developed. */
const NEXT_PACKS = PACKS.map((one) => ({
  ...one,
  ...(one.pack === 'slurm' && slurm([...SLURM_SITUATIONS, LOGIN])),
  exceptions: [...one.exceptions, ...USER_INTERFACE[one.pack]],
}));

/** The packs of a repository, as packs.sh names it in LAB_PACKS_FROM. */
export function packsFrom(repository: string | undefined): readonly PackCases[] {
  if (repository === 'bluebanquise') return PACKS;
  if (repository === 'user_interface') return NEXT_PACKS;
  throw new Error(`LAB_PACKS_FROM must be bluebanquise or user_interface: ${repository}`);
}
