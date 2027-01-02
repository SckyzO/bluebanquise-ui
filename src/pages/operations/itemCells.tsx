// The cells of a row of Now, for its table and for the Overview's list. A viewer reads no free text
// (types.ts): the public titles, and who, when and the kind of an update.
import { Avatar, AvatarGroup, Badge } from '@sckyzo/cosmos-react';
import { usePortraitOf } from '../../app/portraits';
import { formatWhen } from '../../app/time';
import { useNodeMapStyle } from '../../app/useNodeMapStyle';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { SeverityBadge } from '../../components/SeverityBadge';
import { DOT_COLORS, ORANGE } from '../../components/styleColors';
import { CountedSet, Cut, Duration, Moment, NodeSet, Nothing } from '../../components/table/cells';
import { isLongSet } from '../../components/table/pageOf';
import { useConfig } from '../../config';
import { formatDuration } from '../../data/age';
import { fold } from '../../data/nodeset';
import type { Chip } from '../../data/signals';
import { NO_UPDATE_TONE, ageTone, noUpdateText } from './age';
import { MUTED, STAGE_LABELS, ageOf, countOf, entryText, whoText } from './itemText';
import { titleOf } from './rows';
import { stageBadge } from './stageIntent';
import type { Row } from './stages';

/** A node's state on its layer where the chip is one; an alert's severity otherwise. */
export function ChipBadge({ chip }: { chip: Chip }) {
  switch (chip) {
    case 'Error':
      return <NodeStateBadge layer="sup" state="error" />;
    case 'Maintenance':
      return <NodeStateBadge layer="sup" state="maintenance" />;
    case 'Drained':
      return <NodeStateBadge layer="slurm" state="drain" />;
    case 'Down':
      return <NodeStateBadge layer="slurm" state="down" />;
    case 'Critical':
      return <SeverityBadge severity="critical" />;
    case 'Warning':
      return <SeverityBadge severity="warning" />;
    case 'Info':
      return <SeverityBadge severity="info" />;
  }
}

export function StageCell({ row }: { row: Row }) {
  const { preset } = useNodeMapStyle().style;
  return (
    <span className={preset === 'colorblind' ? ORANGE : undefined}>
      <Badge intent={stageBadge(preset, row.stage)}>{STAGE_LABELS[row.stage]}</Badge>
      {row.who.mine && <span className="sr-only">, yours</span>}
    </span>
  );
}

export function NewBadge() {
  return (
    <span className="shrink-0">
      <Badge size="sm" intent="brand">
        New
      </Badge>
    </span>
  );
}

/**
 * The chip, the title, "New", then `facts`, empty where the window has no room for them: the panel
 * has them. When `oneLine`, the title is cut on its line; otherwise it wraps, under the chip where
 * it does not fit beside it, never squeezed there into a column of syllables. When `brief`, the chip
 * and the title alone, on one line.
 */
export function What({
  row,
  facts = '',
  brief = false,
  oneLine = brief,
  canRead,
}: {
  row: Row;
  facts?: string;
  brief?: boolean;
  oneLine?: boolean;
  canRead: boolean;
}) {
  const { item } = row;
  const title = titleOf(row, canRead);
  // A return recedes: it is done.
  const look = `min-w-0 font-medium ${row.stage === 'back' ? MUTED : ''}`;
  return (
    <span
      className={`flex items-center ${oneLine ? 'min-w-0 gap-2' : 'flex-wrap gap-x-2 gap-y-0.5'}`}
    >
      {item !== null && <ChipBadge chip={item.chip} />}
      {oneLine ? (
        <Cut text={title} className={look} />
      ) : (
        <span className={`${look} wrap-anywhere`}>{title}</span>
      )}
      {row.isNew && !brief && <NewBadge />}
      {facts !== '' && (
        // Gives up its room before the title does.
        <Cut text={facts} className="min-w-0 shrink-[9999] text-xs text-(--color-text-secondary)" />
      )}
    </span>
  );
}

/**
 * "c[129-160] (32, r05)", on one line when `oneLine`; otherwise the count goes under the set when
 * short of room. "58 nodes in 53 racks" for a set of more than `setMax` characters.
 */
export function Nodes({ row, setMax, oneLine }: { row: Row; setMax: number; oneLine: boolean }) {
  if (isLongSet(row.hosts, fold(row.hosts), setMax)) return <CountedSet hosts={row.hosts} />;
  const count = countOf(row);
  return (
    <span
      className={`flex min-w-0 gap-x-1.5 ${oneLine ? '' : 'flex-wrap'} ${row.stage === 'back' ? MUTED : ''}`}
    >
      <NodeSet hosts={row.hosts} />
      {count !== '' && (
        <>
          {' '}
          <Cut text={count} className="min-w-0" />
        </>
      )}
    </span>
  );
}

const AGE_DOT = { success: 'bg-green-500', warning: 'bg-amber-500', danger: 'bg-red-500' };

/** The color is the dot's; the text carries the value. */
export function LateAge({ ms }: { ms: number }) {
  const { operations: config } = useConfig();
  const { preset } = useNodeMapStyle().style;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={`size-1.5 shrink-0 rounded-full ${AGE_DOT[ageTone(ms, config)]} ${DOT_COLORS[preset]}`}
      />
      <span>{formatDuration(ms)}</span>
    </span>
  );
}

export function Age({
  row,
  now,
  timeZone,
}: {
  row: Row;
  now: number;
  timeZone: string | undefined;
}) {
  const ms = ageOf(row, now);
  if (ms === null) return <Duration ms={null} />;
  switch (row.stage) {
    case 'maintenance':
      return <span title={`since ${formatWhen(row.at, now, timeZone)}`}>{formatDuration(ms)}</span>;
    case 'back':
      return <span className={MUTED}>{formatDuration(ms)}</span>;
    default:
      return <LateAge ms={ms} />;
  }
}

/** An avatar and a name, "you" for the reader. When `oneLine`, the text is cut on its line. */
export function Who({ row, oneLine = false }: { row: Row; oneLine?: boolean }) {
  const portraitOf = usePortraitOf();
  const text = whoText(row);
  if (text === null) return <Nothing word="unknown" />;
  const { holders, startedBy } = row.who;
  const people = holders.length > 0 ? holders.map((h) => h.user) : startedBy ? [startedBy] : [];
  if (people.length === 0) return <span className="text-(--color-text-muted)">{text}</span>;
  return (
    // align-middle: on the baseline of a picture, the name goes up and the row grows.
    <span className="inline-flex max-w-full items-center gap-2 align-middle">
      {/* The names say who: the avatars are for the eye. */}
      <span aria-hidden="true" className="-my-1 inline-flex shrink-0">
        {people.length === 1 ? (
          <Avatar name={people[0]!} src={portraitOf(people[0]!)} size="xs" />
        ) : (
          <AvatarGroup
            size="xs"
            max={3}
            avatars={people.map((name) => ({ name, src: portraitOf(name) }))}
          />
        )}
      </span>
      {oneLine ? (
        <Cut text={text} className="min-w-0" />
      ) : (
        <span className={row.stage === 'back' ? MUTED : undefined}>{text}</span>
      )}
    </span>
  );
}

export function LastUpdateCell({ row, now }: { row: Row; now: number }) {
  if (row.noUpdateFor !== null) {
    return <Cut text={noUpdateText(row.noUpdateFor)} className={NO_UPDATE_TONE} />;
  }
  const update = row.lastUpdate;
  // Nothing written yet.
  if (update === null) return <Nothing word="none" />;
  switch (update.kind) {
    case 'entry':
      return <Cut text={entryText(update, now)} />;
    case 'step': {
      const step = `step ${update.step} of ${update.total}`;
      return <Cut text={update.text === null ? step : `${step}: ${update.text}`} />;
    }
    case 'ready':
      return <Cut text={`${update.ready} of ${update.total} ready to finish`} />;
    case 'unknown':
      return <Nothing word="unknown" />;
    case 'out':
      return (
        <span className={MUTED}>
          back <Moment at={row.at} now={now} />
        </span>
      );
  }
}
