import { SiteError } from './site';

// The links the control page offers to the lab's tools: the demo profile publishes them and
// gives their URLs; the test profile sets none.

export type Links = {
  grafana: string | null;
  prometheus: string | null;
  alertmanager: string | null;
};

function link(env: Record<string, string | undefined>, name: string): string | null {
  const value = env[name];
  if (value === undefined || value === '') return null;
  let protocol: string | null = null;
  try {
    protocol = new URL(value).protocol;
  } catch {
    // Not a URL at all: refused below, like any other value.
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new SiteError(`${name} must be an http URL, got "${value}"`);
  }
  return value;
}

export function readLinks(env: Record<string, string | undefined>): Links {
  return {
    grafana: link(env, 'LAB_LINK_GRAFANA'),
    prometheus: link(env, 'LAB_LINK_PROMETHEUS'),
    alertmanager: link(env, 'LAB_LINK_ALERTMANAGER'),
  };
}
