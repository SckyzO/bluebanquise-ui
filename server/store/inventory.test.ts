import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInventory, NoInventory } from './inventory';

const AUTH = 'Basic YWxpY2U6czNjcmV0';
const NONE = "BBUI cannot read the cluster's host list. Try again later.";
const MINUTE = 60_000;

const list = (...names: string[]) =>
  Response.json({ hosts: names.map((host) => ({ host, group: 'fn_compute' })) });
const status = (code: number) => () => new Response('no', { status: code });

/** An inventory on a fake clock and fake packs. `packs` answers each request from then on. */
function setup(answer: () => Response | Promise<Response> = () => list('c001', 'c002')) {
  const site = { at: 0, packs: answer, lines: [] as string[] };
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => site.packs());
  const stop = new AbortController();
  const inventory = createInventory({
    packsUrl: 'http://packs/webui',
    fetch,
    now: () => site.at,
    log: (line) => site.lines.push(line),
    stop: stop.signal,
  });
  /** Which of `names` a write may name. */
  const ask = async (names: string[], authorization = AUTH) =>
    names.filter(await inventory.knows(names, authorization));
  return { site, fetch, inventory, ask, stop };
}

const errno = (code: string, message: string) => Object.assign(new Error(message), { code });
/** A fetch that fails as Node's does, with the login wherever an error could quote it. */
const failing = (code: string) => () =>
  Promise.reject(new TypeError(AUTH, { cause: errno(code, AUTH) }));
const NOT_A_LIST = 'the packs did not answer with a host list: check BBUI_PACKS_URL';
const down = () => Promise.reject(new TypeError('fetch failed', { cause: { code: 'x' } }));

afterEach(() => vi.restoreAllMocks());

describe('createInventory', () => {
  it("asks the federator with the writer's login", async () => {
    const { fetch, ask } = setup();
    expect(await ask(['c001', 'nope'])).toEqual(['c001']);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://packs/webui/cluster/api/hosts');
    expect(init).toMatchObject({ redirect: 'manual', headers: { Authorization: AUTH } });
  });

  it('keeps the list for 10 minutes, whoever writes', async () => {
    const { site, fetch, ask } = setup();
    await ask(['c001']);
    site.at = 10 * MINUTE - 1;
    await ask(['c001', 'c002'], 'Basic other');
    expect(fetch).toHaveBeenCalledTimes(1);
    site.at = 10 * MINUTE;
    site.packs = () => list('c003');
    expect(await ask(['c001', 'c003'])).toEqual(['c003']);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reads again for a name it lacks, but not within 30 s of the last read', async () => {
    const { site, fetch, ask } = setup();
    await ask(['c001']);
    site.packs = () => list('c001', 'c009');
    site.at = 29_999;
    expect(await ask(['c009'])).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
    site.at = 30_000;
    expect(await ask(['c009'])).toEqual(['c009']);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('counts the 30 s from a read that failed too', async () => {
    const { site, fetch, ask } = setup(down);
    await expect(ask(['c001'])).rejects.toThrow(NoInventory);
    site.packs = () => list('c001');
    site.at = 29_999;
    await expect(ask(['c001'])).rejects.toThrow(NoInventory);
    expect(fetch).toHaveBeenCalledTimes(1);
    site.at = 30_000;
    expect(await ask(['c001'])).toEqual(['c001']);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('shares one read between requests that arrive together', async () => {
    let answer!: (response: Response) => void;
    const { fetch, ask } = setup(() => new Promise((resolve) => (answer = resolve)));
    const both = Promise.all([ask(['c001']), ask(['c002'], 'Basic other')]);
    answer(list('c001', 'c002'));
    expect(await both).toEqual([['c001'], ['c002']]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('costs one wait every 30 s when the packs are down', async () => {
    const { site, fetch, ask } = setup();
    await ask(['c001']);
    site.packs = down;
    site.at = 60 * MINUTE;
    for (let write = 0; write < 10; write++) {
      expect(await ask(['c001'])).toEqual(['c001']);
      site.at += 1000;
    }
    expect(fetch).toHaveBeenCalledTimes(2);
    site.at = 60 * MINUTE + 30_000;
    await ask(['c001']);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('counts the 30 s from the end of a read', async () => {
    let answer!: (response: Response) => void;
    const { site, fetch, ask } = setup(() => new Promise((resolve) => (answer = resolve)));
    const first = ask(['c001']);
    site.at = 5000;
    answer(list('c001'));
    await first;
    site.packs = () => list('c001', 'c009');
    site.at = 34_999;
    expect(await ask(['c009'])).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
    site.at = 35_000;
    expect(await ask(['c009'])).toEqual(['c009']);
  });

  it('logs a line when it changes, and again after a read that works', async () => {
    const { site, ask } = setup(status(401));
    let time = 0;
    const read = async (packs: () => Response) => {
      site.packs = packs;
      site.at = time += 20 * MINUTE;
      await ask(['c001']).catch(() => {});
    };
    const refused = "the packs answered 401: they refused the writer's login";
    const broken = 'the packs answered 500: check BBUI_PACKS_URL';
    await read(status(401));
    await read(status(401));
    expect(site.lines).toEqual([refused]);
    await read(status(500));
    await read(status(500));
    expect(site.lines).toEqual([refused, broken]);
    await read(() => list('c001'));
    await read(status(500));
    expect(site.lines).toEqual([refused, broken, broken]);
  });

  it.each<[string, () => Response | Promise<Response>, string]>([
    ['a redirect', status(301), 'the packs answered 301: check BBUI_PACKS_URL'],
    ['a 401', status(401), "the packs answered 401: they refused the writer's login"],
    ['a 403', status(403), "the packs answered 403: they refused the writer's login"],
    ['a 404', status(404), 'the packs answered 404: check BBUI_PACKS_URL'],
    ['a page', () => new Response('<html>'), NOT_A_LIST],
    ['another JSON', () => Response.json({ a: 1 }), NOT_A_LIST],
    ['null', () => Response.json(null), NOT_A_LIST],
    ['a host without name', () => Response.json({ hosts: [{ group: 'fn_compute' }] }), NOT_A_LIST],
    ['an empty list', () => list(), 'the packs gave an empty host list'],
    [
      'a failed fetch that quotes the login',
      () => Promise.reject(new TypeError(`"${AUTH}" is an invalid header value`)),
      'the packs do not answer: TypeError: check BBUI_PACKS_URL',
    ],
    [
      'a refused connection',
      failing('ECONNREFUSED'),
      'the packs do not answer: ECONNREFUSED: check BBUI_PACKS_URL',
    ],
    ...[
      'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
      'SELF_SIGNED_CERT_IN_CHAIN',
      'DEPTH_ZERO_SELF_SIGNED_CERT',
      'UNABLE_TO_GET_ISSUER_CERT',
      'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    ].map((code): [string, () => Promise<Response>, string] => [
      `an unknown authority (${code})`,
      failing(code),
      `the packs do not answer: ${code}: set NODE_EXTRA_CA_CERTS to their certificate authority`,
    ]),
    [
      'a certificate for another name',
      failing('ERR_TLS_CERT_ALTNAME_INVALID'),
      'the packs do not answer: ERR_TLS_CERT_ALTNAME_INVALID: check BBUI_PACKS_URL',
    ],
    [
      'an expired certificate',
      failing('CERT_HAS_EXPIRED'),
      'the packs do not answer: CERT_HAS_EXPIRED: renew their certificate',
    ],
  ])('counts %s as a failed read, and keeps the old list', async (_, packs, line) => {
    const { site, ask } = setup();
    await ask(['c001']);
    site.packs = packs;
    site.at = 24 * 60 * MINUTE;
    expect(await ask(['c001', 'c009'])).toEqual(['c001']);
    expect(site.lines).toEqual([line]);
  });

  it('says that it has no list, without the login', async () => {
    const { site, inventory } = setup(status(401));
    const error = await inventory.knows(['c001'], AUTH).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(NoInventory);
    expect((error as Error).message).toBe(NONE);
    expect((error as Error).cause).toBeUndefined();
    expect(site.lines.join()).not.toContain(AUTH);
  });

  /** A fetch that only its signal ends. */
  const unanswered = (_url: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_, reject) =>
      init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))
    );

  it('gives the packs 5 seconds', async () => {
    const time = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(time.signal);
    const { site, fetch, inventory } = setup();
    fetch.mockImplementation(unanswered);
    const asked = inventory.knows(['c001'], AUTH);
    expect(timeout).toHaveBeenCalledWith(5000);
    time.abort(new DOMException('too slow', 'TimeoutError'));
    await expect(asked).rejects.toThrow(NONE);
    expect(site.lines).toEqual(['the packs did not answer in 5 seconds: check BBUI_PACKS_URL']);
  });

  it('gives up a read when it is stopped, without a line, and keeps the old list', async () => {
    const { site, fetch, ask, stop } = setup();
    await ask(['c001']);
    site.at = 10 * MINUTE;
    fetch.mockImplementation(unanswered);
    const asked = ask(['c001', 'c009']);
    stop.abort();
    expect(await asked).toEqual(['c001']);
    expect(site.lines).toEqual([]);
  });

  it('says that it has no list when its first read is stopped, without a line', async () => {
    const { site, fetch, ask, stop } = setup();
    fetch.mockImplementation(unanswered);
    const asked = ask(['c001']);
    stop.abort();
    await expect(asked).rejects.toThrow(NoInventory);
    expect(site.lines).toEqual([]);
  });
});
