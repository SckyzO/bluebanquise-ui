import { Input } from '@sckyzo/cosmos-react';
import { useMemo, useState } from 'react';
import type { Snapshot } from '../../data/model';
import { fold, readNodeset } from '../../data/nodeset';
import { useSnapshot } from '../../data/source';

const selectHosts = (s: Snapshot) => s.hosts;
const selectListRead = (s: Snapshot) => s.reads.inventory.asOf !== null;

/** The most characters of a set that a reason says: a link can hold 2048, and name 10,000 hosts. */
const SAID_MAX = 60;
/** The hosts it names when it cannot say them all. */
const NAMED = 3;

// What a reason takes from the set has no space, and its own words are short.
const shorten = (reason: string) =>
  reason.replace(/\S+/g, (word) =>
    word.length <= SAID_MAX ? word : `${word.slice(0, SAID_MAX)}…${word.endsWith('"') ? '"' : ''}`
  );

function missingText(missing: string[]): string {
  const all = fold(missing);
  return all.length <= SAID_MAX || missing.length <= NAMED
    ? all
    : `${fold(missing.slice(0, NAMED))} and ${missing.length - NAMED} more`;
}

/** Why the list cannot be filtered on this set. `known` is null before the host list is read. */
function problemOf(
  read: ReturnType<typeof readNodeset>,
  known: ReadonlySet<string> | null
): string | undefined {
  if ('error' in read) return shorten(read.error);
  if (known === null) return undefined;
  const missing = [...new Set(read.hosts)].filter((name) => !known.has(name));
  return missing.length === 0
    ? undefined
    : shorten(`Not in the inventory: ${missingText(missing)}`);
}

/**
 * The node set that the list is filtered on. It is applied on Enter and on leaving the field, as a
 * set half typed reads as an error. One that is wrong is kept in the field with the reason under it,
 * and `onChange` is not called; so is a wrong `value`, which a link may carry.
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
  const problem = useMemo(() => problemOf(tried, known), [tried, known]);
  const reason = field.text === field.tried ? problem : undefined;

  const apply = () => {
    const text = field.text.trim();
    setField({ value, text, tried: text });
    if (text !== value.trim() && problemOf(readNodeset(text), known) === undefined) onChange(text);
  };

  return (
    // The reason may have long words, as a set has no space, and Cosmos draws it with no class of ours.
    <div className="w-65 wrap-anywhere [&_[id$='-msg']]:line-clamp-3" title={reason}>
      <Input
        aria-label="Nodes"
        className="font-mono"
        placeholder="Nodes, like c[001-032]"
        autoComplete="off"
        spellCheck={false}
        error={reason}
        value={field.text}
        onChange={(e) => setField({ ...field, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply();
        }}
        onBlur={apply}
      />
      {/* The field has its reason as description, which nobody hears once they have left it. */}
      <p role="status" className="sr-only">
        {reason ?? ''}
      </p>
    </div>
  );
}
