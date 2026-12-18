import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readSlurmrestdLogin } from '../site/http/slurmrestd';
import { call, SITE } from './lab';

// Review Focus 5: the site, reached without Apache. It listens on the network, not on loopback
// (Apache would get a 502, and BBUI could not reach slurmrestd), and the packs ask for a login
// there too, as they do "even from 127.0.0.1".

const login = readSlurmrestdLogin(
  readFileSync(new URL('../users/slurmrestd.yml', import.meta.url), 'utf8')
);
const JOBS = `http://${SITE}:6820/slurm/v0.0.46/jobs`;

describe('the site without Apache', () => {
  it('asks for a login on a pack', async () => {
    const res = await call(`http://${SITE}:8091/webui/supervision/api/hosts`);
    expect(res.status).toBe(401);
  });

  it('gives the jobs to the login of lab/users/slurmrestd.yml', async () => {
    const res = await call(JOBS, {
      headers: { 'X-SLURM-USER-NAME': login.user, 'X-SLURM-USER-TOKEN': login.token },
    });
    expect(res.status).toBe(200);
    expect(Array.isArray(((await res.json()) as { jobs: unknown }).jobs)).toBe(true);
  });

  it('refuses the jobs without the login headers', async () => {
    expect((await call(JOBS)).status).toBe(401);
  });
});
