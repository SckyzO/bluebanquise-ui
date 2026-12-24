// The packs that make lab-packs compares, in the order it asks them. A new one is an entry here.
import { askPack, type PackCases } from './cases/situation.ts';
import { expectedOf, SITUATIONS } from './cases/supervision.ts';
import { SUPERVISION } from './exceptions.ts';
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
];
