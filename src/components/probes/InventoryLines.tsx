import { CodeBlock } from '@sckyzo/cosmos-react';
import type { InventoryPiece } from '../../data/probeLines';
import { CopyButton } from '../CopyButton';

const VARIABLE = 'bluebanquise_supervision_checks';
const ROLE = 'bluebanquise_supervision';

/** A sentence with the names in it, of groups, variables or arguments, in the mono font. */
export function MonoNames({ text, names }: { text: string; names: readonly string[] }) {
  const written = [...new Set(names)]
    .filter((name) => name !== '')
    // The longest first: one name may start another.
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (written.length === 0) return text;
  // With one group in the expression, split() gives the names at the odd places.
  const parts = text.split(new RegExp(`(?<![\\w-])(${written.join('|')})(?![\\w-])`));
  return parts.map((part, i) =>
    i % 2 === 0 ? (
      part
    ) : (
      <span key={i} className="font-mono wrap-anywhere">
        {part}
      </span>
    )
  );
}

/** A block to show; `copyable` when it has a button of its own. */
export type LinesBlock = { name: string; piece: InventoryPiece; copyable: boolean };

/** Step 4 once the lines are there: the blocks, where they go, and how to take them back. */
export function InventoryLines({
  blocks,
  takeBack,
  newGroup,
  names,
  onCopy,
}: {
  blocks: LinesBlock[];
  takeBack: string;
  /** Whether the first block is a group made for some hosts, which goes in a file of its own. */
  newGroup: boolean;
  /** What the notes write in the mono font. */
  names: string[];
  onCopy(done: boolean): void;
}) {
  const notes = [
    `Put ${newGroup ? "the probe's lines" : 'them'} in the file where your site already sets ${VARIABLE}, indented as that file is. Never set it in a second file: Ansible keeps only one, and the probes of the other are gone.`,
    // Several groups may have the same note: it is given once.
    ...new Set(blocks.flatMap(({ piece }) => piece.note ?? [])),
    `Then apply the ${ROLE} role on the management host. Its probe daemon restarts, and a pass of every host starts at once.`,
    takeBack,
  ];
  return (
    <>
      {blocks.map(({ name, piece, copyable }) => (
        <div key={name} role="group" aria-label={name} className="relative">
          <CodeBlock
            code={piece.code}
            filename={piece.file}
            showCopy={false}
            wrap={false}
            highlightLines={piece.marked === null ? undefined : [piece.marked.join('-')]}
            // The header is as high with a button over its end as without; the name stops before it.
            className={`[&>div:first-child]:min-h-10 [&>div:first-child]:font-mono ${copyable ? '[&>div:first-child]:pe-24' : ''}`}
          />
          {copyable && (
            <CopyButton
              text={piece.copy}
              label="Copy"
              variant="secondary"
              size="xs"
              className="absolute inset-e-2 top-1.5"
              onCopy={onCopy}
            />
          )}
        </div>
      ))}
      {notes.map((note) => (
        <p key={note} className="text-sm text-(--color-text-secondary)">
          <MonoNames text={note} names={[VARIABLE, `${VARIABLE}:`, 'probes:', ROLE, ...names]} />
        </p>
      ))}
    </>
  );
}
