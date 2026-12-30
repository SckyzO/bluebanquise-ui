// BBUI's server as the parts `server` and `worker` see it: its process, read in /proc, which this
// container shares with BBUI's (speed.sh).
import { readdirSync, readFileSync } from 'node:fs';
import type { Row } from './report';

/** BBUI's server, the first process of the container this one shares. */
const BBUI = '/proc/1';

/** The processor time of BBUI since it started, every thread of it, ms. */
export function cpuMs(): number {
  const tasks = readdirSync(`${BBUI}/task`);
  const ns = tasks.map((task) =>
    Number(readFileSync(`${BBUI}/task/${task}/schedstat`, 'utf8').split(' ')[0])
  );
  return ns.reduce((sum, n) => sum + n, 0) / 1e6;
}

/** `VmRSS`, what BBUI holds now, or `VmHWM`, the most it has held, in MB. */
export const memoryMb = (field: 'VmRSS' | 'VmHWM') =>
  Number(new RegExp(`^${field}:\\s+(\\d+)`, 'm').exec(readFileSync(`${BBUI}/status`, 'utf8'))![1]) /
  1024;

export const row = (what: string, measure: string, unit: string, values: number[]): Row => ({
  what,
  measure,
  unit,
  values,
});
