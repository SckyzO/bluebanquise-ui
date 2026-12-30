import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { PACK_SCRIPTS } from './checks';
import { installLine, scriptNameError, scriptSkeleton } from './probeScript';

const ON_HOST = 'ssh_check_site_health';
const ON_MANAGEMENT = 'check_site_health';

describe('scriptSkeleton', () => {
  it('checks the host over SSH for a name that starts with ssh_', () => {
    expect(scriptSkeleton(ON_HOST, true)).toBe(
      `#!/bin/bash
# Check that the node health checker of the site passes.
# Usage: ssh_check_site_health
# Exit 3: not checked
echo "Checking the site's node health..."
if ! OUTPUT=$(sudo -n /opt/site/bin/nhc 2>&1 < /dev/null); then
    echo "CRITICAL: $OUTPUT"
    exit 2
fi
echo "OK: node health passes"
exit 0`
    );
  });

  it('reads the name of the host first for any other, and needs no sudo', () => {
    const lines = scriptSkeleton(ON_MANAGEMENT, true).split('\n');
    expect(lines).toContain('# Usage: check_site_health');
    expect(lines.indexOf('HOST="$1"')).toBeLessThan(
      lines.indexOf('if ! OUTPUT=$(/opt/site/bin/nhc "$HOST" 2>&1 < /dev/null); then')
    );
    expect(lines).toContain('HOST="$1"');
    expect(lines.join()).not.toContain('sudo');
  });

  it('leaves the line on 3 out where 3 is an error as any other', () => {
    for (const name of [ON_HOST, ON_MANAGEMENT]) {
      const [marked, plain] = [true, false].map((on) => scriptSkeleton(name, on).split('\n'));
      expect(plain).toEqual(marked.filter((line) => line !== '# Exit 3: not checked'));
      expect(plain).toHaveLength(marked.length - 1);
    }
  });

  // On a host, bash reads the script on its standard input.
  const run = (name: string, command: string) => {
    const asked = name === ON_HOST ? 'sudo -n /opt/site/bin/nhc' : '/opt/site/bin/nhc';
    const script = scriptSkeleton(name, true);
    expect(script).toContain(asked);
    const input = script.replace(asked, command);
    const { status, stdout } = spawnSync('bash', ['-s', 'c001'], { input, encoding: 'utf8' });
    return { status, last: stdout.trimEnd().split('\n').at(-1) };
  };

  it.each([ON_HOST, ON_MANAGEMENT])(
    '%s ends with 0 or 2, as its command passes or fails',
    (name) => {
      expect(run(name, 'true')).toEqual({ status: 0, last: 'OK: node health passes' });
      expect(run(name, 'ls /not/there')).toEqual({
        status: 2,
        last: expect.stringContaining('No such file'),
      });
      // The code of the command is not passed on: a 3 of its own would say "not checked".
      expect(run(name, 'bash -c "exit 3"').status).toBe(2);
    }
  );

  it('is run to its end by a command that reads its input', () => {
    expect(run(ON_HOST, 'cat')).toEqual({ status: 0, last: 'OK: node health passes' });
  });

  it('gives the command the name of the host, on the management host', () => {
    expect(run(ON_MANAGEMENT, 'test c001 =').status).toBe(0);
    expect(run(ON_MANAGEMENT, 'test c002 =').status).toBe(2);
  });
});

it('installLine puts the script in the folder of the probes', () => {
  expect(installLine(ON_HOST)).toBe(
    'install -m 755 ssh_check_site_health \\\n  /usr/lib/bluebanquise/bluebanquise-supervision/probes/'
  );
});

describe('scriptNameError', () => {
  it('takes a name that is free, and says nothing of an empty one', () => {
    for (const name of [ON_HOST, ON_MANAGEMENT, 'check_2', '']) {
      expect(scriptNameError(name, ['ssh_check_lustre'])).toBeNull();
    }
  });

  it.each([
    '../check',
    'a/b',
    'check site',
    'check-site',
    'check.sh',
    'check@site',
    '$(id)',
    'é',
    'a\nb',
  ])('refuses %j', (name) => {
    expect(scriptNameError(name, [])).toBe('Only letters, digits and _.');
  });

  it('refuses each name of the pack, on a site that gives no list too', () => {
    const own = [
      ...PACK_SCRIPTS.map((s) => s.name),
      'ssh_gather',
      'check_prometheus',
      'ssh',
      'drift',
    ];
    for (const name of own) {
      expect(scriptNameError(name, [])).toBe('The pack uses this name already.');
      expect(scriptNameError(name, [name])).toBe('The pack uses this name already.');
    }
  });

  it('refuses a script that the site has already', () => {
    expect(scriptNameError('ssh_check_lustre', ['ssh_check_lustre'])).toBe(
      'The site has a script of this name already.'
    );
  });
});
