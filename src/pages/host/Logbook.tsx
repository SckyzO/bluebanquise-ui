import { Button, DataTable, EmptyState, type ColumnDef } from '@sckyzo/cosmos-react';
import { Notebook, NotebookPen } from 'lucide-react';
import { useMemo } from 'react';
import { formatFull, useTimeZone } from '../../app/time';
import { Panel } from '../../components/Panel';
import type { LogbookEntry } from '../../data/model';
import { DemoBadge } from './DemoBadge';

// An optional field left blank.
const NONE = '—';

/**
 * The node's logbook, from BBUI's store: each repair, newest first as the store gives them, with
 * its part, serial and ticket, who wrote it, and when, in full. `onAdd` asks the page for the
 * dialog that writes an entry.
 */
export function Logbook({
  host,
  entries,
  onAdd,
}: {
  host: string;
  entries: LogbookEntry[];
  onAdd: () => void;
}) {
  const timeZone = useTimeZone();
  const columns = useMemo<ColumnDef<LogbookEntry>[]>(
    () => [
      {
        key: 'at',
        label: 'When',
        width: '12rem',
        render: (e) => <span className="whitespace-nowrap">{formatFull(e.at, timeZone)}</span>,
      },
      // What was done takes what the others leave, never under 10rem: the table scrolls first.
      {
        key: 'text',
        label: 'What was done',
        minWidth: '10rem',
        render: (e) => <span className="break-words">{e.text}</span>,
      },
      { key: 'part', label: 'Part', width: '11rem', render: (e) => e.part ?? NONE },
      {
        key: 'serial',
        label: 'Serial',
        width: '9rem',
        render: (e) =>
          e.serial === null ? NONE : <span className="font-mono break-all">{e.serial}</span>,
      },
      { key: 'ticket', label: 'Ticket or RMA', width: '10rem', render: (e) => e.ticket ?? NONE },
      { key: 'by', label: 'By', width: '6rem', render: (e) => e.by },
    ],
    [timeZone]
  );
  return (
    <Panel
      title="Logbook"
      sub="Repairs on this node"
      flush={entries.length > 0}
      action={
        <div className="flex items-center gap-2">
          <DemoBadge what="logbook entries" />
          <Button variant="secondary" size="sm" icon={NotebookPen} onClick={onAdd}>
            Add entry
          </Button>
        </div>
      }
    >
      {entries.length === 0 ? (
        <EmptyState
          compact
          icon={Notebook}
          title="No entry yet"
          description="Write down each part swapped, with its serial and its ticket."
        />
      ) : (
        <DataTable
          aria-label={`Logbook of ${host}`}
          rows={entries}
          columns={columns}
          rowKey={(e) => e.id}
          pagination="auto"
          card={false}
        />
      )}
    </Panel>
  );
}
