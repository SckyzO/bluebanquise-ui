import type { Level } from '../auth/users';

export type Tool = 'alertmanager' | 'prometheus' | 'loki' | 'slurmrestd';

/** The tools as the errors and the logs name them. */
export const TOOL_NAMES: Record<Tool, string> = {
  alertmanager: 'Alertmanager',
  prometheus: 'Prometheus',
  loki: 'Loki',
  slurmrestd: 'slurmrestd',
};

// Everything the relay may ask for. Whole paths, matched as they came: a dot segment, an encoded
// slash or a doubled one is not on the list, so it never reaches a tool.
const ROUTES: readonly { tool: Tool; path: RegExp; level: Level }[] = [
  { tool: 'alertmanager', path: /^api\/v2\/(?:alerts|silences)$/, level: 'viewer' },
  { tool: 'prometheus', path: /^api\/v1\/(?:query|query_range|alerts|rules)$/, level: 'viewer' },
  {
    tool: 'loki',
    path: /^loki\/api\/v1\/(?:query_range|label\/[A-Za-z_][A-Za-z0-9_]*\/values)$/,
    level: 'operator',
  },
  { tool: 'slurmrestd', path: /^jobs$/, level: 'operator' },
];

/** `rest` is what follows `/relay/`, as it came: nothing is decoded. null is a 404. */
export function relayRoute(rest: string): { tool: Tool; path: string; level: Level } | null {
  const slash = rest.indexOf('/');
  const name = rest.slice(0, slash);
  const path = rest.slice(slash + 1);
  const route = ROUTES.find(({ tool }) => tool === name);
  return route?.path.test(path) ? { tool: route.tool, path, level: route.level } : null;
}
