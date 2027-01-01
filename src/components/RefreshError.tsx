import { TriangleAlert } from 'lucide-react';

/**
 * Beside a chart or a value that stays on screen though its last refresh failed: what the tool
 * answered. Or what a map lacks, when a pack gives nothing. Nothing when `error` is null.
 */
export function RefreshError({
  error,
  what = 'Could not refresh',
  className = '',
}: {
  error: string | null;
  what?: string;
  className?: string;
}) {
  if (error === null) return null;
  // Spans: the sub line of a KpiCard is a paragraph.
  return (
    <span
      className={`flex items-start gap-1 text-xs wrap-anywhere text-amber-700 dark:text-amber-400 ${className}`}
    >
      {/* As high as one line, which centers it on the first when the text wraps. */}
      <TriangleAlert aria-hidden className="h-lh w-3.5 shrink-0" />
      <span>{`${what}: ${error}`}</span>
    </span>
  );
}
