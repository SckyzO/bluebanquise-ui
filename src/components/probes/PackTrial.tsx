import { AlertBanner, Input, type ColumnDef } from '@sckyzo/cosmos-react';
import type { PackVerdict, Tried } from '../../data/packTrial';
import { causeOf } from '../../data/probeOutput';
import { AppTable } from '../table/AppTable';
import { Cut } from '../table/cells';
import { breakable } from '../breakable';
import { TYPED_COUNT_ABOVE } from '../actions/guards';
import { ResultBadge } from './ResultBadge';
import { StepTitle } from './StepTitle';
import { tookText } from './testWords';
import type { ProbeRun } from './useProbeTests';

/** The one line that says why, or why there is no result; the whole output is its title. */
function Output({ row: { test, error } }: { row: Tried }) {
  if (error !== null) return <Cut text={error} />;
  return test === null ? null : <Cut text={causeOf(test.output)} title={test.output} />;
}

const took = ({ test }: Tried) => (test === null ? '' : tookText(test.tookMs));

const COLUMNS: ColumnDef<Tried>[] = [
  {
    key: 'host',
    label: 'Host',
    width: '5.5rem',
    render: (row) => <span className="font-mono">{row.host}</span>,
  },
  { key: 'result', label: 'Result', width: '7.5rem', render: (row) => <ResultBadge row={row} /> },
  { key: 'took', label: 'Took', width: '5rem', render: took },
  { key: 'output', label: 'Output', render: (row) => <Output row={row} /> },
];

const phone = (row: Tried) => ({
  first: (
    <>
      <span className="flex items-center gap-2.5">
        <span className="font-mono">{row.host}</span>
        <ResultBadge row={row} />
      </span>
      <span>{took(row)}</span>
    </>
  ),
  second: row.error ?? (row.test === null ? null : causeOf(row.test.output)),
});

const hostOf = (row: Tried) => row.host;

/** Step 3 for a probe of the pack: it runs once on a few hosts, when the reader asks. */
export function PackTrial({
  hosts,
  error,
  onHosts,
  onEnter,
  untried,
  run,
  verdict,
}: {
  hosts: string;
  error: string | null;
  onHosts(hosts: string): void;
  onEnter(): void;
  /** What is said while nothing was tried. */
  untried: string;
  run: ProbeRun | null;
  /** What the trial says, null until each host is done. */
  verdict: PackVerdict | null;
}) {
  return (
    <div className="flex flex-col gap-3">
      <StepTitle n={3} title="Try it" note="nothing is written: no error, no drain" />
      <Input
        label={`On these hosts, ${TYPED_COUNT_ABOVE} at most`}
        className="font-mono"
        placeholder="c[001-004]"
        autoComplete="off"
        spellCheck={false}
        value={hosts}
        error={error ?? undefined}
        onChange={(e) => onHosts(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onEnter();
        }}
      />
      {run !== null && (
        <AppTable
          place="card"
          aria-label="Results"
          rows={run.rows}
          columns={COLUMNS}
          phone={phone}
          rowKey={hostOf}
          pageSize={TYPED_COUNT_ABOVE}
        />
      )}
      {/* There before the first trial, for a screen reader to hear each one. */}
      <div role="status" className="text-sm text-(--color-text-secondary)">
        {run === null && <p>{untried}</p>}
        {run !== null && verdict === null && (
          <p>
            Running on {run.rows.length === 1 ? run.rows[0]!.host : `${run.rows.length} hosts`}…
          </p>
        )}
        {verdict !== null && (
          <AlertBanner intent={verdict.intent} role="none" bodyAs="div">
            {verdict.lines.map((line) => (
              <p key={line} className="wrap-anywhere">
                {breakable(line)}
              </p>
            ))}
          </AlertBanner>
        )}
      </div>
    </div>
  );
}
