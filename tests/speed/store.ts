// What BBUI's store holds when it is measured, written through its API as a page does.
import { fold } from '../../src/data/nodeset';
import type { SlurmHosts } from '../../src/data/wire';
import { API, must } from './ask';
import { hostsOf, type Site } from './sites';

/** How many notes, and how many nodes claimed at most: a small cluster has fewer that are out. */
export type Fill = { notes: number; claimed: number };
/** A busy day, for the pages. */
export const DAY: Fill = { notes: 200, claimed: 300 };

/** How many claimed nodes share the notes on claimed ones: as few as a small cluster has out. */
export const TALKED_ABOUT = 5;

/** Nodes out of production alone: the worker ends the claims on the others. */
async function nodesToClaim(site: Site, most: number): Promise<string[]> {
  const { text } = await must(site.url, { path: '/webui/slurm/api/hosts' });
  const { hosts } = JSON.parse(text()) as SlurmHosts;
  return hosts.flatMap(({ host, state }) => (state === 'ok' ? [] : [host])).slice(0, most);
}

/**
 * Claims nodes, then writes notes, one in four on one of the first `TALKED_ABOUT` claimed. Gives the
 * nodes claimed, and the time of each note, ms.
 */
export async function fillStore(site: Site, { notes, claimed: most }: Fill) {
  const claimed = await nodesToClaim(site, most);
  for (let i = 0; i < claimed.length; i += 10) {
    const body = JSON.stringify({ hosts: fold(claimed.slice(i, i + 10)), take_over: false });
    const user = i % 20 === 0 ? 'mlefevre' : 'jdoe';
    await must(site.bbui, { method: 'PUT', path: `${API}/claims`, body }, user);
  }
  if (claimed.length < TALKED_ABOUT) throw new Error(`Only ${claimed.length} nodes are out`);
  const hosts = await hostsOf(site);
  const taken: number[] = [];
  for (let i = 0; i < notes; i++) {
    const host = i % 4 === 0 ? claimed[(i / 4) % TALKED_ABOUT] : hosts[(i * 7919) % hosts.length];
    const body = JSON.stringify({ hosts: host, text: `Checked, note ${i} of the measure` });
    taken.push((await must(site.bbui, { method: 'POST', path: `${API}/notes`, body })).ms);
  }
  return { claimed, taken };
}
