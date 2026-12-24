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
  const inventory = createInventory({
    packsUrl: 'http://packs/webui',
    fetch,
    now: () => site.at,
    log: (line) => site.lines.push(line),
  });
  /** Which of `names` a write may name. */
  const ask = async (names: string[], authorization = AUTH) =>
    names.filter(await inventory.knows(names, authorization));
  return { site, fetch, inventory, ask };
}

const errno = (code: string, message: string) => Object.assign(new Error(message), { code });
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
  });

  it('logs one line until a read works', async () => {
    const { site, ask } = setup(status(500));
    const at = async (time: number) => {
      site.at = time;
      await ask(['c001']).catch(() => {});
    };
    await at(0);
    await at(30_000);
    expect(site.lines).toEqual(['the packs answered 500']);
    site.packs = () => list('c001');
    await at(60_000);
    site.packs = status(503);
    await at(20 * MINUTE);
    expect(site.lines).toEqual(['the packs answered 500', 'the packs answered 503']);
  });

  it.each<[string, () => Response | Promise<Response>, string]>([
    ['a redirect', status(301), 'the packs answered 301: check BBUI_PACKS_URL'],
    ['a 401', status(401), 'the packs answered 401'],
    ['a page', () => new Response('<html>'), 'the packs did not answer with a host list'],
    ['another JSON', () => Response.json({ a: 1 }), 'the packs did not answer with a host list'],
    ['null', () => Response.json(null), 'the packs did not answer with a host list'],
    [
      'a host without name',
      () => Response.json({ hosts: [{ group: 'fn_compute' }] }),
      'the packs did not answer with a host list',
    ],
    ['an empty list', () => list(), 'the packs gave an empty host list'],
    [
      'a failed fetch that quotes the login',
      () => Promise.reject(new TypeError(`"${AUTH}" is an invalid header value`)),
      'the packs do not answer: TypeError',
    ],
    [
      'a refused connection',
      () => Promise.reject(new TypeError(AUTH, { cause: errno('ECONNREFUSED', AUTH) })),
      'the packs do not answer: ECONNREFUSED',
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

  it('gives the packs 5 seconds', async () => {
    const time = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(time.signal);
    const { site, fetch, inventory } = setup();
    fetch.mockImplementation(
      (_url, init) =>
        new Promise((_, reject) =>
          init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))
        )
    );
    const asked = inventory.knows(['c001'], AUTH);
    expect(timeout).toHaveBeenCalledWith(5000);
    time.abort(new DOMException('too slow', 'TimeoutError'));
    await expect(asked).rejects.toThrow(NONE);
    expect(site.lines).toEqual(['the packs did not answer in 5 seconds']);
  });
});
