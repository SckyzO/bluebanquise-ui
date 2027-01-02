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

const foundText = (active: number, count: number) => {
  if (count === 0) return 'No line';
  if (active >= 0) return `Line ${countText(active + 1)} of ${countText(count)}`;
  return `${countText(count)} line${count === 1 ? '' : 's'}`;
};

/** The lines that have the text, as the viewer reads it: the two must count the same lines. */
function linesWith(lines: ConsoleLine[], search: string): ConsoleLine[] {
  if (search === '') return [];
  const text = new RegExp(escapeRegex(search), 'i');
  return lines.filter((line) => text.test(line.text));
}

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
  /** How many times the viewer was sent back to the line it is on. */
  const [again, setAgain] = useState(0);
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
  const found = useMemo(() => linesWith(shown, search), [shown, search]);
  // The viewer goes to the first line found. On a phone it is the page that scrolls, which stays
  // where the text is typed: no line yet. Nor is there one when the line it was on has left.
  const active = at === null && !phone ? 0 : found.findIndex((line) => line.id === at);
  const isOnNone = active < 0;

  const step = (by: number) => {
    const from = isOnNone && by < 0 ? 0 : active;
    const next = found[(from + by + found.length) % found.length]!;
    setAt(next.id);
    // The reader has scrolled away from the only line found.
    if (next.id === found[active]?.id) setAgain((n) => n + 1);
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
        <div
          // On a phone the page scrolls: the search stays, or Next would take its buttons away.
          className={`flex flex-wrap items-center gap-3 ${phone ? 'sticky top-0 z-10 -my-2 bg-(--color-bg-panel) py-2' : ''}`}
        >
          <SearchInput
            data-shortcut-filter=""
            className="w-full sm:w-60"
            aria-label="Find in the console"
            placeholder="Find in the console"
            value={search}
            onChange={(next) => {
              setSearch(next);
              setAt(phone ? null : (linesWith(shown, next)[0]?.id ?? null));
            }}
          />
          {/* Always there: a screen reader says what changes in it, not what it comes with. */}
          <span
            role="status"
            aria-label="Lines found"
            // Empty, it would still take a row of its own on a phone.
            className={
              search === '' ? 'sr-only' : 'text-sm text-(--color-text-secondary) tabular-nums'
            }
          >
            {search !== '' && foundText(active, found.length)}
          </span>
          {search !== '' && (
            <>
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
          key={again}
          aria-label={`Console of ${host}`}
          phone={phone}
          lines={rows}
          columns={[]}
          order="newest-last"
          // With no line to be on, the viewer would go to another one.
          search={isOnNone && !phone ? '' : search}
          activeMatch={active}
          follow={follow}
          onFollowChange={setFollow}
        />
        <p className="text-sm text-(--color-text-secondary)">
          The last {countText(rows.length)} line{rows.length === 1 ? '' : 's'} of the console.{' '}
          {follow ? 'Following: new lines come in as conman writes them.' : 'Stopped.'}
        </p>
      </div>
    </Panel>
  );
}
