// How a source is, on the line of the sources: its dot, the words after its name, its note.
import { freshness, refreshNote } from '../../components/freshness';
import { durationWords } from '../../data/age';
import type { ReadFailure, ReadState, SourceTile } from '../../data/model';
import { noDataText, refusalText } from '../../data/noData';
import { holds } from '../../data/normalize/parts';

export interface SourceInput {
  tile: SourceTile;
  /**
   * The read that the text comes from: the tile of a tool with two reads holds the failure and the
   * age of the worse one, which may be the other.
   */
  counted: ReadState;
  /** true for a pack that answers that it could not read its own tool: its text says why. */
  notRead?: boolean;
  /** false for a pack that the site does not have. */
  installed: boolean;
  /** false for an optional tool that config.json does not name. */
  configured: boolean;
  /** false for what the role does not read. */
  allowed: boolean;
  now: number;
}

export interface SourceState {
  dot: 'ok' | 'old' | 'bad' | 'none';
  /** After the name; null when all is well. */
  words: string | null;
}

/** The failure to tell of: a refusal first, then that of the read the text comes from. */
function failureOf({ tile, counted }: SourceInput): ReadFailure | null {
  const failures = [counted.failure, tile.failure].filter(holds);
  const refusal = failures.find((f) => f.kind === 'refused' || f.kind === 'rejected');
  return refusal ?? failures[0] ?? null;
}

/** Never that a host is in error: only whether the source answers, and with fresh data. */
export function sourceState(input: SourceInput): SourceState {
  const { tile, counted, now } = input;
  if (!input.installed) return { dot: 'none', words: 'not installed' };
  if (!input.configured) return { dot: 'none', words: 'not configured' };
  if (!input.allowed) return { dot: 'none', words: 'for operators only' };
  const failure = failureOf(input);
  if (failure !== null) {
    return { dot: 'bad', words: failure.kind === 'down' ? 'no answer' : 'error' };
  }
  if (input.notRead === true) return { dot: 'bad', words: 'error' };
  const fresh = freshness({ ...tile, asOf: counted.asOf ?? 0 }, now);
  if (fresh === 'none') return { dot: 'none', words: 'no data yet' };
  return fresh === 'ok' ? { dot: 'ok', words: null } : { dot: 'old', words: 'old data' };
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** What a source says, and how old it is; or why it says nothing. */
function said(input: SourceInput, name: string): string[] {
  const { tile, counted, now } = input;
  const { asOf, failure } = counted;
  const age = asOf === null ? null : durationWords(asOf, now);
  const updated = age === null ? [] : [`Updated ${age} ago`];
  const refusal = refusalText(failure, name) ?? refusalText(tile.failure, name);
  if (refusal !== null) return [refusal, ...updated];
  if (age === null || tile.text === '') {
    return [noDataText({ read: counted, source: name }), ...updated];
  }
  if (holds(failure)) {
    const last = `${tile.text}, ${age} ago`;
    return failure.kind === 'down' ? ['Does not answer', last] : [last, failure.message];
  }
  const other = holds(tile.failure) ? [`Another of its reads fails: ${tile.failure.message}`] : [];
  return [tile.text, ...updated, ...other];
}

/** The sentences of its tooltip. `pack`: it gives its own refresh period, and maybe its version. */
export function sourceNote(input: SourceInput, name: string, pack: boolean): string[] {
  if (!input.installed) return ['Not installed on this site.'];
  if (!input.configured) return ['Not configured on this site.'];
  if (!input.allowed) return ['Its lines are for operators only.'];
  const note = pack ? refreshNote(input.tile, name) : null;
  return [...said(input, name).map(sentence), ...(note === null ? [] : [note])];
}
