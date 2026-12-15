export const HOST_TABS = [
  'overview',
  'probes',
  'metrics',
  'jobs',
  'events',
  'logs',
  'console',
  'inventory',
] as const;

export type HostTab = (typeof HOST_TABS)[number];

/** The tab of the `tab` parameter: anything unknown, or missing, is the Overview. */
export function hostTabOf(param: string | null): HostTab {
  return HOST_TABS.find((tab) => tab === param) ?? 'overview';
}

/** The parameters with this tab chosen. The Overview is the default, so it has no parameter. */
export function withTab(params: URLSearchParams, tab: HostTab): URLSearchParams {
  const next = new URLSearchParams(params);
  if (tab === 'overview') next.delete('tab');
  else next.set('tab', tab);
  return next;
}
