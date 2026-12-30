// The part `server`: what a request costs BBUI's server, asked alone, then by 20 readers at the same
// instant, which is the worst case and not the usual one.
import { DEFAULT_KPI_EXPRESSIONS } from '../../src/config';
import { fold } from '../../src/data/nodeset';
import { GPU_INVENTORY } from '../../src/data/promql';
import { API, must, READERS, RELAY, type Ask } from './ask';
import { cpuMs, memoryMb, row } from './bbui';
import type { Row } from './report';
import { countsOf, wait, type Site } from './sites';
import { fillStore, TALKED_ABOUT, type Fill } from './store';

/** The requests of a row are made by batches: each gives the processor time of one request. */
const BATCHES = 5;
const A_BATCH = 6;
const BURSTS = 10;
const WARM_UP = 5;
/** How long BBUI gives the readers the same jobs, and a little more (server/relay/slurmrestd.ts). */
const JOBS_SHARED_MS = 15_500;
const JOBS_ASKED = 3;
/** A week of a busy site. */
const WEEK: Fill = { notes: 2000, claimed: 300 };
const UNCHANGED = 'Board, not changed';

export const SERVER_SETTINGS = {
  alone: BATCHES * A_BATCH,
  readers: READERS,
  bursts: BURSTS,
  ...WEEK,
};

/** What the Overview and Operations ask BBUI for, by the name of the table. */
function readsOf(claimed: readonly string[]): { name: string; ask: Ask; direct?: string }[] {
  const at = Math.floor(Date.now() / 15_000) * 15;
  const midnight = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  const relay = (tool: string, path: string, params?: Record<string, string>) => {
    const query = params === undefined ? '' : `?${new URLSearchParams(params)}`;
    return {
      ask: { path: `${RELAY}/${tool}/${path}${query}` },
      direct: `/tools/${tool}/${path}${query}`,
    };
  };
  const search = (path: string, body: unknown): { ask: Ask } => ({
    ask: { method: 'POST', path: `${API}/${path}/search`, body: JSON.stringify(body) },
  });
  const since = new Date(Date.now() - 7 * 24 * 3_600_000).toISOString();
  return [
    { name: 'Alerts, Alertmanager', ...relay('alertmanager', 'api/v2/alerts') },
    { name: 'Silences', ...relay('alertmanager', 'api/v2/silences') },
    { name: 'Alerts, Prometheus', ...relay('prometheus', 'api/v1/alerts') },
    {
      name: 'Rules',
      ...relay('prometheus', 'api/v1/rules', { type: 'alert', exclude_alerts: 'true' }),
    },
    {
      name: 'GPUs of the cluster',
      ...relay('prometheus', 'api/v1/query', { query: GPU_INVENTORY }),
    },
    {
      name: 'Curve of a tile',
      ...relay('prometheus', 'api/v1/query_range', {
        query: DEFAULT_KPI_EXPRESSIONS.clusterPower,
        start: String(at - 1800),
        end: String(at),
        step: '5',
      }),
    },
    {
      name: 'Actions of the packs, Loki',
      ...relay('loki', 'loki/api/v1/query_range', {
        query: '{job="syslog", app=~"bluebanquise-.*-api"} |= "AUDIT"',
        since: '86400s',
        limit: '1000',
      }),
    },
    { name: 'Jobs, as kept 15 s', ask: { path: `${RELAY}/slurmrestd/jobs` } },
    { name: 'Who is logged in', ask: { path: `${API}/me` } },
    { name: 'Board', ask: { path: `${API}/board?today=${encodeURIComponent(midnight)}` } },
    {
      name: 'Journal, a page',
      ...search('journal', { since, offset: 0, limit: 50 }),
    },
    {
      name: 'Records of the nodes out',
      ...search('records', { hosts: fold([...claimed]) }),
    },
    {
      name: `Thread of ${TALKED_ABOUT} nodes`,
      ...search('thread', { hosts: fold(claimed.slice(0, TALKED_ABOUT)), since }),
    },
  ];
}

async function measureSite(site: Site): Promise<Row[]> {
  const { bbui } = site;
  const rows: Row[] = [];
  rows.push(row('BBUI', 'memory at the start', 'MB', [memoryMb('VmRSS')]));

  // The first request of a user pays for the check of the password; BBUI remembers it after.
  const logins: number[] = [];
  for (const user of ['alice', 'jdoe', 'mlefevre', 'akim']) {
    logins.push((await must(bbui, { path: `${API}/me` }, user)).ms);
  }
  rows.push(row('First login of a user', 'alone', 'ms', logins));

  const { claimed, taken: notes } = await fillStore(site, WEEK);
  rows.push(row('A note saved', 'alone', 'ms', notes));

  /** `times` requests in a row, and the processor time of each. */
  async function alone(ask: Ask, times: number) {
    const taken: number[] = [];
    let bytes = 0;
    const before = cpuMs();
    for (let i = 0; i < times; i++) {
      const answer = await must(bbui, ask);
      taken.push(answer.ms);
      bytes = answer.bytes;
    }
    return { taken, bytes, cpu: (cpuMs() - before) / times };
  }

  const jobs: Ask = { path: `${RELAY}/slurmrestd/jobs` };
  const fresh = { ms: [] as number[], cpu: [] as number[] };
  let jobsAt = -Infinity;
  /** The jobs as BBUI asks slurmrestd for them again, once what it kept is too old. */
  async function freshJobs() {
    if (fresh.ms.length === JOBS_ASKED || performance.now() - jobsAt < JOBS_SHARED_MS) return;
    const { taken, cpu } = await alone(jobs, 1);
    jobsAt = performance.now();
    fresh.ms.push(...taken);
    fresh.cpu.push(cpu);
  }

  rows.push(row('Records of the nodes out', 'nodes', '', [claimed.length]));

  const reads = readsOf(claimed);
  const board = reads.find(({ name }) => name === 'Board')!.ask;
  for (const { name, ask: asked, direct } of [
    ...reads,
    { name: UNCHANGED, ask: board, direct: undefined },
  ]) {
    await freshJobs();
    let ask = asked;
    if (name === UNCHANGED) {
      // The tag of the board changes with the minute: not within this one.
      const left = 60_000 - (Date.now() % 60_000);
      if (left < 15_000) await wait(left + 100);
      const { etag = '' } = await must(bbui, board);
      ask = { ...board, headers: { 'if-none-match': etag } };
      const { status } = await must(bbui, ask);
      if (status !== 304) throw new Error(`The board, not changed, answered ${status}`);
    }
    await alone(ask, WARM_UP);
    const taken: number[] = [];
    const cpu: number[] = [];
    let bytes = 0;
    for (let i = 0; i < BATCHES; i++) {
      const batch = await alone(ask, A_BATCH);
      taken.push(...batch.taken);
      cpu.push(batch.cpu);
      bytes = batch.bytes;
    }
    // BBUI may have asked slurmrestd again during its row.
    if (asked.path === jobs.path) jobsAt = performance.now();
    rows.push(row(name, 'alone', 'ms', taken));
    if (direct !== undefined) {
      const straight: number[] = [];
      for (let i = 0; i < taken.length; i++)
        straight.push((await must(site.url, { path: direct })).ms);
      rows.push(row(name, 'of which the stand-in', 'ms', straight));
    }
    const last: number[] = [];
    const burstCpu: number[] = [];
    for (let i = 0; i < BURSTS; i++) {
      const before = cpuMs();
      const answers = await Promise.all(Array.from({ length: READERS }, () => must(bbui, ask)));
      last.push(Math.max(...answers.map((answer) => answer.ms)));
      burstCpu.push((cpuMs() - before) / READERS);
    }
    rows.push(row(name, `${READERS} at once, the last answer`, 'ms', last));
    rows.push(row(name, 'processor', 'ms', cpu));
    rows.push(row(name, `processor, ${READERS} at once`, 'ms', burstCpu));
    rows.push(row(name, 'answer', 'KB', [bytes / 1024]));
  }
  while (fresh.ms.length < JOBS_ASKED) {
    await wait(Math.max(0, JOBS_SHARED_MS - (performance.now() - jobsAt)));
    await freshJobs();
  }
  rows.push(row('Jobs, asked to slurmrestd', 'alone', 'ms', fresh.ms));
  rows.push(row('Jobs, asked to slurmrestd', 'processor', 'ms', fresh.cpu));

  await wait(2000);
  rows.push(row('BBUI', 'memory after', 'MB', [memoryMb('VmRSS')]));
  rows.push(row('BBUI', 'memory at most', 'MB', [memoryMb('VmHWM')]));
  await countsOf(site);
  return rows;
}

export async function measureServer(sites: readonly Site[]): Promise<Row[][]> {
  const all: Row[][] = [];
  for (const site of sites) all.push(await measureSite(site));
  return all;
}
