import type { ReactNode } from 'react';
import { CountedSet, Cut } from '../../components/table/cells';
import { isLongSet } from '../../components/table/pageOf';
import { formatDuration } from '../../data/age';
import { fold } from '../../data/nodeset';
import { ChipBadge, LateAge, NewBadge } from './itemCells';
import { MUTED, NODES_COLUMN_WIDEST, STAGE_LABELS, ageOf, countOf, whoText } from './itemText';
import { titleOf } from './rows';
import type { Row } from './stages';

/** The two lines of a row's card on a phone. The card is the link: its nodes are none. */
export function cardLines({
  row,
  now,
  canRead,
  isNew,
}: {
  row: Row;
  now: number;
  canRead: boolean;
  isNew: boolean;
}): { first: ReactNode; second: ReactNode } {
  const ms = ageOf(row, now);
  const [stage, nodes] = [STAGE_LABELS[row.stage], fold(row.hosts)];
  const count = countOf(row);
  const who = whoText(row);
  const age = ms === null ? 'age unknown' : formatDuration(ms);
  const late = ms !== null && (row.stage === 'detected' || row.stage === 'taken');
  const end = who === null ? '' : ` · ${who}`;
  return {
    first: (
      <span className="flex items-center gap-2">
        {row.item !== null && <ChipBadge chip={row.item.chip} />}
        <Cut
          text={titleOf(row, canRead)}
          className={`min-w-0 font-medium ${row.stage === 'back' ? MUTED : ''}`}
        />
        {isNew && <NewBadge />}
      </span>
    ),
    second: (
      <span title={`${stage} · ${nodes}${count && ` ${count}`} · ${age}${end}`}>
        {stage}
        {row.who.mine && <span className="sr-only">, yours</span>} ·{' '}
        {isLongSet(row.hosts, nodes, NODES_COLUMN_WIDEST.setMax) ? (
          <CountedSet hosts={row.hosts} link={false} />
        ) : (
          <>
            <span className="font-mono">{nodes}</span>
            {count && ` ${count}`}
          </>
        )}{' '}
        · {late ? <LateAge ms={ms} /> : age}
        {end}
      </span>
    ),
  };
}
