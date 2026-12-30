// The charts of the Mixed look, each in its tile. Every one is 40 px high with a line of words under
// it, so that the row does not move when an answer comes.
import { useMemo, type ReactNode } from 'react';
import type { Host, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { useAlertsDay } from '../../data/useAlertsDay';
import { useRangeQuery } from '../../data/useRangeQuery';
import type { Row } from '../operations/stages';
import {
  ageColumns,
  AGES,
  agesText,
  computeColumns,
  hasDay,
  hostMarks,
  hourColumns,
  hoursText,
  infrastructureColumns,
  jobsText,
  MAX_MARKS,
} from './mixed';
import { Mark, TileBar } from './TileBar';
import { Ends, TileColumns } from './TileColumns';
import { TileCurves } from './TileCurves';
import { TileMarks } from './TileMarks';
import { spoken, wordOf, type TilePart } from './tileParts';

const DAY_MS = 24 * 3_600_000;
const PAST = { start: '24 h ago', end: 'now' };
const selectNow = (s: Snapshot) => s.now;

/**
 * The line under a number, each word with the mark of its color. A drawing, as a legend: a screen
 * reader has the `line` of the other looks in its place.
 */
export function WordLine({
  parts,
  line,
  say = wordOf,
}: {
  parts: readonly TilePart[];
  line: string;
  say?: (part: TilePart) => string;
}) {
  return (
    <span className="relative block">
      <span aria-hidden="true" data-words className="flex flex-wrap gap-x-2 gap-y-0.5">
        {parts.map((part) => (
          <span key={part.label} className="flex items-center gap-1">
            <Mark tone={part.tone} shape={part.shape} />
            <span className="min-w-0">{say(part)}</span>
          </span>
        ))}
      </span>
      <span className="sr-only">{line}</span>
    </span>
  );
}

/** A chart, and what a screen reader has in its place: the numbers of the tile, then its own. */
function Said({
  parts,
  text,
  children,
}: {
  parts: readonly TilePart[];
  text?: string;
  children: ReactNode;
}) {
  return (
    <span className="relative block">
      {children}
      <span className="sr-only">
        {[spoken(parts), text].filter((said) => said !== undefined && said !== '').join('. ')}
      </span>
    </span>
  );
}

export function AgesChart({ parts, rows }: { parts: readonly TilePart[]; rows: readonly Row[] }) {
  const now = useSnapshot(selectNow);
  const columns = ageColumns(rows, now);
  return (
    <Said parts={parts} text={agesText(columns)}>
      <TileColumns columns={columns} labels={AGES.map(({ label }) => label)} gap={6} />
    </Said>
  );
}

export function RacksChart({
  parts,
  hosts,
}: {
  parts: readonly TilePart[];
  hosts: readonly Host[];
}) {
  const { per, columns } = useMemo(
    () => computeColumns(hosts.filter((h) => h.slurm !== null)),
    [hosts]
  );
  return (
    <Said parts={parts}>
      <TileColumns columns={columns} whole />
      <Ends start={`a column per ${per === 'host' ? 'node' : per}`} />
    </Said>
  );
}

export function HostsChart({
  parts,
  hosts,
  slurm,
  narrow,
}: {
  parts: readonly TilePart[];
  hosts: readonly Host[];
  /** The nodes of Slurm are then in another tile. */
  slurm: boolean;
  narrow: boolean;
}) {
  const drawn = useMemo(() => {
    const counted = slurm ? hosts.filter((h) => h.slurm === null) : hosts;
    return counted.length > MAX_MARKS
      ? infrastructureColumns(counted)
      : { groups: hostMarks(counted) };
  }, [hosts, slurm]);
  return (
    <Said parts={parts}>
      {'groups' in drawn ? (
        <>
          <TileMarks groups={drawn.groups} narrow={narrow} />
          <Ends start={narrow ? 'a mark per host' : 'a mark per host, by function'} />
        </>
      ) : (
        <>
          <TileColumns columns={drawn.columns} whole />
          <Ends start={`a column per ${drawn.per}`} />
        </>
      )}
    </Said>
  );
}

/**
 * The bar, until Prometheus has said enough of the day, and once it no longer answers: the hours it
 * gave last do not end now.
 */
export function AlertsChart({ parts }: { parts: readonly TilePart[] }) {
  const { hours, error } = useAlertsDay();
  if (
    hours === null ||
    error !== null ||
    !hasDay(hours.filter(({ counts }) => counts !== null).length)
  ) {
    return <TileBar parts={parts} legend={false} />;
  }
  const columns = hourColumns(hours);
  return (
    <Said parts={parts} text={hoursText(columns)}>
      <TileColumns columns={columns} />
      <Ends {...PAST} />
    </Said>
  );
}

/** The bar, as for the alerts. */
export function JobsChart({ parts }: { parts: readonly TilePart[] }) {
  const running = useRangeQuery('jobsRunning', undefined, DAY_MS, false);
  const pending = useRangeQuery('jobsPending', undefined, DAY_MS, false);
  const { series: ran, end } = running;
  const { series: waited } = pending;
  if (
    running.error !== null ||
    pending.error !== null ||
    ran === null ||
    waited === null ||
    end === null ||
    !hasDay(ran.points.length) ||
    !hasDay(waited.points.length)
  ) {
    return <TileBar parts={parts} legend={false} />;
  }
  return (
    <Said parts={parts} text={jobsText(ran, waited)}>
      <TileCurves
        lines={[
          { tone: 'good', points: ran.points },
          { tone: 'quiet', points: waited.points },
        ]}
        start={end - DAY_MS}
        end={end}
      />
      <Ends {...PAST} />
    </Said>
  );
}
