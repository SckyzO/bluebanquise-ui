import type { HostDetail, ProbeResult } from '../../data/model';

const NO_OUTPUT = 'The drift check failed and printed nothing.';

/** What the drift probe reported, one finding per line of its output. */
export function findingsOf(output: string): string[] {
  const lines = output.split('\n').filter((line) => line.trim() !== '');
  return lines.length > 0 ? lines : [NO_OUTPUT];
}

/** The drift check as the last pass left it; undefined for a host that has none. */
export function driftOf({
  config,
  lastProbe,
  probes,
}: NonNullable<HostDetail['supervision']>): Pick<ProbeResult, 'ok' | 'output'> | undefined {
  const drift = probes.find((p) => p.id === 'drift');
  // With no configuration, a host never probed may have one: nothing says that it has not.
  if (drift === undefined && config === null && lastProbe === null) return { ok: null, output: '' };
  return drift;
}

/**
 * Whether the pass skipped the drift check: it runs over SSH, and behind a failed gate the pack
 * marks it as an error with nothing compared.
 */
export const driftSkipped = ({ probes }: NonNullable<HostDetail['supervision']>): boolean =>
  probes.some((p) => p.id === 'ssh' && p.ok === false);
