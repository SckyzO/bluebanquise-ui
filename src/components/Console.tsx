import { Button, SearchInput, type LogViewerProps } from '@sckyzo/cosmos-react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { ConsoleLine } from '../data/model';
import { countText } from '../data/clusterSize';
import { escapeRegex } from '../data/logQuery';
import { LogLines } from './LogLines';
import { Panel } from './Panel';
import { useWindow } from './table/widths';

// A console line is plain text: its tone is the only thing the viewer needs to color it.
const LEVEL: Record<NonNullable<ConsoleLine['tone']>, string> = {
  dim: 'debug',
  ok: 'info',
  err: 'error',
};

/** The lines shown on a phone, where they are all in the page. */
const PHONE_LINES = 50;

/**
 * The conman console of a host: a terminal that follows the end of the log, and stays where the
 * reader scrolled to while new lines arrive ("Jump to latest" resumes it). The search goes from one
 * line that has the text to another, among the lines shown. `children`: over the lines.
 */
export function Console({
  lines,
  host,
  children,
}: {
  lines: ConsoleLine[];
  host: string;
  children?: ReactNode;
}) {
  const { phone } = useWindow();
  const box = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [follow, setFollow] = useState(true);
  /** The line the search is on: it stays on it when lines come and the oldest leave. */
  const [at, setAt] = useState<number | null>(null);
  const shown = useMemo(() => (phone ? lines.slice(-PHONE_LINES) : lines), [lines, phone]);
  const rows = useMemo<LogViewerProps['lines']>(
    () =>
      shown.map((line) => ({
        id: line.id,
        time: 0,
        level: line.tone === null ? undefined : LEVEL[line.tone],
        message: line.text,
      })),
    [shown]
  );
  const found = useMemo(() => {
    if (search === '') return [];
    // As the viewer reads it: the two must count the same lines.
    const text = new RegExp(escapeRegex(search), 'i');
    return shown.filter((line) => text.test(line.text));
  }, [shown, search]);
  const active = Math.max(
    0,
    found.findIndex((line) => line.id === at)
  );

  const step = (by: number) => {
    const next = found[(active + by + found.length) % found.length]!;
    setAt(next.id);
    // The viewer scrolls in its own window: on a phone, the page does.
    if (phone) {
      box.current
        ?.querySelector(`[data-index="${shown.indexOf(next)}"]:not([aria-hidden] *)`)
        ?.scrollIntoView({ block: 'center' });
    }
  };
  return (
    <Panel title="Console" sub="What conman wrote, read through Operation">
      <div ref={box} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput
            data-shortcut-filter=""
            className="w-full sm:w-60"
            aria-label="Find in the console"
            placeholder="Find in the console"
            value={search}
            onChange={(next) => {
              setSearch(next);
              setAt(null);
            }}
          />
          {search !== '' && (
            <>
              <span
                role="status"
                aria-label="Lines found"
                className="text-sm text-(--color-text-secondary) tabular-nums"
              >
                {found.length === 0
                  ? 'No line'
                  : `Line ${countText(active + 1)} of ${countText(found.length)}`}
              </span>
              <Button
                size="sm"
                variant="secondary"
                icon={ChevronUp}
                disabled={found.length === 0}
                onClick={() => step(-1)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="secondary"
                icon={ChevronDown}
                disabled={found.length === 0}
                onClick={() => step(1)}
              >
                Next
              </Button>
            </>
          )}
        </div>
        {children}
        <LogLines
          aria-label={`Console of ${host}`}
          phone={phone}
          lines={rows}
          columns={[]}
          order="newest-last"
          search={search}
          activeMatch={active}
          follow={follow}
          onFollowChange={setFollow}
        />
        <p className="text-sm text-(--color-text-secondary)">
          The last {countText(rows.length)} line{rows.length === 1 ? '' : 's'} of the console.{' '}
          {follow
            ? 'Following: new lines come in as conman writes them.'
            : 'Stopped where you scrolled.'}
        </p>
      </div>
    </Panel>
  );
}
