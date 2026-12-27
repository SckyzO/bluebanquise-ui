// What the comparison asks of the federator, whose address is `cluster`: the inventory that its role
// rendered, read when it starts. It only reads: no case sets a fault or waits for anything.
import type { Client } from '../client.ts';
import type { Expected } from '../report.ts';
import { answersOf, BBUI_ANSWERS } from '../rule.ts';
import { expectedCases, type Case, type Situation } from './situation.ts';
import { get, ofHost, to } from './steps.ts';
import { reset } from '../world.ts';

/** Keeps the case's host of the list, and says whether the names came sorted: `sorted`. */
export const onlyOwnHost = (body: unknown, host: string): unknown => {
  const { hosts, ...rest } = body as { hosts: { host: string }[] };
  const names = hosts.map((one) => one.host);
  return {
    ...rest,
    hosts: hosts.filter((one) => one.host === host),
    sorted: names.every((name, i) => i === 0 || names[i - 1] < name),
  };
};

const list = (user: 'alice' | 'jdoe' | 'akim', path = '/api/hosts') =>
  get(path, 200, { user, keep: onlyOwnHost });
const page = (host: string) => `/hosts/${host}`;

/** A situation on the host of this name, which both sides have. */
const on = (name: string, host: string, cases: Case<Client>[]): Situation<Client> => ({
  name,
  real: { host, prepare: async () => {} },
  lab: { host, prepare: reset },
  cases,
});
const reads = (): Case<Client>[] => [
  { name: 'hosts', step: list('akim'), listed: true },
  { name: 'host', step: get(ofHost(), 200) },
];

export const SITUATIONS: Situation<Client>[] = [
  on('compute', 'c001', reads()),
  on('gpu', 'g001', reads()),
  // No InfiniBand.
  on('management', 'mg1', reads()),
  on('protocol', 'c001', [
    { name: 'hosts-operator', step: list('jdoe'), listed: true },
    { name: 'hosts-admin', step: list('alice'), listed: true },
    { name: 'hosts-query', step: list('jdoe', '/api/hosts?x=1'), listed: true },
    { name: 'host-admin', step: get(ofHost(), 200, { user: 'alice' }) },
    { name: 'hosts-no-login', step: get('/api/hosts', 401, { user: null }) },
    { name: 'hosts-wrong-password', step: get('/api/hosts', 401, { password: 'x' }) },
    { name: 'host-no-login', step: get(ofHost(), 401, { user: null }) },
    { name: 'host-viewer', step: get(ofHost(), 403, { user: 'akim' }) },
    { name: 'host-unknown-viewer', step: get('/api/hosts/nope', 403, { user: 'akim' }) },
    { name: 'host-unknown', step: get('/api/hosts/nope', 404) },
    { name: 'host-capital', step: get('/api/hosts/C001', 404) },
    { name: 'host-accent', step: get('/api/hosts/n%C3%A9', 404) },
    { name: 'host-bmc', step: get('/api/hosts/c001-bmc', 404) },
    { name: 'host-encoded', step: get('/api/hosts/c%3001', 200) },
    { name: 'host-encoded-slash', step: get('/api/hosts/c001%2Fx', 404) },
    { name: 'host-slash', step: get(ofHost('/'), 404) },
    { name: 'hosts-slash', step: get('/api/hosts/', 404) },
    { name: 'host-summary', step: get(ofHost('/summary'), 404) },
    { name: 'summary', step: get('/api/summary', 404) },
    { name: 'path-unknown', step: get('/api/nope', 404) },
    { name: 'path-unknown-no-login', step: get('/api/nope', 401, { user: null }) },
    { name: 'path-unknown-write', step: to('POST', '/api/nope', 404, { json: {} }) },
    { name: 'hosts-form', step: to('POST', '/api/hosts', 415, { form: 'a=b' }) },
    {
      name: 'hosts-form-viewer',
      step: to('POST', '/api/hosts', 415, { user: 'akim', form: 'a=b' }),
    },
    { name: 'hosts-post', step: to('POST', '/api/hosts', 405, { json: {} }) },
    { name: 'host-put', step: to('PUT', ofHost(), 405, { json: {} }) },
    { name: 'host-delete', step: to('DELETE', ofHost(), 405, { json: {} }) },
    { name: 'host-delete-viewer', step: to('DELETE', ofHost(), 405, { user: 'akim', json: {} }) },
    { name: 'hosts-head', step: to('HEAD', '/api/hosts', 200) },
    { name: 'hosts-options', step: to('OPTIONS', '/api/hosts', 200) },
    { name: 'root', step: get('/', 200) },
    { name: 'root-viewer', step: get('/', 200, { user: 'akim' }) },
    { name: 'packs-page', step: get('/packs', 200) },
    { name: 'page', step: get(page, 200) },
    { name: 'page-viewer', step: get(page, 403, { user: 'akim' }) },
    { name: 'css', step: get('/static/bluebanquise-webui.css', 200) },
    { name: 'no-slash', step: get('', 302) },
    // `/webui/` and `/webui`, from the address of the pack.
    { name: 'webui', step: get('/..', 302) },
    { name: 'webui-no-slash', step: get('/../../webui', 302) },
  ]),
  // readRule's, and the last: a page that has changed stops what comes after it.
  on('page', 'c001', []),
];

/**
 * In the situation `page`, records what the rule of the general state answers: the one of the real
 * federator's page, and BBUI's for the lab, which has no such page.
 */
export async function readRule(
  c: Client,
  { name }: Situation<Client>,
  host: string
): Promise<void> {
  if (name !== 'page') return;
  const state =
    c.side === 'real'
      ? answersOf(await c.text('/'), await c.text('/static/bluebanquise-webui.js'))
      : BBUI_ANSWERS;
  c.seen.push({ case: 'page/rule', part: 'answer', host, body: { state } });
}

/** With the rule: a run where neither side read it would show no difference. */
export const expectedOf = (situations: Situation<Client>[]): Map<string, Expected> =>
  expectedCases(situations).set('page/rule', { parts: ['answer'] });
