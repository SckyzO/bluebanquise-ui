import { readdirSync, readFileSync } from 'node:fs';
import { GROUPS, INVENTORY } from '../../src/sim/inventory';
import { render } from './render';
import { readReference, RenderError } from './reference';
import { writeRender } from './write';

// Runs from the repository's root (make lab-render).
const PROD = 'lab/config/rules/prod';
const OUT = 'lab/.render';

try {
  const prodRules = new Map(
    readdirSync(PROD)
      .filter((name) => name.endsWith('.yml'))
      .sort()
      .map((name) => [name, readFileSync(`${PROD}/${name}`, 'utf8')] as const)
  );
  const files = render({
    reference: readReference('lab/reference/inventory/group_vars/all'),
    inventory: { groups: GROUPS, hosts: INVENTORY },
    prodRules,
    demoRules: readFileSync('lab/config/demo.yml', 'utf8'),
  });
  const { written, removed } = writeRender(OUT, files);
  console.log(`render: ${written} files in ${OUT}/ (${removed} removed)`);
} catch (e) {
  if (!(e instanceof RenderError)) throw e;
  console.error(`render: ${e.message}`);
  process.exit(1);
}
