// The sites under measure, one for each size: BBUI and the stand-in in front of it (site.ts).
import { SIZES, type Size } from './report';

export type Counts = Record<string, { requests: number; bytes: number }>;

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

async function control(site: Site, path: string): Promise<unknown> {
  const answer = await fetch(`${site.url}/speed/${path}`);
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return answer.json();
}

/** Skips `ms` of the site's time, and plays the world up to there. */
export const advance = (site: Site, ms: number) => control(site, `advance?ms=${ms}`);

export const hostsOf = (site: Site) => control(site, 'hosts') as Promise<string[]>;

/**
 * What was asked since the last call, by who was asked. A question that the stand-in could not answer
 * ends the run: its figures would be those of an error.
 */
export async function countsOf(site: Site): Promise<Counts> {
  const { counts, unknown } = (await control(site, 'counts?reset')) as {
    counts: Counts;
    unknown: string[];
  };
  if (unknown.length > 0) {
    throw new Error(`The stand-in has no answer to:\n${unknown.join('\n')}`);
  }
  return counts;
}
