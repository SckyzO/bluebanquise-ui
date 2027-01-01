// The words that the places of the news share.
import { countText } from '../../data/clusterSize';
import { fold } from '../../data/nodeset';
import type { NewIssue } from '../../pages/operations/handover';
import { isLongSet } from '../table/pageOf';

/** Now, with "New" on what began since the visit. */
export const SINCE_VISIT = '/operations?since=visit';

/** "4 more issues". */
export const moreText = (more: number) =>
  `${countText(more)} more ${more === 1 ? 'issue' : 'issues'}`;

/** The nodes of an issue: how many they are when their names take more than `max` characters. */
export function nodesText({ hosts }: NewIssue, max: number): { text: string; set: string } {
  const set = fold(hosts);
  return { set, text: isLongSet(hosts, set, max) ? `${countText(hosts.length)} nodes` : set };
}
