import { useId, type ReactNode } from 'react';
import { countText } from '../../data/clusterSize';

/** A line of a view by rack: its name and its count of nodes, then what it draws. */
export function LineRow({
  label,
  nodes,
  out,
  children,
}: {
  label: string;
  nodes: number;
  out: number;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div
      role="group"
      aria-labelledby={id}
      className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 max-sm:grid-cols-1"
    >
      <div className="self-start">
        <p id={id} className="font-mono text-xs font-semibold break-words">
          {label}
        </p>
        <p className="text-xs text-(--color-text-secondary)">
          {`${countText(nodes)} ${nodes === 1 ? 'node' : 'nodes'}`}
          {out > 0 && `, ${countText(out)} out`}
        </p>
      </div>
      {children}
    </div>
  );
}
