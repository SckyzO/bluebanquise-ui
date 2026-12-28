import { TriangleAlert } from 'lucide-react';

/** Names the hosts of a link that are not in the inventory. The sign is for the eye: the text says it. */
export function GoneNote({
  id,
  text,
  className,
}: {
  id?: string;
  text: string;
  className: string;
}) {
  return (
    <p
      id={id}
      className={`flex items-start gap-1.5 wrap-anywhere text-(--color-text-secondary) ${className}`}
    >
      {/* As high as one line, which centers it on the first when the text wraps. */}
      <TriangleAlert
        aria-hidden
        className="h-lh w-3.5 shrink-0 text-amber-700 dark:text-amber-400"
      />
      <span>{text}</span>
    </p>
  );
}
