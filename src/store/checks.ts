// The checks of the store's writes, made before it writes anything: each throws a `StoreError` with
// the message the user sees, the first refusal in the order given. `known` says whether the store
// knows a host.
import { NO_SLURM_NODE, planConflict, type PlanInput } from '../data/plans';
import type { ActionRecord } from '../data/runAction';
import {
  STORE_TEXT_MAX,
  assigneeError,
  drainReasonMax,
  planSuffix,
  planWindowError,
  validateLogbookField,
  validateNote,
  validateOptionalLine,
  validateReason,
} from '../data/validate';
import type { BbuiLogbookPost } from '../data/wire';
import { StoreError } from './errors';
import type { EndedKey } from './firstSeen';
import { PLAN_USER, type StorePlan } from './plans';

/** Throws `<what> needs a user.` for a blank user. */
export function needUser(user: string, what: string): void {
  if (user.trim() === '') throw new StoreError('invalid', `${what} needs a user.`);
}

/** Throws for the first host the store does not know, as the inventory words it. */
export function needKnown(hosts: readonly string[], known: (host: string) => boolean): void {
  for (const name of hosts)
    if (!known(name)) throw new StoreError('unknown', `${name} is not in the inventory`);
}

/**
 * A note's checks: a node at least, every one known, a user, then a text of 1 to
 * `STORE_TEXT_MAX` characters, on one line or several (`validateNote`). Gives the text to keep, trimmed.
 */
export function checkNote(
  hosts: readonly string[],
  text: string,
  user: string,
  known: (host: string) => boolean
): string {
  if (hosts.length === 0) throw new StoreError('invalid', 'A note needs a node.');
  needKnown(hosts, known);
  needUser(user, 'A note');
  const error = validateNote(text);
  if (error !== null) throw new StoreError('invalid', error);
  return text.trim();
}

/**
 * A logbook entry's checks: a known host, a user, the text, then the part, serial and ticket, each
 * refusal naming its field (`validateLogbookField`). Gives the fields trimmed, a blank optional one
 * as null.
 */
export function logbookFields(
  host: string,
  entry: BbuiLogbookPost,
  user: string,
  known: (host: string) => boolean
): BbuiLogbookPost {
  needKnown([host], known);
  needUser(user, 'A logbook entry');
  const error = validateLogbookField('text', entry.text);
  if (error !== null) throw new StoreError('invalid', error);
  const optional = (field: 'part' | 'serial' | 'ticket'): string | null => {
    const text = entry[field] ?? '';
    const refused = validateLogbookField(field, text);
    if (refused !== null) throw new StoreError('invalid', refused);
    return text.trim() === '' ? null : text.trim();
  };
  const part = optional('part');
  const serial = optional('serial');
  const ticket = optional('ticket');
  return { text: entry.text.trim(), part, serial, ticket };
}

// Whether a date can hold the time: not NaN, nor so far that no answer could write it.
const isTime = (at: number) => !Number.isNaN(new Date(at).getTime());

/** The longest name an action takes. */
const ACTION_NAME_MAX = 100;

/**
 * An action record's checks: every host known, a user, a name of one line of at most
 * `ACTION_NAME_MAX` characters, a reason of one line of at most `STORE_TEXT_MAX` characters or
 * none, then, when it has them, a number of batches its nodes can fill and a valid time out. No
 * host is allowed: a silence with no host matcher. Gives the record as the store keeps it, its name
 * and reason trimmed. A time out later than `now` is kept as unknown: the action has gone to its
 * pack already, so a clock ahead of the store's must not lose its record.
 */
export function checkActionRecord(
  record: ActionRecord,
  user: string,
  now: number,
  known: (host: string) => boolean
): ActionRecord {
  needKnown(record.hosts, known);
  needUser(user, 'An action');
  const error =
    validateReason(record.action, ACTION_NAME_MAX, { noun: 'action name' }) ??
    validateOptionalLine(record.text, STORE_TEXT_MAX, 'reason');
  if (error !== null) throw new StoreError('invalid', error);
  const { batches, outSince } = record;
  // The record names every node of the action, whatever the batch it went in.
  const most = record.hosts.length;
  if (batches !== undefined && !(Number.isInteger(batches) && batches >= 1 && batches <= most)) {
    throw new StoreError(
      'invalid',
      'An action goes in a whole number of batches, 1 or more, with a node at least in each.'
    );
  }
  const kept = { ...record, action: record.action.trim(), text: record.text.trim() };
  if (outSince === undefined || outSince === null) return kept;
  if (!isTime(outSince)) {
    throw new StoreError('invalid', 'The time the nodes left production is not a valid time.');
  }
  return { ...kept, outSince: outSince <= now ? outSince : null };
}

/**
 * A first-seen report's checks: a valid time, which every board writes, then no key with a null
 * character, which PostgreSQL cannot store. The other control characters pass: a key carries a
 * Slurm reason, and one odd reason must not drop the whole report. Gives the time to keep: `at`, or
 * `now` when a client's clock is ahead.
 */
export function checkFirstSeen(at: number, keys: readonly string[], now: number): number {
  if (!isTime(at)) {
    throw new StoreError('invalid', 'The time a signal was first seen is not a valid time.');
  }
  needStorable(keys);
  return Math.min(at, now);
}

/** The same checks of the keys that ended. Gives them with the times to keep, `now` at most. */
export function checkEnded(ended: readonly EndedKey[], now: number): EndedKey[] {
  if (!ended.every(({ at }) => isTime(at))) {
    throw new StoreError('invalid', 'The time a signal ended is not a valid time.');
  }
  needStorable(ended.map(({ key }) => key));
  return ended.map(({ key, at }) => ({ key, at: Math.min(at, now) }));
}

function needStorable(keys: readonly string[]): void {
  if (keys.some((key) => key.includes('\0'))) {
    throw new StoreError('invalid', 'The key of a signal cannot hold a null character.');
  }
}

/** A claim's checks: every host known, then a user. No host is nothing to take, not a refusal. */
export function checkClaim(
  hosts: readonly string[],
  user: string,
  known: (host: string) => boolean
): void {
  needKnown(hosts, known);
  needUser(user, 'A claim');
}

/** A release's checks: a node at least, every one known, then a user. */
export function checkRelease(
  hosts: readonly string[],
  user: string,
  known: (host: string) => boolean
): void {
  if (hosts.length === 0) throw new StoreError('invalid', 'A release needs a node.');
  needKnown(hosts, known);
  needUser(user, 'A release');
}

/**
 * A silence link's checks: a node at least, every one known. Whether the silence exists is
 * Alertmanager's to say, not the store's.
 */
export function checkSilenceLink(hosts: readonly string[], known: (host: string) => boolean): void {
  if (hosts.length === 0) throw new StoreError('invalid', 'A silence link needs a node.');
  needKnown(hosts, known);
}

// The checks of a plan, made before the store takes it, and of a person's change to one.

// The drain's own check, on the text it will send with the plan's real id: a reason the drain would
// refuse is refused now, not hours later in a timer. The reason alone goes first, against what is
// left of the limit, so the message counts what was typed.
function reasonError(reason: string, id: string, author: string): string | null {
  const suffix = planSuffix(id, author);
  const dash = { noLeadingDash: true };
  return (
    validateReason(reason, drainReasonMax(PLAN_USER) - [...suffix].length, dash) ??
    validateReason(`${reason.trim()}${suffix}`, drainReasonMax(PLAN_USER), dash)
  );
}

/**
 * A plan's checks, by `user`, its author, under the id `id` it will take: a node at least, every
 * one known, a user, then its times (`planWindowError`), who intervenes (`assigneeError`) and its
 * reason, as its drain will check it. Gives the plan's nodes, each once, in the order given.
 */
export function checkPlan(
  input: PlanInput,
  id: string,
  user: string,
  now: number,
  known: (host: string) => boolean
): string[] {
  const hosts = [...new Set(input.hosts)];
  if (hosts.length === 0) throw new StoreError('invalid', 'A plan needs a node.');
  needKnown(hosts, known);
  needUser(user, 'A plan');
  const refused =
    planWindowError(input, now) ??
    assigneeError(input.assignee) ??
    reasonError(input.reason, id, user);
  if (refused !== null) throw new StoreError('invalid', refused);
  return hosts;
}

/** "2026-12-17 08:00": a minute as the store writes it, in UTC, never in the machine's zone. */
export const minute = (at: number) => new Date(at).toISOString().slice(0, 16).replace('T', ' ');

// The refusal of an overlap, in UTC, with the window the check counted: from the drain.
function overlapMessage(plan: StorePlan, name: string): string {
  const from = minute(plan.drainAt);
  const to = minute(plan.endsAt);
  const end = to.slice(0, 10) === from.slice(0, 10) ? to.slice(11) : to;
  return `${name} is in "${plan.reason}" from ${from} to ${end} UTC.`;
}

/**
 * Why `plan` cannot take its nodes among `plans`, or null (`planConflict`): a Drain only plan with
 * no Slurm node (`isSlurm`), `invalid`, or the first of its nodes another plan holds in its window,
 * with that plan's reason and window in UTC, `conflict`.
 */
export function planConflictError(
  plans: readonly StorePlan[],
  plan: PlanInput,
  isSlurm: (host: string) => boolean,
  now: number
): StoreError | null {
  const conflict = planConflict(plans, plan, isSlurm, now);
  if (conflict === null) return null;
  if (conflict.type === 'no-slurm') return new StoreError('invalid', NO_SLURM_NODE);
  const holder = plans.find((p) => p.id === conflict.plan)!;
  return new StoreError('conflict', overlapMessage(holder, conflict.host));
}

/** The plan found under `id`. Throws, `unknown`, when there is none. */
export function needPlan<P extends StorePlan>(plan: P | undefined, id: string): P {
  if (plan === undefined) throw new StoreError('unknown', `There is no plan ${id}.`);
  return plan;
}

/** A person's change to a plan, a cancel or an End now: a user, and a reason the store keeps. */
export function checkPlanChange(reason: string, user: string): void {
  needUser(user, 'A plan change');
  const error = validateReason(reason, STORE_TEXT_MAX);
  if (error !== null) throw new StoreError('invalid', error);
}
