import type { ReactNode } from 'react';
import { namesText } from '../data/nodeset';

/**
 * What the notice of an action says under its title: `text`, and over it, on several nodes, which
 * ones, cut when the set is long. The title names a node alone, and counts more (`noticeTitle`).
 */
export function noticeText(hosts: string[], text: ReactNode): ReactNode {
  if (hosts.length < 2) return text;
  return (
    <>
      <span className="block font-mono">{namesText(hosts)}</span> {text}
    </>
  );
}
