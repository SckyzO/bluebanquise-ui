import type { ProbeTest } from '../../data/checks';

/** "0.6 s", "10 s". */
export const tookText = (ms: number): string =>
  `${ms < 10_000 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)} s`;

/** "exit code 2, in 0.6 s" */
export const exitText = ({ exitCode, tookMs }: ProbeTest): string =>
  `${exitCode === null ? 'no exit code' : `exit code ${exitCode}`}, in ${tookText(tookMs)}`;
