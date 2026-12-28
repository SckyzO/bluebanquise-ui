import type { PartState } from '../app/site';
import { kindLabel } from './eventKinds';
import type { ClusterEvent, Host, Removed, SourceId } from './model';
import { fold } from './nodeset';
import { isInstalled } from './packs';
import { noHostDataText, type HostInput } from './production';
import { supervisionReason } from './slurmReason';

export type JournalSource = 'note' | 'logbook' | SourceId;

/** The word that names a line's source, in the Journal. */
export const JOURNAL_LABELS: Record<JournalSource, string> = {
  note: 'NOTE',
  logbook: 'LOGBOOK',
  supervision: 'SUPERVISION',
  operation: 'OPERATION',
  slurm: 'SLURM',
  alertmanager: 'ALERTS',
  prometheus: 'PROMETHEUS',
  loki: 'LOKI',
};

export interface JournalLine {
  /** `note:<id>`, `logbook:<id>` or `event:<id>`: unique across the sources. */
  id: string;
  source: JournalSource;
  text: string;
  /** null for an automatic event, whose user is its source. */
  by: string | null;
  at: number;
  /** A note on several nodes: the node set it was written on; else null. */
  set: string | null;
  /** The store's entry of a note or a logbook line, with its whole set; null for an event. */
  stored: { id: string; hosts: string[]; removed: Removed | null } | null;
  /** A logbook entry's fields. */
  entry?: { part: string | null; serial: string | null; ticket: string | null };
}

export type JournalFilter = 'all' | 'notes' | 'logbook' | 'events';

export const JOURNAL_DAY_MS = 24 * 3600 * 1000;
export const JOURNAL_CARD_MAX = 8;

// Supervision's on_fail drain that worked. The pack adds the first line the command prints: nothing
// from `scontrol`, `<host> drained` from the Slurm pack's own command.
const ON_FAIL_DRAINED = 'on_fail exited with code 0';

const isOnFailDrain = ({ src, kind, host, text }: ClusterEvent): boolean =>
  src === 'supervision' &&
  kind === 'Action' &&
  (text === ON_FAIL_DRAINED || text === `${ON_FAIL_DRAINED}: ${host} drained`);

/** `lastDrain` is the time of the newest of these events that is an on_fail drain. */
function eventText(
  event: ClusterEvent,
  { name, slurmReason, slurmReasonAt }: Pick<Host, 'name' | 'slurmReason' | 'slurmReasonAt'>,
  lastDrain: number
): string {
  if (!isOnFailDrain(event)) return `${kindLabel(event.kind)}: ${event.text}`;
  // Slurm's reason, when it was written by then and is still Supervision's. One whose time is lost,
  // since the node stopped answering, is of the last drain: each one writes over the reason.
  const checks = (slurmReasonAt ?? lastDrain) <= event.ts ? supervisionReason(slurmReason) : null;
  return checks ? `drained ${name} in Slurm: ${checks}` : `drained ${name} in Slurm`;
}

/** A host's notes, logbook entries and events as one list, newest first. */
export function journalOf({ detail, events }: Pick<HostInput, 'detail' | 'events'>): JournalLine[] {
  const lastDrain = Math.max(...events.filter(isOnFailDrain).map((e) => e.ts));
  const lines: JournalLine[] = [
    ...(detail.store?.notes ?? []).map((n): JournalLine => ({
      id: `note:${n.id}`,
      source: 'note',
      text: n.text,
      by: n.by,
      at: n.at,
      set: n.hosts.length > 1 ? fold(n.hosts) : null,
      stored: { id: n.id, hosts: n.hosts, removed: n.removed },
    })),
    ...(detail.store?.logbook ?? []).map((l): JournalLine => ({
      id: `logbook:${l.id}`,
      source: 'logbook',
      text: l.text,
      by: l.by,
      at: l.at,
      set: null,
      stored: { id: l.id, hosts: [detail.host.name], removed: l.removed },
      entry: { part: l.part, serial: l.serial, ticket: l.ticket },
    })),
    ...events.map((e): JournalLine => ({
      id: `event:${e.id}`,
      source: e.src,
      text: eventText(e, detail.host, lastDrain),
      by: e.user === e.src ? null : e.user,
      at: e.ts,
      set: null,
      stored: null,
    })),
  ];
  // Stable: at an equal time the notes stay before the logbook, which stays before the events.
  return lines.sort((a, b) => b.at - a.at);
}

/**
 * Why a host shows no event, while Supervision has given none of it; null when no event means that
 * it has none. A site without Supervision waits for nothing.
 */
export function eventsSilence({
  detail,
  sources,
}: Pick<HostInput, 'detail' | 'sources'>): string | null {
  const { events: read } = detail.reads;
  if (!isInstalled(sources.supervision)) return null;
  return read.asOf === null || read.failure?.kind === 'absent'
    ? noHostDataText(detail.host, read)
    : null;
}

/**
 * Whether the events wait for Loki, which has the audit of the packs: without Supervision, whose
 * events come host by host, nothing else gives one.
 */
export const needsAudit = ({ detail, sources }: Pick<HostInput, 'detail' | 'sources'>): boolean =>
  detail.store === null && !isInstalled(sources.supervision);

/** By where the journal shows: the last 24 h on the card, all of it on its page. */
const NO_LINE = {
  card: {
    read: 'Nothing happened in 24 h',
    supervision: 'No note, logbook entry or Supervision event in 24 h',
    missing: 'No note or logbook entry in 24 h. The events of the packs are not connected yet.',
    unset: 'No note or logbook entry in 24 h',
  },
  page: {
    read: 'Nothing in this journal yet.',
    supervision: 'No note, logbook entry or Supervision event yet.',
    missing: 'No note or logbook entry yet. The events of the packs are not connected yet.',
    unset: 'No note or logbook entry yet.',
  },
};

/**
 * Whether the only events read of the packs are Supervision's: they come host by host, the rest is
 * in the audit.
 */
export const onlySupervisionEvents = (
  { sources }: Pick<HostInput, 'sources'>,
  audit: PartState
): boolean => audit !== 'read' && isInstalled(sources.supervision);

/**
 * What a journal with a store says with no line to show. While BBUI does not read the audit of the
 * packs, which Loki has, it names what it does read: an action of Slurm or Operation may have
 * happened. Supervision's events come without the audit.
 */
export function noLineText(
  input: Pick<HostInput, 'sources'>,
  audit: PartState,
  where: keyof typeof NO_LINE
): string {
  return NO_LINE[where][onlySupervisionEvents(input, audit) ? 'supervision' : audit];
}

/** The lines of the last 24 h, all of them: the count of the links row. */
export function lastDay(lines: JournalLine[], now: number): JournalLine[] {
  return lines.filter((l) => l.at >= now - JOURNAL_DAY_MS);
}

/** The lines of the last 24 h, at most eight. */
export function cardLines(lines: JournalLine[], now: number): JournalLine[] {
  return lastDay(lines, now).slice(0, JOURNAL_CARD_MAX);
}

export function filterLines(lines: JournalLine[], filter: JournalFilter): JournalLine[] {
  switch (filter) {
    case 'all':
      return lines;
    case 'notes':
      return lines.filter((l) => l.source === 'note');
    case 'logbook':
      return lines.filter((l) => l.source === 'logbook');
    case 'events':
      return lines.filter((l) => l.source !== 'note' && l.source !== 'logbook');
  }
}
