import type { Tool } from '../relay/paths';

export type Route =
  'page' | 'asset' | 'config' | 'api' | 'relay' | 'healthz' | 'readyz' | 'metrics' | 'other';

/** The worker as it is now. `lastTick`: ms, null before the first. */
export type WorkerMetrics = {
  leader: boolean;
  lastTick: number | null;
  /** By source, the reads that gave nothing since the start. */
  readErrors: readonly (readonly [source: string, count: number])[];
};

export type Metrics = {
  count(route: Route, code: number): void;
  countRelay(tool: Tool, code: number): void;
  /** The store's revision, as last read or left by a write. */
  setRevision(value: number): void;
  /** `read` gives the worker at each render. Without it, nothing is shown of a worker. */
  watchWorker(read: () => WorkerMetrics): void;
  render(): string;
};

// A counter by one label and a status code, in the Prometheus text format.
function createCounter(name: string, label: string, help: string) {
  const counts = new Map<string, number>();
  return {
    empty: () => counts.size === 0,
    count(value: string, code: number) {
      const key = `${value}\0${code}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    },
    render() {
      const lines = [...counts]
        .map(([key, total]) => {
          const [value = '', code = ''] = key.split('\0');
          return { value, code: Number(code), total };
        })
        .sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : a.code - b.code))
        .map(({ value, code, total }) => `${name}{${label}="${value}",code="${code}"} ${total}\n`);
      return `# HELP ${name} ${help}\n# TYPE ${name} counter\n${lines.join('')}`;
    },
  };
}

/** Nothing for null: a 0 would pass for a value. */
const gauge = (name: string, help: string, value: number | null): string =>
  value === null ? '' : `# HELP ${name} ${help}\n# TYPE ${name} gauge\n${name} ${value}\n`;

function renderWorker({ leader, lastTick, readErrors }: WorkerMetrics): string {
  const errors = 'bbui_pack_read_errors_total';
  const lines = readErrors.map(([source, count]) => `${errors}{pack="${source}"} ${count}\n`);
  return (
    gauge(
      'bbui_worker_leader',
      'Whether this server does the work of the store: 1, else 0.',
      Number(leader)
    ) +
    gauge(
      'bbui_worker_last_tick_timestamp_seconds',
      'When the worker last ended a tick.',
      lastTick === null ? null : lastTick / 1000
    ) +
    `# HELP ${errors} Reads of the worker that gave nothing, by source.\n` +
    `# TYPE ${errors} counter\n${lines.join('')}`
  );
}

// The counters are kept in memory: they restart at zero with the process.
export function createMetrics(): Metrics {
  const http = createCounter(
    'bbui_http_requests_total',
    'route',
    'HTTP requests answered, by route and status code.'
  );
  const relay = createCounter(
    'bbui_relay_requests_total',
    'tool',
    'Requests to the relay, by tool and status code answered.'
  );
  let revision: number | null = null;
  let readWorker: (() => WorkerMetrics) | null = null;
  return {
    count: http.count,
    countRelay: relay.count,
    setRevision: (value) => void (revision = value),
    watchWorker: (read) => void (readWorker = read),
    // The demo has no relay and no store: it does not show a counter that never moves, nor a
    // revision nobody read.
    render: () =>
      http.render() +
      (relay.empty() ? '' : relay.render()) +
      gauge(
        'bbui_store_revision',
        'Revision of the store: each write that changes it adds one.',
        revision
      ) +
      (readWorker === null ? '' : renderWorker(readWorker())),
  };
}
