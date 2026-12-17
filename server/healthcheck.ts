import type { Settings } from './settings';

// The address to probe: a wildcard listener answers on loopback.
function target(host: string): string {
  if (host === '0.0.0.0' || host === '::') return '127.0.0.1';
  return host.includes(':') ? `[${host}]` : host;
}

export async function healthcheck({ host, port }: Settings): Promise<boolean> {
  try {
    const res = await fetch(`http://${target(host)}:${port}/healthz`, {
      signal: AbortSignal.timeout(2000),
    });
    return res.status === 200;
  } catch {
    // Not answering is the result this check reports, not an error to pass on.
    return false;
  }
}
