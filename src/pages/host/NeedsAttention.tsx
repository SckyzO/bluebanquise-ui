// The Needs attention band under the host's header (spec section 4): one row per thing to handle.
import { Badge, Button, Link, RelativeTime, StackedList, type Intent } from '@sckyzo/cosmos-react';
import { useRef, type ReactNode, type RefObject } from 'react';
import { alertmanagerAlertUrl } from '../../app/links';
import { formatWhen, useTimeZone } from '../../app/time';
import { menuLabel } from '../../components/actionAsks';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { useConfig } from '../../config';
import type { ProbeResult } from '../../data/model';
import { firingFor, focusAfterRowGone, rowAction, rowId, type AttentionRow } from './attention';
import { noFreshData } from './production';

export type BandAction = 'ack' | 'maintStop' | 'resume';

const SEVERITY_INTENT: Record<string, Intent> = {
  critical: 'danger',
  warning: 'warning',
  info: 'info',
};
const SEVERITY_LABEL: Record<string, string> = {
  critical: 'Critical',
  warning: 'Warning',
  info: 'Info',
};

// The page's own words for the button of each action the band runs itself.
const BUTTON: Record<BandAction, string> = {
  ack: menuLabel('ack'),
  maintStop: menuLabel('maintStop'),
  resume: menuLabel('resume'),
};

const firstLine = (output: string): string => output.split('\n')[0] ?? '';

function Checks({ checks }: { checks: ProbeResult[] }) {
  return checks.map((c, i) => (
    <span key={c.id}>
      {i > 0 && ', '}
      {c.label} (<code className="font-mono">{c.id}</code>)
    </span>
  ));
}

interface Look {
  chip: { label: string; intent: Intent } | null;
  title: ReactNode;
  reason: ReactNode;
}

function lookOf(row: AttentionRow, now: number, tz: string | undefined): Look {
  const when = (t: number) => formatWhen(t, now, tz);
  switch (row.kind) {
    case 'stale':
      return {
        chip: { label: 'Unknown', intent: 'neutral' },
        title: noFreshData(row.pack, row.since, when, 'title'),
        reason: 'Its state is unknown until it answers again.',
      };
    case 'latched': {
      // "Kernel errors (dmesg) failed 15 min ago"; with no check failing now, "error latched".
      const failed = row.checks.length > 0;
      const what = failed ? (
        <>
          <Checks checks={row.checks} /> failed
        </>
      ) : (
        'error latched'
      );
      return {
        chip: { label: 'Error', intent: 'danger' },
        title:
          row.at === null ? (
            <>
              Supervision: {what}
              {failed ? ', latched' : ''}, not acknowledged
            </>
          ) : (
            <>
              Supervision: {what} <RelativeTime value={row.at} now={now} />
            </>
          ),
        reason:
          row.output === null
            ? 'It passes now: acknowledge it to clear it.'
            : firstLine(row.output),
      };
    }
    case 'failing':
      return {
        chip: { label: 'Error', intent: 'danger' },
        title: (
          <>
            Supervision: <Checks checks={row.checks} /> fails under maintenance
          </>
        ),
        reason: firstLine(row.output),
      };
    case 'drained':
      return {
        chip: { label: 'Drained', intent: 'warning' },
        title: (
          <>
            Slurm: drained
            {row.at !== null && (
              <>
                {' '}
                <RelativeTime value={row.at} now={now} />
              </>
            )}
            {row.by !== null && ` by ${row.by}`}
          </>
        ),
        reason: `${row.reason === '' ? '' : `Reason: ${row.reason}. `}No new job starts.`,
      };
    case 'down':
      return {
        chip: { label: 'Down', intent: 'danger' },
        title: row.at === null ? 'Slurm: down' : `Slurm: down since ${when(row.at)}`,
        reason: row.reason === '' ? null : `Reason: ${row.reason}.`,
      };
    case 'maintenance':
      return {
        chip: { label: 'Maintenance', intent: 'info' },
        title: `Supervision: in maintenance since ${when(row.since)} by ${row.by}`,
        reason: `${row.reason}. The probe loop skips this host until it ends.`,
      };
    case 'bmc':
      return {
        chip: { label: 'BMC error', intent: 'danger' },
        title: 'Operation: the BMC does not answer',
        reason: 'Power actions fail until it does.',
      };
    case 'alert':
      return {
        chip: {
          label: SEVERITY_LABEL[row.alert.severity]!,
          intent: SEVERITY_INTENT[row.alert.severity]!,
        },
        title: `Alert ${row.alert.name}, firing for ${firingFor(row.alert.since, now)}`,
        reason: row.alert.summary,
      };
    case 'moreAlerts':
      return { chip: null, title: null, reason: null };
  }
}

// The band with no row is its status alone, on a line tinted as Cosmos tints an AlertBanner, which
// cannot hold the run's live region (docs/cosmos-ports.md).
const LINE_TONE: Record<'info' | 'success' | 'danger' | 'neutral', string> = {
  info: 'border-blue-200 bg-blue-50 dark:border-blue-500/20 dark:bg-blue-500/10',
  success: 'border-green-200 bg-green-50 dark:border-green-500/20 dark:bg-green-500/10',
  danger: 'border-red-200 bg-red-50 dark:border-red-500/20 dark:bg-red-500/10',
  neutral: 'border-(--color-border) bg-(--color-bg-panel)',
};

/**
 * The band: hidden with no row and no `status`. An action reports to `onAction` with a
 * `returnFocus` that reads, when the dialog closes, the action of the row that took the clicked
 * row's place, else the page's `h1`. `status` ends the heading line (the run's line, or the link to
 * the steps back to production), and shows the band on its own: with no row, the band is that one
 * line, in `tone`, and its heading is for a screen reader only. The line keeps its elements, so the
 * run's live region stays the same node when the last row goes.
 */
export function NeedsAttention({
  rows,
  now,
  onAction,
  status,
  tone,
}: {
  rows: AttentionRow[];
  now: number;
  onAction(action: BandAction, returnFocus: RefObject<HTMLElement | null>): void;
  status?: ReactNode;
  /** The tone of the band's line when it has no row: the run's, going, done or stopped. */
  tone?: 'info' | 'success' | 'danger';
}) {
  const tz = useTimeZone();
  const { links } = useConfig();
  const section = useRef<HTMLElement>(null);
  const withAction = rows.filter((r) => rowAction(r) !== null).map(rowId);
  const hasStatus = status !== undefined && status !== null && status !== false;
  const alone = rows.length === 0;

  if (rows.length === 0 && !hasStatus) return null;

  const buttonOf = (id: string): HTMLElement | null =>
    // A row's marker is the button itself, or the span that wraps it (the Alertmanager one).
    [...(section.current?.querySelectorAll<HTMLElement>('[data-row-action]') ?? [])]
      .filter((el) => el.dataset.rowAction === id)
      .map((el) => (el.matches('button') ? el : el.querySelector<HTMLElement>('button')))
      .find((el) => el !== null) ?? null;

  // The ids of the rows now, read from the page when the focus comes back: a dialog that closes
  // in the same commit as its action reads them before any effect of the commit has run.
  // Only the markers that are, or wrap, a button: the "more alerts" Link carries one too.
  const idsOnPage = (): string[] =>
    [...(section.current?.querySelectorAll<HTMLElement>('[data-row-action]') ?? [])]
      .filter((el) => el.matches('button') || el.querySelector('button') !== null)
      .map((el) => el.dataset.rowAction!);

  const returnFocusFor = (gone: string, before: string[]): RefObject<HTMLElement | null> => ({
    get current() {
      const now = idsOnPage();
      const target = now.includes(gone) ? gone : focusAfterRowGone(before, gone, now);
      return (
        (target === null ? null : buttonOf(target)) ?? document.querySelector<HTMLElement>('h1')
      );
    },
    set current(_) {},
  });

  // `moreAlerts` only follows three alert rows, so this finds one whenever the link is drawn.
  const host = rows.find((r) => r.kind === 'alert')?.alert.host ?? null;

  return (
    <section ref={section} aria-labelledby="needs-attention" className="flex flex-col gap-2">
      <div
        data-band-line=""
        data-band-alone={alone ? '' : undefined}
        className={
          alone
            ? `flex items-center rounded-xl border px-4 py-1 ${LINE_TONE[tone ?? 'neutral']}`
            : 'flex flex-wrap items-center justify-between gap-x-4 gap-y-1'
        }
      >
        <h2 id="needs-attention" className={alone ? 'sr-only' : 'text-base font-semibold'}>
          Needs attention
        </h2>
        {hasStatus && <div data-band-status="">{status}</div>}
      </div>
      {rows.length > 0 && (
        <StackedList card>
          {rows.map((row) => {
            const id = rowId(row);
            if (row.kind === 'moreAlerts') {
              return (
                <StackedList.Item
                  key={id}
                  title={
                    <Link href={`/alerts?q=${encodeURIComponent(host ?? '')}`} data-row-action={id}>
                      {row.count} more firing {row.count === 1 ? 'alert' : 'alerts'}
                    </Link>
                  }
                />
              );
            }
            const { chip, title, reason } = lookOf(row, now, tz);
            const action = rowAction(row);
            return (
              <StackedList.Item
                key={id}
                badge={chip && <Badge intent={chip.intent}>{chip.label}</Badge>}
                title={title}
                description={reason}
                trailing={
                  action === 'alertmanager' && row.kind === 'alert' ? (
                    <span data-row-action={id}>
                      <ExternalLinkButton
                        label="Alertmanager"
                        aria-label={`Alertmanager: ${row.alert.name}`}
                        url={alertmanagerAlertUrl(links, row.alert.name, row.alert.host)}
                      />
                    </span>
                  ) : action === 'ack' || action === 'maintStop' || action === 'resume' ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      data-row-action={id}
                      onClick={() => onAction(action, returnFocusFor(id, withAction))}
                    >
                      {BUTTON[action]}
                    </Button>
                  ) : undefined
                }
              />
            );
          })}
        </StackedList>
      )}
    </section>
  );
}
