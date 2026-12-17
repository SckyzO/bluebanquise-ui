export type Route = 'page' | 'asset' | 'config' | 'healthz' | 'metrics' | 'other';

export type Metrics = {
  count(route: Route, code: number): void;
  render(): string;
};

const HEADER =
  '# HELP bbui_http_requests_total HTTP requests answered, by route and status code.\n' +
  '# TYPE bbui_http_requests_total counter\n';

// One counter in the Prometheus text format, kept in memory: it restarts at zero with the process.
export function createMetrics(): Metrics {
  const counts = new Map<string, number>();
  return {
    count(route, code) {
      const key = `${route}\0${code}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    },
    render() {
      const lines = [...counts]
        .map(([key, total]) => {
          const [route = '', code = ''] = key.split('\0');
          return { route, code: Number(code), total };
        })
        .sort((a, b) => (a.route < b.route ? -1 : a.route > b.route ? 1 : a.code - b.code))
        .map(
          ({ route, code, total }) =>
            `bbui_http_requests_total{route="${route}",code="${code}"} ${total}\n`,
        );
      return HEADER + lines.join('');
    },
  };
}
