import type { HostDetail, ProbeResult } from '../../data/model';

const SKIPPED = 'Skipped: ';

/** What the drift check found, one finding per line of its output. */
export const findingsOf = (output: string): string[] =>
  output.split('\n').filter((line) => line.trim() !== '');

/**
 * What a check that compared nothing says: that it did not run, when the pass skipped it, else that
 * it could not compare; and why, in the words of the pack.
 */
export function notComparedText(output: string): { what: string; why: string } {
  return output.startsWith(SKIPPED)
    ? { what: 'did not run', why: output.slice(SKIPPED.length) }
    : { what: 'could not compare', why: output.trim() || 'It failed and printed nothing.' };
}

/** The drift check as the last pass left it; undefined for a host that has none. */
export function driftOf({
  config,
  lastProbe,
  probes,
}: NonNullable<HostDetail['supervision']>):
  Pick<ProbeResult, 'ok' | 'output' | 'notCompared'> | undefined {
  const drift = probes.find((p) => p.id === 'drift');
  // With no configuration, a host never probed may have one: nothing says that it has not.
  if (drift === undefined && config === null && lastProbe === null) return { ok: null, output: '' };
  return drift;
}
