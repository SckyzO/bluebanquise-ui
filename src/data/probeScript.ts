// The help for a probe script that a site writes itself: a script to start from, and the command that
// installs it. BBUI only shows them: such a script runs on every host of a group.
import { ON_QUERY, PACK_SCRIPTS } from './checks';
import { runsOverSsh } from './rules';

const FOLDER = '/usr/lib/bluebanquise/bluebanquise-supervision/probes/';

/**
 * A script to start from. `notChecked` when the site's Supervision knows the third result: a script
 * asks for it with a line of its own, and elsewhere 3 is an error as any other.
 */
export function scriptSkeleton(name: string, notChecked: boolean): string {
  const onHost = runsOverSsh(name);
  const command = onHost ? 'sudo -n /opt/site/bin/nhc' : '/opt/site/bin/nhc "$HOST"';
  return [
    '#!/bin/bash',
    '# Check that the node health checker of the site passes.',
    `# Usage: ${name}`,
    ...(notChecked ? ['# Exit 3: not checked'] : []),
    ...(onHost ? [] : ['HOST="$1"']),
    'echo "Checking the site\'s node health..."',
    // On a host, bash reads the script on its standard input: a command that reads it too would
    // swallow the lines that follow.
    `if ! OUTPUT=$(${command} 2>&1 < /dev/null); then`,
    '    echo "CRITICAL: $OUTPUT"',
    '    exit 2',
    'fi',
    'echo "OK: node health passes"',
    'exit 0',
  ].join('\n');
}

/** The command that puts the script where Supervision looks for its probes. */
export const installLine = (name: string): string => `install -m 755 ${name} \\\n  ${FOLDER}`;

// `ssh` and `drift` are checks without a script, and `ssh_gather` a script that is no probe.
const PACK_NAMES = new Set([
  ...PACK_SCRIPTS.map((s) => s.name),
  ON_QUERY,
  'ssh',
  'drift',
  'ssh_gather',
]);

/** Why a script of the site cannot have this name, or null. `installed` are the site's scripts. */
export function scriptNameError(name: string, installed: readonly string[]): string | null {
  if (!/^\w*$/.test(name)) return 'Only letters, digits and _.';
  // The role would write its own over the site's.
  if (PACK_NAMES.has(name)) return 'The pack uses this name already.';
  return installed.includes(name) ? 'The site has a script of this name already.' : null;
}
