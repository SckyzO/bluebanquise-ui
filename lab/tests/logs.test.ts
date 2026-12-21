import { beforeAll, describe, expect, it } from 'vitest';
import { call, control, HTTP, lokiLines, PASSWORDS, resetWorld } from './lab';

// Test 4 of the lab: the site's lines reach Loki through Alloy, as the loki role's rsyslog sends
// them, with the role's labels and the proposed `fn`: a host's kernel line, a pack's AUDIT line from
// mg1, and a line outside ASCII, whole (Review Focus 1). Labels are read as a subset: Loki 3 adds
// `service_name`, a copy of `app`. Every line ends with the line feed of the role's template.

// Loki holds a line within seconds of the site writing it.
const WAIT = { timeout: 30_000, interval: 1_000 };

let t0 = 0;

beforeAll(async () => {
  await resetWorld();
  t0 = Date.now();
});

async function write(path: string, json: unknown): Promise<void> {
  const res = await control(path, json);
  expect(res.status, `${path}: ${await res.clone().text()}`).toBe(200);
}

describe('the lines in Loki', () => {
  it('hold the Xid of the GPU scenario, from the kernel of g042', async () => {
    await write('scenario', { id: 'gpu' });
    await write('scenario/next', {});
    await write('scenario/next', {});

    await expect
      .poll(
        () => lokiLines('{job="syslog", host="g042", app="kernel", fn="fn_gpu"} |= "Xid"', t0),
        WAIT
      )
      .toContainEqual({
        labels: expect.objectContaining({
          job: 'syslog',
          host: 'g042',
          app: 'kernel',
          fn: 'fn_gpu',
          level: 'error',
        }),
        line: 'NVRM: Xid (PCI:0000:c1:00): 79, pid=0, name=, GPU has fallen off the bus.\n',
      });
  });

  it('hold the AUDIT line of a pack write, from mg1', async () => {
    const res = await call(`${HTTP}/webui/supervision/api/hosts/c003/probe`, {
      user: 'jdoe',
      password: PASSWORDS.jdoe,
      method: 'POST',
      json: {},
    });
    expect(res.status).toBe(202);

    await expect
      .poll(
        () =>
          lokiLines(
            '{job="syslog", host="mg1", app="bluebanquise-supervision-api"} |= "hosts=\\"c003\\""',
            t0
          ),
        WAIT
      )
      .toContainEqual({
        labels: expect.objectContaining({
          job: 'syslog',
          host: 'mg1',
          app: 'bluebanquise-supervision-api',
          level: 'informational',
          fn: 'fn_management',
        }),
        line: expect.stringMatching(/ user="jdoe" .* result="ok" /),
      });
  });

  it('hold a line outside ASCII whole', async () => {
    // The world draws about one such line every two seconds.
    await expect
      .poll(
        async () =>
          (await lokiLines('{job="syslog", app="sshd"} |= "SHA256:q1XkT…Zp4"', t0)).map(
            ({ line }) => line
          ),
        WAIT
      )
      .toContainEqual(
        expect.stringMatching(
          /^Accepted publickey for bluebanquise from 10\.10\.0\.1 port .*ED25519 SHA256:q1XkT…Zp4\n$/
        )
      );
  });
});
