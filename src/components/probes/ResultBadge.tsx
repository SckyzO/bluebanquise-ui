import { Badge } from '@sckyzo/cosmos-react';
import type { Tried } from '../../data/packTrial';

/** What a test found, in the words of a host's list of probes. */
export function ResultBadge({ row: { test, error } }: { row: Tried }) {
  if (error !== null) return <Badge intent="neutral">No result</Badge>;
  if (test === null) return <Badge intent="info">Running</Badge>;
  if (test.ok === null) return <Badge intent="warning">Not checked</Badge>;
  return test.ok ? <Badge intent="success">OK</Badge> : <Badge intent="danger">Critical</Badge>;
}
