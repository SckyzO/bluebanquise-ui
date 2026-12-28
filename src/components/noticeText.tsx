import type { ReactNode } from 'react';
import { namesText, shortSets } from '../data/nodeset';

/**
 * What the notice of an action says under its title: `text`, and over it, on several nodes, which
 * ones. A long set is cut there, and in `text`: a refusal can name every node. The title names a
 * node alone, and counts more (`noticeTitle`).
 */
export function noticeText(hosts: string[], text: ReactNode): ReactNode {
  const said = typeof text === 'string' ? shortSets(text) : text;
  if (hosts.length < 2) return said;
  return (
    <>
      <span className="block font-mono">{namesText(hosts)}</span> {said}
    </>
  );
}
