import { describe, expect, it, vi } from 'vitest';
import { createPackClient } from './packs';

const PASSWORD = 's3cr:et ü';
const BASE64 = Buffer.from(`bbui:${PASSWORD}`).toString('base64');
const MINUTE = 60_000;

type Reply = () => Response | Promise<Response>;
const json =
  (body: unknown, status = 200): Reply =>
  () =>
    Response.json(body, { status });
const page =
  (status: number): Reply =>
  () =>
    new Response('<html>no</html>', { status, headers: { 'Content-Type': 'text/html' } });

/** A client on a fake clock, a fake password file and fake packs. */
function setup(answer: Reply = json({ hosts: [] })) {
  const site = {
    at: 0,
    answer,
    file: () => `${PASSWORD}\n`,
    lines: [] as string[],
    mayWrite: true,
  };
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => site.answer());
  const stop = new AbortController();
  const readFile = vi.fn((_path: string) => site.file());
  const packs = createPackClient({
    packsUrl: 'http://packs/webui',
    service: { passwordFile: '/run/secret' },
    fetch,
    readFile,
    now: () => site.at,
    timeOfDay: () => TODAY + site.at,
    mayWrite: () => site.mayWrite,
    log: (line) => site.lines.push(line),
    stop: stop.signal,
  });
  return { site, fetch, readFile, packs, stop };
}

/** What the clock on the wall says at 0. */
const TODAY = Date.UTC(2026, 11, 11, 8, 52);

const errno = (code: string, message = 'no') => Object.assign(new Error(message), { code });

describe('createPackClient', () => {
  it('asks a pack as bbui, and follows no redirect', async () => {
    const { fetch, readFile, packs } = setup(json({ as_of: 5 }));
    expect(await packs.get('slurm', 'api/hosts')).toEqual({ status: 200, body: { as_of: 5 } });
    expect(readFile).toHaveBeenCalledWith('/run/secret');
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://packs/webui/slurm/api/hosts');
    expect(init).toMatchObject({
      redirect: 'manual',
      headers: { Accept: 'application/json', Authorization: `Basic ${BASE64}` },
    });
  });

  it.each([200, 202, 400, 404, 409])('gives a %i in JSON as the answer', async (status) => {
    const { packs } = setup(json({ error: 'why' }, status));
    expect(await packs.get('slurm', 'api/x')).toEqual({ status, body: { error: 'why' } });
    expect(packs.fault()).toBeNull();
  });

  it.each([
    ['a redirect', page(302), 'the packs answered 302: check BBUI_PACKS_URL'],
    ['a limit', json({ error: 'wait' }, 429), 'the packs answered 429: check BBUI_PACKS_URL'],
    ['an error', json({}, 503), 'the packs answered 503: check BBUI_PACKS_URL'],
    ['a 403 of Apache', page(403), 'the packs answered 403: check BBUI_PACKS_URL'],
    ['a page', page(200), 'the packs did not answer in JSON: check BBUI_PACKS_URL'],
  ])('takes %s for no answer', async (_name, answer, silent) => {
    const { packs } = setup(answer);
    expect(await packs.get('slurm', 'api/summary')).toEqual({ silent });
    expect(packs.fault()).toBeNull();
  });

  it('tells the 404 of Apache from the one of a pack', async () => {
    const { packs } = setup(page(404));
    expect(await packs.get('slurm', 'api/summary')).toEqual({
      silent: 'the packs answered 404: check BBUI_PACKS_URL',
      notFound: true,
    });
  });

  it('says why a pack does not answer, without the login', async () => {
    const { site, packs } = setup(() =>
      Promise.reject(new TypeError(BASE64, { cause: errno('ECONNREFUSED', PASSWORD) }))
    );
    const refused = 'the packs do not answer: ECONNREFUSED: check BBUI_PACKS_URL';
    expect(await packs.get('slurm', 'api/summary')).toEqual({ silent: refused });
    expect(site.lines).toEqual([]);
  });

  it('gives a pack 30 seconds, its body included', async () => {
    vi.useFakeTimers();
    try {
      const { fetch, packs } = setup();
      const abort = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
        const late = new AbortController();
        setTimeout(() => late.abort(), ms);
        return late.signal;
      });
      fetch.mockImplementation(async (_url, init) => {
        const body = new ReadableStream({
          start: (out) =>
            init!.signal!.addEventListener('abort', () => out.error(new Error(PASSWORD))),
        });
        return new Response(body);
      });
      const asked = packs.get('slurm', 'api/summary');
      let over = false;
      void asked.then(() => (over = true));
      await vi.advanceTimersByTimeAsync(29_999);
      expect(over).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const silent = 'the packs did not answer in 30 seconds: check BBUI_PACKS_URL';
      expect(await asked).toEqual({ silent });
      abort.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a refused login: waits 5 minutes, or for another password', async () => {
    const { site, fetch, packs } = setup(json({ error: 'no' }, 401));
    const silent = 'The packs refused the login of bbui.';
    // Side by side, as a round asks them.
    const asked = [packs.get('slurm', 'api/summary'), packs.get('supervision', 'api/summary')];
    expect(await Promise.all(asked)).toEqual([{ silent }, { silent }]);
    expect(packs.fault()?.why).toBe(silent);
    const began = [`the worker cannot use the account of the packs: ${silent}`];
    expect(site.lines).toEqual(began);

    site.at = 5 * MINUTE - 1;
    expect(await packs.get('cluster', 'api/hosts')).toEqual({ silent });
    expect(fetch).toHaveBeenCalledTimes(2);
    site.at = 5 * MINUTE;
    expect(await packs.get('cluster', 'api/hosts')).toEqual({ silent });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(site.lines).toEqual(began);

    site.file = () => 'another';
    site.answer = json([]);
    expect(await packs.get('cluster', 'api/hosts')).toEqual({ status: 200, body: [] });
    expect(packs.fault()).toBeNull();
    expect(site.lines).toEqual([...began, 'the worker can use the account of the packs again']);
  });

  it('says since when, from the first reason to the last', async () => {
    const { site, packs } = setup(json({ error: 'no' }, 401));
    site.at = MINUTE;
    await packs.get('slurm', 'api/summary');
    const since = TODAY + MINUTE;
    expect(packs.fault()).toEqual({ why: 'The packs refused the login of bbui.', since });
    site.at = 10 * MINUTE;
    site.file = () => '';
    await packs.get('slurm', 'api/summary');
    expect(packs.fault()).toEqual({ why: 'BBUI_SERVICE_PASSWORD_FILE is empty.', since });
    site.at = 20 * MINUTE;
    site.file = () => 'another';
    site.answer = json({});
    await packs.get('slurm', 'api/summary');
    expect(packs.fault()).toBeNull();
    site.at = 30 * MINUTE;
    site.answer = json({ error: 'no' }, 401);
    await packs.get('slurm', 'api/summary');
    expect(packs.fault()?.since).toBe(TODAY + 30 * MINUTE);
  });

  it('a refused login: one pack that refuses holds them all, whatever the others answer', async () => {
    const { site, fetch, packs } = setup();
    const answers = { cluster: page(502), supervision: json({}), slurm: json({}, 401) };
    fetch.mockImplementation(async (url) => {
      const [, pack] = /webui\/(\w+)\//.exec(String(url))!;
      return answers[pack as keyof typeof answers]();
    });
    const round = () =>
      Promise.all([
        packs.get('slurm', 'api/summary'),
        packs.get('cluster', 'api/hosts'),
        packs.get('supervision', 'api/summary'),
      ]);
    await round();
    expect(fetch).toHaveBeenCalledTimes(3);
    await round();
    expect(fetch).toHaveBeenCalledTimes(3);
    site.at = 5 * MINUTE;
    await round();
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(packs.fault()?.why).toBe('The packs refused the login of bbui.');
    expect(site.lines).toHaveLength(1);
  });

  it.each([
    ['of Apache', page(404)],
    ['of the pack', json({ error: 'no' }, 404)],
  ])('a refused login: a 404 %s ends it', async (_, gone) => {
    const { site, packs } = setup(page(401));
    await packs.get('slurm', 'api/summary');
    site.at = 5 * MINUTE;
    site.answer = gone;
    await packs.get('slurm', 'api/summary');
    expect(packs.fault()).toBeNull();
  });

  it('a late 401 to the old password says nothing of the new one', async () => {
    const answers: ((response: Response) => void)[] = [];
    const { site, packs } = setup(() => new Promise((resolve) => answers.push(resolve)));
    const old = packs.get('slurm', 'api/summary');
    site.file = () => 'another';
    const recent = packs.get('slurm', 'api/summary');
    answers[1]!(Response.json({}));
    await recent;
    answers[0]!(Response.json({}, { status: 401 }));
    await old;
    expect(packs.fault()).toBeNull();
    expect(site.lines).toEqual([]);
  });

  const FORBIDDEN = json({ error: 'operator level needed' }, 403);
  const LEVEL = 'bbui needs the operator level.';

  it('says that the level is too low until the pack takes a question of an operator', async () => {
    const { site, fetch, packs } = setup(FORBIDDEN);
    expect(await packs.get('slurm', 'api/hosts')).toEqual({ silent: LEVEL });
    site.answer = json({});
    // What a viewer may read says nothing of an operator's.
    await packs.get('slurm', 'api/summary');
    await packs.get('supervision', 'api/hosts');
    expect(packs.fault()?.why).toBe(LEVEL);
    // No login has failed: nothing waits. The question need not be the one that was refused.
    await packs.get('slurm', 'api/jobs');
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(packs.fault()).toBeNull();
    expect(site.lines).toEqual([
      `the worker cannot use the account of the packs: ${LEVEL}`,
      'the worker can use the account of the packs again',
    ]);
  });

  it('a pack that takes a question of an operator takes those of a viewer', async () => {
    const { site, packs } = setup(FORBIDDEN);
    await packs.get('slurm', 'api/summary');
    site.answer = json({ error: 'No job x' }, 404);
    await packs.get('slurm', 'api/jobs/x');
    expect(packs.fault()).toBeNull();
  });

  it('a pack that is gone refuses no level', async () => {
    const { site, packs } = setup(FORBIDDEN);
    await packs.get('slurm', 'api/summary');
    await packs.get('slurm', 'api/hosts');
    site.answer = page(404);
    await packs.get('slurm', 'api/summary');
    expect(packs.fault()).toBeNull();
  });

  it('writes as bbui, in JSON, and follows no redirect', async () => {
    const { site, fetch, packs } = setup(json({ job: 'j1' }, 202));
    const body = { hosts: 'c[001-004]', reason: 'PDU swap' };
    expect(await packs.send('POST', 'slurm', 'api/drain', body)).toEqual({
      status: 202,
      body: { job: 'j1' },
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://packs/webui/slurm/api/drain');
    expect(init).toMatchObject({
      method: 'POST',
      redirect: 'manual',
      headers: {
        Accept: 'application/json',
        Authorization: `Basic ${BASE64}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    site.answer = page(302);
    expect(await packs.send('DELETE', 'supervision', 'api/x', {})).toEqual({
      silent: 'the packs answered 302: check BBUI_PACKS_URL',
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('sends nothing when it may not write, and goes on reading', async () => {
    const { site, fetch, packs } = setup();
    site.mayWrite = false;
    const asked = await packs.send('POST', 'slurm', 'api/drain', {});
    expect(asked).toEqual({ silent: 'BBUI was frozen, or cut off from its database.' });
    expect(fetch).not.toHaveBeenCalled();
    expect(packs.fault()).toBeNull();
    expect(await packs.get('slurm', 'api/hosts')).toMatchObject({ status: 200 });
    site.mayWrite = true;
    expect(await packs.send('POST', 'slurm', 'api/drain', {})).toMatchObject({ status: 200 });
  });

  it('a write that is refused for the level or the login is silent, as a read is', async () => {
    const { site, fetch, packs } = setup(FORBIDDEN);
    expect(await packs.send('POST', 'slurm', 'api/drain', {})).toEqual({ silent: LEVEL });
    site.answer = json({ error: 'no' }, 401);
    const silent = 'The packs refused the login of bbui.';
    expect(await packs.send('POST', 'slurm', 'api/drain', {})).toEqual({ silent });
    // The refusal holds the writes too.
    expect(await packs.send('POST', 'supervision', 'api/x', {})).toEqual({ silent });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      'cannot be read',
      () => {
        throw errno('ENOENT', '/run/secret');
      },
      'BBUI_SERVICE_PASSWORD_FILE cannot be read: ENOENT.',
    ],
    ['is empty', () => '\n', 'BBUI_SERVICE_PASSWORD_FILE is empty.'],
  ])('asks nothing while the password file %s', async (_name, file, silent) => {
    const { site, fetch, packs } = setup();
    site.file = file;
    expect(await packs.get('slurm', 'api/summary')).toEqual({ silent });
    expect(await packs.get('slurm', 'api/summary')).toEqual({ silent });
    expect(packs.fault()?.why).toBe(silent);
    expect(fetch).not.toHaveBeenCalled();
    site.file = () => PASSWORD;
    expect(await packs.get('slurm', 'api/summary')).toMatchObject({ status: 200 });
    expect(packs.fault()).toBeNull();
    expect(site.lines).toEqual([
      `the worker cannot use the account of the packs: ${silent}`,
      'the worker can use the account of the packs again',
    ]);
  });

  it('stops the call under way with the worker, and logs nothing', async () => {
    const { site, fetch, packs, stop } = setup();
    fetch.mockImplementation(
      (_url, init) =>
        new Promise((_, reject) =>
          init!.signal!.addEventListener('abort', () => reject(errno('x')))
        )
    );
    const asked = packs.get('slurm', 'api/summary');
    stop.abort();
    expect(await asked).toEqual({ silent: 'the worker stops' });
    expect(site.lines).toEqual([]);
  });

  it('a refused login: a pack in trouble does not end it', async () => {
    const { site, packs } = setup(page(401));
    await packs.get('slurm', 'api/summary');
    site.at = 5 * MINUTE;
    site.answer = page(502);
    await packs.get('slurm', 'api/summary');
    expect(packs.fault()?.why).toBe('The packs refused the login of bbui.');
    expect(site.lines).toHaveLength(1);
  });

  it('a refused login: another password that is refused too is not a login that works', async () => {
    const { site, packs } = setup(page(401));
    await packs.get('slurm', 'api/summary');
    site.file = () => 'another';
    await packs.get('slurm', 'api/summary');
    expect(site.lines).toEqual([
      'the worker cannot use the account of the packs: The packs refused the login of bbui.',
    ]);
  });

  it('a refused login that waits is said again once the file is back', async () => {
    const { site, packs } = setup(page(401));
    await packs.get('slurm', 'api/summary');
    const { file } = site;
    site.file = () => {
      throw errno('ENOENT');
    };
    await packs.get('slurm', 'api/summary');
    site.file = file;
    await packs.get('slurm', 'api/summary');
    const line = 'the worker cannot use the account of the packs: ';
    expect(site.lines).toEqual([
      `${line}The packs refused the login of bbui.`,
      `${line}BBUI_SERVICE_PASSWORD_FILE cannot be read: ENOENT.`,
      `${line}The packs refused the login of bbui.`,
    ]);
  });
});
