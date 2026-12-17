// The Needs attention band under the host's header (spec section 4): one row per thing to handle.
import { Badge, Button, Link, RelativeTime, type Intent } from '@sckyzo/cosmos-react';
import { Check, CirclePlay, Wrench, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { focusIsLost, focusPageHeading } from '../../app/focus';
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

// The button of each action the band opens the dialog of, named and drawn as its item in the
// header's Actions menu and its button in the Back to production card.
const BUTTON: Record<BandAction, { label: string; icon: LucideIcon }> = {
  ack: { label: menuLabel('ack'), icon: Check },
  maintStop: { label: menuLabel('maintStop'), icon: Wrench },
  resume: { label: menuLabel('resume'), icon: CirclePlay },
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
  reason: string | null;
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

// The band's frame. With rows, the mockup's amber: in a dark theme its near-black fill, darker than
// the warning surface of Cosmos, which would lift the band off the page; in a light one, that
// surface. With no row, the band is its status alone, in the tone of the run's line. Cosmos has no
// tinted card, and an AlertBanner cannot hold the run's live region (docs/cosmos-ports.md).
const FRAME: Record<'warning' | 'info' | 'success' | 'danger' | 'neutral', string> = {
  warning: 'border-amber-200 bg-amber-50 dark:border-amber-500/25 dark:bg-[#140f05]',
  info: 'border-blue-200 bg-blue-50 dark:border-blue-500/20 dark:bg-blue-500/10',
  success: 'border-green-200 bg-green-50 dark:border-green-500/20 dark:bg-green-500/10',
  danger: 'border-red-200 bg-red-50 dark:border-red-500/20 dark:bg-red-500/10',
  neutral: 'border-(--color-border) bg-(--color-bg-panel)',
};

// A row: a column of chips 110 px wide, the title and its reason, the action. On a phone they stack,
// the action at full width (spec section 12).
const ROW =
  'grid gap-x-3 gap-y-1.5 px-3.5 py-row-8 sm:grid-cols-[110px_minmax(0,1fr)_auto] sm:items-center';

/**
 * The band: hidden with no row and no `status`. An action reports to `onAction` with a
 * `returnFocus` that reads, when the dialog closes, the action of the row that took the clicked
 * row's place, else the page's `h1`; a row that goes later, while its action has the focus, hands
 * it on the same way. `status` ends the heading line (the run's line, or the link to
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

  // The rows' action buttons: each carries the id of its row.
  const actionButtons = (): HTMLElement[] => [
    ...(section.current?.querySelectorAll<HTMLElement>('button[data-row-action]') ?? []),
  ];
  const buttonOf = (id: string): HTMLElement | null =>
    actionButtons().find((el) => el.dataset.rowAction === id) ?? null;

  // The ids of the rows now, read from the page when the focus comes back: a dialog that closes
  // in the same commit as its action reads them before any effect of the commit has run.
  const idsOnPage = (): string[] => actionButtons().map((el) => el.dataset.rowAction!);

  // A row goes while its action has the focus, as when its dialog was closed before the pack
  // showed the change: the focus would fall to <body>. It goes to the action of the row that took
  // its place, else to the page's h1. `focused` is the row action that had the focus when it got
  // it or at the last commit, with the rows' actions then.
  const focused = useRef<{ id: string; before: string[] } | null>(null);
  const noteFocus = (el: Element | null) => {
    const id =
      el instanceof HTMLElement && section.current?.contains(el)
        ? (el.dataset.rowAction ?? null)
        : null;
    focused.current = id === null ? null : { id, before: idsOnPage() };
  };
  useEffect(() => {
    const now = idsOnPage();
    const was = focused.current;
    if (was !== null && !now.includes(was.id) && focusIsLost()) {
      const target = focusAfterRowGone(was.before, was.id, now);
      const button = target === null ? null : buttonOf(target);
      if (button !== null) button.focus();
      else focusPageHeading();
    }
    noteFocus(document.activeElement);
  });

  if (rows.length === 0 && !hasStatus) return null;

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
    <section
      ref={section}
      onFocus={(e) => noteFocus(e.target)}
      aria-labelledby="needs-attention"
      className={`rounded-xl border ${FRAME[alone ? (tone ?? 'neutral') : 'warning']}`}
    >
      <div
        data-band-line=""
        data-band-alone={alone ? '' : undefined}
        className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-1 ${
          alone ? '' : 'border-b border-amber-200 dark:border-amber-500/15'
        }`}
      >
        <h2
          id="needs-attention"
          className={alone ? 'sr-only' : 'text-sm font-semibold text-amber-700 dark:text-amber-400'}
        >
          Needs attention
        </h2>
        {hasStatus && <div data-band-status="">{status}</div>}
      </div>
      {rows.length > 0 && (
        <ul role="list" className="divide-y divide-amber-200/70 dark:divide-amber-500/8">
          {rows.map((row) => {
            const id = rowId(row);
            if (row.kind === 'moreAlerts') {
              return (
                <li key={id} className={ROW}>
                  <span className="text-sm sm:col-start-2">
                    <Link href={`/alerts?q=${encodeURIComponent(host ?? '')}`}>
                      {row.count} more firing {row.count === 1 ? 'alert' : 'alerts'}
                    </Link>
                  </span>
                </li>
              );
            }
            const { chip, title, reason } = lookOf(row, now, tz);
            const action = rowAction(row);
            // The mockup's buttons: secondary, small, the action's icon first.
            const button =
              action === 'alertmanager' && row.kind === 'alert' ? (
                <ExternalLinkButton
                  variant="secondary"
                  label="Alertmanager"
                  aria-label={`Alertmanager: ${row.alert.name}`}
                  url={alertmanagerAlertUrl(links, row.alert.name, row.alert.host)}
                  data-row-action={id}
                />
              ) : action === 'ack' || action === 'maintStop' || action === 'resume' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={BUTTON[action].icon}
                  data-row-action={id}
                  onClick={() => onAction(action, returnFocusFor(id, withAction))}
                >
                  {BUTTON[action].label}
                </Button>
              ) : null;
            return (
              <li key={id} className={ROW}>
                {/* The chip fills its column, as the mockup draws it; on a phone, its own width. */}
                <span className="flex">
                  {chip && (
                    <Badge intent={chip.intent} className="sm:flex-1">
                      {chip.label}
                    </Badge>
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-sm text-(--color-text-base)">{title}</p>
                  {reason !== null && (
                    // One line on a wide screen, as the mockup cuts it; the whole of it on hover.
                    // The space keeps the title and the reason apart in a copy of the text.
                    <>
                      {' '}
                      <p
                        className="text-xs text-(--color-text-secondary) sm:truncate"
                        title={reason}
                      >
                        {reason}
                      </p>
                    </>
                  )}
                </div>
                {/* On a phone, the action takes the row's full width. */}
                {button !== null && <div className="max-sm:*:w-full">{button}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
