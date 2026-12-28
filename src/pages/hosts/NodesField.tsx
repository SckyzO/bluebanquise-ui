import { Input } from '@sckyzo/cosmos-react';
import { useMemo, useState } from 'react';
import type { Snapshot } from '../../data/model';
import { fold, readNodeset } from '../../data/nodeset';
import { useSnapshot } from '../../data/source';

const selectHosts = (s: Snapshot) => s.hosts;
const selectListRead = (s: Snapshot) => s.reads.inventory.asOf !== null;

/** Why the list cannot be filtered on this text. `known` is null before the host list is read. */
function problemOf(text: string, known: ReadonlySet<string> | null): string | undefined {
  const read = readNodeset(text);
  if ('error' in read) return read.error;
  const missing = known === null ? [] : read.hosts.filter((name) => !known.has(name));
  return missing.length === 0 ? undefined : `Not in the inventory: ${fold(missing)}`;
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
  const problem = useMemo(() => problemOf(field.tried, known), [field.tried, known]);

  const apply = () => {
    const text = field.text.trim();
    setField({ value, text, tried: text });
    if (text !== value.trim() && problemOf(text, known) === undefined) onChange(text);
  };

  return (
    // The reason may be one long word: a set has no space.
    <div className="w-65 wrap-anywhere">
      <Input
        aria-label="Nodes"
        className="font-mono"
        placeholder="Nodes, like c[001-032]"
        autoComplete="off"
        spellCheck={false}
        error={field.text === field.tried ? problem : undefined}
        value={field.text}
        onChange={(e) => setField({ ...field, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply();
        }}
        onBlur={apply}
      />
    </div>
  );
}
