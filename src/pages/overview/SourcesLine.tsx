import { HealthDot, Tooltip, type HealthStatus } from '@sckyzo/cosmos-react';
import { Fragment, useRef, useState } from 'react';
import { useRole } from '../../app/role';
import { useHasTool } from '../../app/site';
import type { Snapshot, SourceId } from '../../data/model';
import { isInstalled } from '../../data/packs';
import { useSnapshot } from '../../data/source';
import { SOURCE_NAMES } from '../../data/sourceNames';
import { sourceNote, sourceState, type SourceInput, type SourceState } from './sourceState';

const PACKS: ReadonlySet<SourceId> = new Set(['supervision', 'operation', 'slurm']);

const STATUS: Record<Exclude<SourceState['dot'], 'none'>, HealthStatus> = {
  ok: 'OK',
  old: 'WARN',
  bad: 'CRIT',
};

function Dot({ dot }: { dot: SourceState['dot'] }) {
  return (
    // The words after the name say it.
    <span aria-hidden className="shrink-0">
      {dot === 'none' ? (
        <span className="block size-2 rounded-full border-[1.5px] border-current" />
      ) : (
        <HealthDot status={STATUS[dot]} size="sm" label={dot} />
      )}
    </span>
  );
}

function Source({ name, state, note }: { name: string; state: SourceState; note: string[] }) {
  const [open, setOpen] = useState(false);
  // On a touch screen the browser plays a hover and a focus before the click: the click goes by how
  // the tooltip was when the finger came down.
  const before = useRef<boolean | null>(null);
  return (
    <Tooltip
      position="bottom"
      open={open}
      onOpenChange={setOpen}
      content={note.map((line) => (
        <Fragment key={line}>
          <span className="block">{line}</span>{' '}
        </Fragment>
      ))}
    >
      <button
        type="button"
        className="focus-visible:focus-indicator inline-flex min-h-6 cursor-help items-center gap-1.5 rounded-sm"
        onPointerDown={() => (before.current = open)}
        onClick={() => {
          setOpen(!(before.current ?? open));
          before.current = null;
        }}
      >
        <Dot dot={state.dot} />
        {state.words === null ? name : `${name}, ${state.words}`}
      </button>
    </Tooltip>
  );
}

const selectSources = (s: Snapshot) => s.sources;
const selectAlertsRead = (s: Snapshot) => s.reads.alerts;
const selectNow = (s: Snapshot) => s.now;

/** Whether each source answers, with fresh data. */
export function SourcesLine() {
  const sources = useSnapshot(selectSources);
  const alertsRead = useSnapshot(selectAlertsRead);
  const now = useSnapshot(selectNow);
  const { canRead } = useRole();
  const hasLoki = useHasTool('loki');
  return (
    <ul
      aria-label="Data sources"
      className="flex flex-wrap items-center gap-x-4 pt-[3px] text-xs text-(--color-text-secondary)"
    >
      {SOURCE_NAMES.map(({ id, name }) => {
        const tile = sources[id];
        const pack = PACKS.has(id);
        const input: SourceInput = {
          tile,
          // The text of Alertmanager counts its alerts, not its silences.
          counted:
            id === 'alertmanager'
              ? alertsRead
              : { asOf: tile.asOf === 0 ? null : tile.asOf, failure: tile.failure },
          installed: !pack || isInstalled(tile),
          configured: id !== 'loki' || hasLoki,
          // A viewer never reads it, on any site.
          allowed: id !== 'loki' || canRead,
          now,
        };
        return (
          <li key={id} className="inline-flex">
            <Source name={name} state={sourceState(input)} note={sourceNote(input, name, pack)} />
          </li>
        );
      })}
    </ul>
  );
}
