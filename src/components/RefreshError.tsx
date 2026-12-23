/**
 * Beside a chart or a value that stays on screen though its last refresh failed: what the tool
 * answered. Nothing when `error` is null.
 */
export function RefreshError({
  error,
  className = '',
}: {
  error: string | null;
  className?: string;
}) {
  if (error === null) return null;
  // A span: the sub line of a KpiCard is a paragraph.
  return (
    <span className={`block text-xs wrap-anywhere text-amber-700 dark:text-amber-400 ${className}`}>
      {`Could not refresh: ${error}`}
    </span>
  );
}
