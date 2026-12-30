import { CodeBlock } from '@sckyzo/cosmos-react';
import { CopyButton } from '../CopyButton';

/** Lines to copy, under the name of their file; `copy` is what its button gives, null for none. */
export function CopyBlock({
  name,
  file,
  code,
  marked = null,
  copy,
  onCopy,
}: {
  name: string;
  file: string;
  code: string;
  /** The lines to show apart, counted from 1, both ends in. */
  marked?: [first: number, last: number] | null;
  copy: string | null;
  onCopy(done: boolean): void;
}) {
  return (
    <div role="group" aria-label={name} className="relative">
      <CodeBlock
        code={code}
        filename={file}
        showCopy={false}
        wrap={false}
        highlightLines={marked === null ? undefined : [marked.join('-')]}
        // The header is as high with a button over its end as without; the name stops before it.
        className={`[&>div:first-child]:min-h-10 [&>div:first-child]:font-mono ${copy === null ? '' : '[&>div:first-child]:pe-24'}`}
      />
      {copy !== null && (
        <CopyButton
          text={copy}
          label="Copy"
          variant="secondary"
          size="xs"
          className="absolute inset-e-2 top-1.5"
          onCopy={onCopy}
        />
      )}
    </div>
  );
}
