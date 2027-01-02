import {
  Badge,
  Button,
  ErrorState,
  Tooltip,
  type ColumnDef,
  type Intent,
} from '@sckyzo/cosmos-react';
import { Info } from 'lucide-react';
import { Fragment, useMemo, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ACTION_ICONS } from '../../components/actionIcons';
import type { RulesFilter } from '../../app/rulesTab';
import { withParams } from '../../app/withParams';
import { RefreshError } from '../../components/RefreshError';
import { SEVERITY } from '../../components/severity';
import { AppTable, type AppTableProps } from '../../components/table/AppTable';
import { NodeSet, Nothing } from '../../components/table/cells';
import { useWindow } from '../../components/table/widths';
import { ToggleChip } from '../../components/ToggleChip';
import { durationWords } from '../../data/age';
import type { AlertRule } from '../../data/model';
import { refusalText } from '../../data/noData';
import { fold } from '../../data/nodeset';
import { holds, type Part } from '../../data/normalize/parts';
import { selectAlerts, selectNow, selectRuleAlerts, useSnapshot } from '../../data/source';
import { ruleAlertsKnown } from '../../data/thresholds';
import { alertsFilteredOn } from './filterParams';
import {
  delayText,
  filterRows,
  nowRank,
  RULE_CHIPS,
  ruleChipOf,
  ruleRows,
  type RuleChip,
  type RuleNow,
  type RuleRow,
} from './ruleRows';

/** A square of a colour, in the box its chip gives an icon. */
const square = (color: string) =>
  function Square({ className }: { className?: string }) {
    return (
      <span aria-hidden className={`grid place-items-center ${className}`}>
        <span className={`size-2 rounded-xs ${color}`} />
      </span>
    );
  };

const CHIPS: Record<RuleChip, { label: string; icon?: ReturnType<typeof square> }> = {
  all: { label: 'All' },
  firing: { label: 'Firing now', icon: square('bg-red-500') },
  critical: { label: SEVERITY.critical.label, icon: square('bg-red-500') },
  warning: { label: SEVERITY.warning.label, icon: square('bg-(--color-status-warn)') },
  info: { label: SEVERITY.info.label, icon: square('bg-blue-500') },
};

function Muted({ children }: { children: string }) {
  return <span className="text-(--color-text-secondary)">{children}</span>;
}

const neverWaits = (row: RuleRow, delay: 'forMs' | 'keepFiringMs') =>
  row.conditions.every((c) => c[delay] === 0);

function FiresAfter({ row }: { row: RuleRow }) {
  const text = delayText(row, 'forMs');
  return neverWaits(row, 'forMs') ? <Muted>{text}</Muted> : text;
}

function ThenHeld({ row }: { row: RuleRow }) {
  return neverWaits(row, 'keepFiringMs') ? <Nothing word="no" /> : delayText(row, 'keepFiringMs');
}

/** Why Prometheus cannot evaluate the rule, in full in a tooltip, on hover and keyboard focus. */
function RuleError({ message }: { message: string }) {
  return (
    // A block of the word's own width, which keeps it on the line of the other cells.
    <div className="w-fit">
      <Tooltip
        block
        position="bottom"
        maxWidth="max-w-[min(40rem,90vw)]"
        content={<span className="font-mono wrap-anywhere">{message}</span>}
      >
        <span
          tabIndex={0}
          className="focus-visible:focus-indicator cursor-help rounded-sm text-red-700 underline decoration-dotted underline-offset-3 dark:text-red-400"
        >
          Error
        </span>
      </Tooltip>
    </div>
  );
}

const STATE_INTENTS = {
  firing: 'danger',
  pending: 'warning',
  silenced: 'neutral',
  inhibited: 'neutral',
} satisfies Partial<Record<RuleNow['kind'], Intent>>;

const WHOLE_CLUSTER = 'whole cluster';

/** What the alerts of a rule are now; `where` beside the count names their nodes. */
function Now({ name, now, where = null }: { name: string; now: RuleNow; where?: ReactNode }) {
  switch (now.kind) {
    case 'error':
      return <RuleError message={now.message} />;
    case 'ignored':
      return <Muted>Ignored by BBUI</Muted>;
    case 'unknown':
      return <Muted>Unknown</Muted>;
    case 'quiet':
      return <Muted>Quiet</Muted>;
  }
  const { kind, count } = now;
  return (
    <Link
      to={alertsFilteredOn('name', name)}
      className="group focus-visible:focus-indicator relative inline-flex flex-wrap items-center gap-2 rounded-sm"
    >
      <span className="sr-only">Alerts of {name}:</span>{' '}
      <Badge intent={STATE_INTENTS[kind]} appearance="outline">
        {`${count} ${kind}`}
      </Badge>
      {where}
    </Link>
  );
}

/** The nodes of the alerts of a rule, and whether one is about none. */
const nodesOf = (now: RuleNow) =>
  'hosts' in now
    ? { hosts: now.hosts, cluster: now.count > now.hosts.length }
    : { hosts: [], cluster: false };

/** "c[017,145],io07", which goes on to the next line after a name, and inside one only when it must. */
function wrapped(set: string): ReactNode {
  // The commas between the names, not those inside brackets.
  return set.split(/(?<=,)(?![^[]*\])/).map((part, i) => (
    <Fragment key={part}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

/** In the link of Now, where Nodes has no column. */
function NowAndNodes({ row }: { row: RuleRow }) {
  const { hosts, cluster } = nodesOf(row.now);
  return (
    <Now
      name={row.name}
      now={row.now}
      where={
        <>
          {' '}
          <span className="underline-offset-2 group-hover:underline group-focus-visible:underline">
            {hosts.length > 0 && (
              <span className="text-brand-600 dark:text-brand-400 font-mono wrap-anywhere">
                {wrapped(fold(hosts))}
              </span>
            )}
            {cluster && (hosts.length > 0 ? `, ${WHOLE_CLUSTER}` : WHOLE_CLUSTER)}
          </span>
        </>
      }
    />
  );
}

function Nodes({ now }: { now: RuleNow }) {
  const { hosts, cluster } = nodesOf(now);
  return (
    <span className="flex min-w-0 whitespace-pre">
      {hosts.length > 0 && <NodeSet hosts={hosts} />}
      {cluster && (
        <span className="shrink-0">{hosts.length > 0 ? `, ${WHOLE_CLUSTER}` : WHOLE_CLUSTER}</span>
      )}
    </span>
  );
}

const MEASURE = 'font-mono text-xs wrap-anywhere';

function Measures({ measures }: { measures: string[] }) {
  if (measures.length === 1) return <span className={MEASURE}>{measures[0]}</span>;
  return (
    <ul className="flex flex-col gap-1">
      {measures.map((measure) => (
        <li key={measure} className={MEASURE}>
          {measure}
        </li>
      ))}
    </ul>
  );
}

// The table has the largest widths on a wide screen. They shrink with the window down to 1280 px,
// where the six columns still fit beside the sidebar; below, the table scrolls in its box. Cosmos
// cannot add up a clamp(): it counts the largest `minWidth` once for each column, so they all take
// an equal part of the least width of the table.
const MIN_WIDTH = '9.875rem';

/** `wide`: the nodes have a column of their own, beside Now. */
function columnsOf(wide: boolean): ColumnDef<RuleRow>[] {
  return [
    {
      key: 'rule',
      label: 'Rule',
      width: 'clamp(14.75rem, 13.8vw, 19rem)',
      minWidth: MIN_WIDTH,
      render: (row) => (
        <>
          <span className="font-medium wrap-anywhere">{row.name}</span>
          {row.chart !== null && (
            <span className="block text-xs text-(--color-text-secondary)">
              On the host's {row.chart} chart
            </span>
          )}
        </>
      ),
      sortable: true,
      sortValue: (row) => row.name,
      searchValue: (row) => row.name,
    },
    {
      key: 'now',
      label: 'Now',
      width: wide ? '8rem' : 'clamp(11rem, 13.8vw, 19rem)',
      minWidth: MIN_WIDTH,
      render: (row) => (wide ? <Now name={row.name} now={row.now} /> : <NowAndNodes row={row} />),
      sortable: true,
      sortValue: nowRank,
    },
    ...(wide
      ? [
          {
            key: 'nodes',
            label: 'Nodes',
            width: '13.5rem',
            minWidth: MIN_WIDTH,
            render: (row: RuleRow) => <Nodes now={row.now} />,
          },
        ]
      : []),
    {
      key: 'fires',
      label: 'Fires after',
      width: '8.5rem',
      minWidth: MIN_WIDTH,
      align: 'end',
      render: (row) => <FiresAfter row={row} />,
      sortable: true,
      sortValue: (row) => row.conditions[0]!.forMs,
    },
    {
      key: 'held',
      label: 'Then held',
      width: 'clamp(6.75rem, 5.5vw, 7.5rem)',
      minWidth: MIN_WIDTH,
      align: 'end',
      render: (row) => <ThenHeld row={row} />,
    },
    {
      key: 'thresholds',
      label: 'Thresholds',
      width: 'clamp(10rem, 12.7vw, 17.5rem)',
      minWidth: MIN_WIDTH,
      render: (row) => (
        <span className="flex flex-wrap gap-x-4 gap-y-1">
          {row.conditions.map(({ severity, text }, i) => (
            <span key={i} className="inline-flex items-center gap-2">
              <Badge intent={SEVERITY[severity].intent}>{SEVERITY[severity].label}</Badge>
              {text !== null && <span className="font-mono text-xs">{text}</span>}
            </span>
          ))}
        </span>
      ),
    },
    {
      key: 'measure',
      label: 'Measure',
      minWidth: MIN_WIDTH,
      render: ({ measures }) => <Measures measures={measures} />,
      // A line each, so that no search matches across two measures.
      searchValue: (row) => row.measures.join('\n'),
    },
  ];
}

const COLUMNS = { wide: columnsOf(true), narrow: columnsOf(false) };

const keyOf = (row: RuleRow) => row.name;

/**
 * A rule on a phone: its name and what its alerts are, then its thresholds and its delays, and its
 * measure. Its card opens nothing, so all of it is whole.
 */
const phone: NonNullable<AppTableProps<RuleRow>['phone']> = (row) => {
  const thresholds = row.conditions
    .map(({ severity, text }) => [SEVERITY[severity].label, text].filter(Boolean).join(' '))
    .join(', ');
  const fires = delayText(row, 'forMs');
  const waits = row.conditions[0]!.forMs > 0;
  const held = neverWaits(row, 'keepFiringMs')
    ? ''
    : `, then held ${delayText(row, 'keepFiringMs').replace(/^No, /, '')}`;
  return {
    first: (
      <>
        <span className="font-medium wrap-anywhere">{row.name}</span>
        <Now name={row.name} now={row.now} />
      </>
    ),
    wraps: true,
    second: null,
    below: (
      <>
        <span className="text-xs text-(--color-text-secondary)">
          {`${thresholds} · ${waits ? `after ${fires}` : fires.toLowerCase()}${held}`}
        </span>
        <Measures measures={row.measures} />
      </>
    ),
  };
};

/**
 * Every alert rule Prometheus runs, one row for each name, and what its alerts are now. The rows
 * start with what fires, then what else needs a look. The chip and the search live in the address
 * (`rule` and `q`).
 */
export function RulesTab({ rules, onRetry }: { rules: Part<AlertRule[]>; onRetry: () => void }) {
  const ruleAlerts = useSnapshot(selectRuleAlerts);
  const alerts = useSnapshot(selectAlerts);
  const known = useSnapshot(ruleAlertsKnown);
  const now = useSnapshot(selectNow);
  const [params, setParams] = useSearchParams();
  const { wide } = useWindow();
  const chip = ruleChipOf(params.get('rule'));
  const search = params.get('q') ?? '';
  const rows = useMemo(
    () => rules.data && ruleRows(rules.data, ruleAlerts, alerts, known),
    [rules.data, ruleAlerts, alerts, known]
  );
  const shown = useMemo(() => filterRows(rows ?? [], chip), [rows, chip]);
  /**
   * Why more rules may fire than those BBUI knows of, null when it knows them all. From the rules:
   * a row can say "Error" or "Pending" and have another rule that is not evaluated yet.
   */
  const unsure = !known
    ? "It has no recent answer about Prometheus's alerts."
    : rules.data?.some((r) => !r.evaluated && !r.ignored)
      ? 'Prometheus has not evaluated every rule yet.'
      : null;

  /** An empty value leaves the address. */
  const set = (next: RulesFilter) =>
    setParams(
      (current) =>
        withParams(
          current,
          Object.keys(next),
          new URLSearchParams(Object.entries(next).filter(([, value]) => value !== ''))
        ),
      { replace: true }
    );
  const pick = (next: RuleChip) => set({ rule: next === 'all' || next === chip ? '' : next });
  const clear = () => set({ rule: '', q: '' });

  const counted = (of: RuleChip) => {
    const { label } = CHIPS[of];
    if (rows === null || (of === 'firing' && unsure !== null)) return label;
    return `${label} (${filterRows(rows, of).length})`;
  };
  const { at, failure } = rules;
  const why = failure && (refusalText(failure, 'Prometheus') ?? failure.message);
  const none = rows?.length === 0;
  // With a row that fires, it is the search that hides it.
  const noneFires = chip === 'firing' && shown.length === 0 ? unsure : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div role="group" aria-label="Rules" className="flex flex-wrap gap-2">
          {RULE_CHIPS.map((of) => (
            <ToggleChip
              key={of}
              label={counted(of)}
              icon={CHIPS[of].icon}
              pressed={chip === of}
              onToggle={() => pick(of)}
            />
          ))}
        </div>
        {at !== null && (
          <div>
            <p className="text-sm text-(--color-text-secondary)">
              Read from Prometheus {durationWords(at, now)} ago
            </p>
            {/* Even when Prometheus is silent: the banner over the page does not count this read. */}
            <RefreshError error={holds(failure) && !failure.unsure ? why : null} />
          </div>
        )}
      </div>
      <div className="flex gap-2.5 rounded-lg border border-(--color-border) bg-(--color-bg-panel) px-3.5 py-3 text-sm">
        <Info aria-hidden className="text-brand-600 dark:text-brand-400 mt-0.5 size-4 shrink-0" />
        <p>
          The alert rules Prometheus runs, read only. A rule fires once its condition has held for
          the time under “Fires after”. “Then held” is how long it stays firing after the condition
          ends, so that an alert does not come and go.
        </p>
      </div>
      {rows === null && why !== null ? (
        // Not the table's own error state: it centers it on the table's width, off a phone's screen.
        <ErrorState title="Could not read the alert rules" description={why} onRetry={onRetry} />
      ) : (
        <AppTable
          place="page"
          aria-label="Rules"
          data-shortcut-filter=""
          rows={shown}
          columns={wide ? COLUMNS.wide : COLUMNS.narrow}
          phone={phone}
          rowKey={keyOf}
          searchValue={search}
          onSearchChange={(q) => set({ q })}
          // No column filters: only the table's "Clear filters" calls this, after it has emptied the
          // search. The router keeps the last of two changes, so this one empties both.
          onFiltersChange={clear}
          labels={{ searchPlaceholder: 'Search rules and measures…' }}
          pagination={false}
          loading={rows === null}
          emptyTitle={
            none
              ? 'Prometheus runs no alert rule.'
              : noneFires === null
                ? 'No rule matches.'
                : 'BBUI does not know which rules fire.'
          }
          emptyDescription={
            none ? undefined : (noneFires ?? 'Clear the search or the chip to see more.')
          }
          // The table offers it by itself for a search alone: it does not know the chip.
          emptyAction={
            none ? undefined : (
              <Button
                variant="secondary"
                size="sm"
                icon={ACTION_ICONS.clearFilters}
                onClick={clear}
              >
                Clear filters
              </Button>
            )
          }
        />
      )}
    </div>
  );
}
