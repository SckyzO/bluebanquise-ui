// What the window of the services says of one, under its name.
import { refreshNote } from '../../components/freshness';
import type { Snapshot } from '../../data/model';
import { noDataText } from '../../data/noData';
import { isPack, SERVICE_READS } from '../../data/outages';
import { sentence } from '../../data/sentence';
import type { Service } from '../../data/services';

/** What it gives, why it does not, and for a pack its refresh period and maybe its version. */
export function serviceNotes({ id, name, state, lost, why }: Service, s: Snapshot): string {
  const tile = s.sources[id];
  const { text } = tile;
  const refresh = isPack(id) ? refreshNote(tile, name) : null;
  const said = {
    ok: [text],
    old: [lost, text],
    // The text of a Slurm pack that cannot read Slurm is the reason itself.
    down: [lost, why, text === '' || text === why ? null : `Last answer: ${text}`],
    waiting: [noDataText({ read: s.reads[SERVICE_READS[id][0]], source: name })],
  }[state];
  return [...said, refresh]
    .filter((note) => note !== null && note !== '')
    .map((note) => sentence(note!))
    .join(' ');
}
