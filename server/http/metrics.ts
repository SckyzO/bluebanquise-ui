import type { Tool } from '../relay/paths';

export type Route =
  'page' | 'asset' | 'config' | 'api' | 'relay' | 'healthz' | 'readyz' | 'metrics' | 'other';

export type Metrics = {
  count(route: Route, code: number): void;
  countRelay(tool: Tool, code: number): void;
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
  return {
    count: http.count,
    countRelay: relay.count,
    // The demo has no relay: it does not show a counter that never moves.
    render: () => http.render() + (relay.empty() ? '' : relay.render()),
  };
}
