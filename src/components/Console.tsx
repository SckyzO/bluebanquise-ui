import { LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import type { ConsoleLine } from '../data/model';

// A console line is plain text: its tone is the only thing the viewer needs to color it.
const LEVEL: Record<NonNullable<ConsoleLine['tone']>, string> = {
  dim: 'debug',
  ok: 'info',
  err: 'error',
};

/**
 * The conman console of a host: a terminal that follows the end of the log, and stays where the
 * reader scrolled to while new lines arrive ("Jump to latest" resumes it).
 */
export function Console({ lines, host }: { lines: ConsoleLine[]; host: string }) {
  const rows = useMemo<LogViewerProps['lines']>(
    () =>
      lines.map((line) => ({
        id: line.id,
        time: 0,
        level: line.tone === null ? undefined : LEVEL[line.tone],
        message: line.text,
      })),
    [lines]
  );
  return <LogViewer aria-label={`Console of ${host}`} lines={rows} columns={[]} height="20rem" />;
}
