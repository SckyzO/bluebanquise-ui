// The sites under measure, one for each size: BBUI and the stand-in in front of it (site.ts).
import { SIZES, type Size } from './report';

/** How many reads, by who was asked: `pack slurm`, `tool prometheus`. */
export type Counts = Record<string, number>;

export type Site = {
  size: Size;
  /** The stand-in: the packs, the tools, and BBUI behind it as behind Apache. */
  url: string;
  /** BBUI itself, with nothing in front. */
  bbui: string;
};

/** Those of $SPEED_SIZES. speed.sh names their containers after their size. */
export function sites(): Site[] {
  return (process.env.SPEED_SIZES ?? '').split(' ').map((text) => {
    const size = SIZES.find((s) => String(s) === text);
    if (size === undefined) throw new Error(`SPEED_SIZES has "${text}", not a size`);
    return { size, url: `http://site-${size}:8000`, bbui: `http://bbui-${size}:8080` };
  });
}

export const authorization = (user: string) =>
  `Basic ${Buffer.from(`${user}:${user}-lab`).toString('base64')}`;

const READY_MS = 60_000;

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves once the stand-in answers, and BBUI says that it can serve. */
export async function ready(site: Site): Promise<void> {
  const end = performance.now() + READY_MS;
  let last = 'no answer';
  while (performance.now() < end) {
    try {
      await hostsOf(site);
      const { status } = await fetch(`${site.bbui}/readyz`);
      if (status === 200) return;
      last = `answer ${status}`;
    } catch (error) {
      last = String(error);
    }
    await wait(200);
  }
  throw new Error(`BBUI at ${site.size} hosts is not ready after ${READY_MS / 1000} s: ${last}`);
}

async function control(site: Site, path: string): Promise<unknown> {
  const answer = await fetch(`${site.url}/speed/${path}`);
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return answer.json();
}

/** Skips `ms` of the site's time, and plays the world up to there. Gives the time of the site, ms. */
export const advance = async (site: Site, ms: number) =>
  ((await control(site, `advance?ms=${ms}`)) as { now: number }).now;

export const hostsOf = (site: Site) => control(site, 'hosts') as Promise<string[]>;

/**
 * What was asked since the last call. A question that the stand-in could not answer, or one that BBUI
 * failed on, ends the run: its figures would be those of an error.
 */
export async function countsOf(site: Site): Promise<Counts> {
  const { counts, faults } = (await control(site, 'counts?reset')) as {
    counts: Counts;
    faults: string[];
  };
  if (faults.length > 0) throw new Error(`Asked and not answered:\n${faults.join('\n')}`);
  return counts;
}
