import { Input } from '@sckyzo/cosmos-react';
import { useId, useMemo, useState } from 'react';
import type { Snapshot } from '../../data/model';
import { readNodeset } from '../../data/nodeset';
import { useSnapshot } from '../../data/source';
import { GoneNote } from './GoneNote';
import { inInventory, parseNodesParam } from './hostRows';
import { andList, goneText, linkText, namesText, shorten } from './nodesText';

const selectHosts = (s: Snapshot) => s.hosts;
const selectListRead = (s: Snapshot) => s.reads.inventory.asOf !== null;

/** Why the list cannot be filtered on this set. `known` is null before the host list is read. */
function problemOf(
  read: ReturnType<typeof readNodeset>,
  known: ReadonlySet<string> | null
): string | undefined {
  if ('error' in read) return shorten(read.error);
  return known === null ? undefined : (goneText(read.hosts, known) ?? undefined);
}

/** The hosts of a set that the list is filtered on, or null when it filters nothing. */
function appliedOf(set: string, known: ReadonlySet<string> | null): string[] | null {
  return known === null ? null : inInventory(parseNodesParam(set), known);
}

/** `problem`, and what still filters the list, which the field no longer shows. */
const withApplied = (problem: string, applied: string[]) =>
  andList(problem, `still shows ${applied.length === 0 ? 'no host' : namesText(applied)}`);

/**
 * The node set that the list is filtered on. It is applied on Enter and on leaving the field, as a
 * set half typed reads as an error. One that is wrong is kept in the field with the reason under it
 * and the set that the list still shows, and `onChange` is not called. A link may carry a wrong
 * `value`. With one that does not parse, the list shows every host. With one that names hosts out of
 * the inventory, it shows the others, and the field names those: an error only when no host is left.
 */
export function NodesField({
  value,
  onChange,
}: {
  value: string;
  onChange: (set: string) => void;
}) {
  const hosts = useSnapshot(selectHosts);
  const listRead = useSnapshot(selectListRead);
  const known = useMemo(
    () => (listRead ? new Set(hosts.map((h) => h.name)) : null),
    [hosts, listRead]
  );
  // `tried` is the last text that was applied or came from the address: a reason is only said of it.
  const [field, setField] = useState({ value, text: value, tried: value });
  // The back button, a saved filter or a link.
  if (field.value !== value) setField({ value, text: value, tried: value });
  // Read apart: a new host list does not read the set again.
  const tried = useMemo(() => readNodeset(field.tried), [field.tried]);
  const { problem, works } = useMemo(() => {
    const why = problemOf(tried, known);
    const applied = why === undefined ? null : appliedOf(value, known);
    if (why === undefined || applied === null) return { problem: why, works: false };
    // The set of the address itself, not one just typed over it.
    if (field.tried.trim() === value.trim() && known !== null && 'hosts' in tried) {
      return { problem: linkText(tried.hosts, known) ?? undefined, works: applied.length > 0 };
    }
    return { problem: withApplied(why, applied), works: false };
  }, [tried, known, value, field.tried]);
  const reason = field.text === field.tried ? problem : undefined;
  const note = works ? reason : undefined;
  const noteId = useId();

  const apply = () => {
    const text = field.text.trim();
    setField({ value, text, tried: text });
    if (text !== value.trim() && problemOf(readNodeset(text), known) === undefined) onChange(text);
  };

  return (
    // The reason may have long words, as a set has no space. It shows whole: what it takes from the
    // sets is bounded.
    <div className="w-65 wrap-anywhere" title={reason}>
      <Input
        aria-label="Nodes"
        className="font-mono"
        placeholder="Nodes, like c[001-032]"
        autoComplete="off"
        spellCheck={false}
        error={works ? undefined : reason}
        aria-describedby={note === undefined ? undefined : noteId}
        value={field.text}
        onChange={(e) => setField({ ...field, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply();
        }}
        onBlur={apply}
      />
      {note !== undefined && <GoneNote id={noteId} text={note} className="mt-1 text-xs" />}
      {/* The field has its reason as description, which nobody hears once they have left it. */}
      <p role="status" className="sr-only">
        {reason ?? ''}
      </p>
    </div>
  );
}
