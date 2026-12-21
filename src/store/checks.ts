// The checks of the store's writes, made before it writes anything: each throws the message the
// user sees, the first refusal in the order given. `known` says whether the store knows a host.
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
import { PLAN_USER, type StorePlan } from './plans';

/** Throws `<what> needs a user.` for a blank user. */
export function needUser(user: string, what: string): void {
  if (user.trim() === '') throw new Error(`${what} needs a user.`);
}

/** Throws for the first host the store does not know, as the inventory words it. */
export function needKnown(hosts: readonly string[], known: (host: string) => boolean): void {
  for (const name of hosts) if (!known(name)) throw new Error(`${name} is not in the inventory`);
}

/**
 * A note's checks: a node at least, every one known, a user, then a text of one line of 1 to
 * `STORE_TEXT_MAX` characters (`validateNote`).
 */
export function checkNote(
  hosts: readonly string[],
  text: string,
  user: string,
  known: (host: string) => boolean
): void {
  if (hosts.length === 0) throw new Error('A note needs a node.');
  needKnown(hosts, known);
  needUser(user, 'A note');
  const error = validateNote(text);
  if (error !== null) throw new Error(error);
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
  if (error !== null) throw new Error(error);
  const optional = (field: 'part' | 'serial' | 'ticket'): string | null => {
    const text = entry[field] ?? '';
    const refused = validateLogbookField(field, text);
    if (refused !== null) throw new Error(refused);
    return text.trim() === '' ? null : text.trim();
  };
  const part = optional('part');
  const serial = optional('serial');
  const ticket = optional('ticket');
  return { text: entry.text.trim(), part, serial, ticket };
}

/**
 * An action record's checks: every host known, a user, then a reason of one line of at most
 * `STORE_TEXT_MAX` characters, or none. No host is allowed: a silence with no host matcher.
 */
export function checkActionRecord(
  record: ActionRecord,
  user: string,
  known: (host: string) => boolean
): void {
  needKnown(record.hosts, known);
  needUser(user, 'An action');
  const error = validateOptionalLine(record.text, STORE_TEXT_MAX, 'reason');
  if (error !== null) throw new Error(error);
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
  if (hosts.length === 0) throw new Error('A release needs a node.');
  needKnown(hosts, known);
  needUser(user, 'A release');
}

/**
 * A silence link's checks: a node at least, every one known. Whether the silence exists is
 * Alertmanager's to say, not the store's.
 */
export function checkSilenceLink(hosts: readonly string[], known: (host: string) => boolean): void {
  if (hosts.length === 0) throw new Error('A silence link needs a node.');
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
  if (hosts.length === 0) throw new Error('A plan needs a node.');
  needKnown(hosts, known);
  needUser(user, 'A plan');
  const refused =
    planWindowError(input, now) ??
    assigneeError(input.assignee) ??
    reasonError(input.reason, id, user);
  if (refused !== null) throw new Error(refused);
  return hosts;
}

// "2026-12-17 08:00", from the ISO form: never the machine's zone.
const minute = (at: number) => new Date(at).toISOString().slice(0, 16).replace('T', ' ');

// The refusal of an overlap, in UTC, with the window the check counted: from the drain.
function overlapMessage(plan: StorePlan, name: string): string {
  const from = minute(plan.drainAt);
  const to = minute(plan.endsAt);
  const end = to.slice(0, 10) === from.slice(0, 10) ? to.slice(11) : to;
  return `${name} is in "${plan.reason}" from ${from} to ${end} UTC.`;
}

/**
 * Why `plan` cannot take its nodes among `plans`, or null (`planConflict`): a Drain only plan with
 * no Slurm node (`isSlurm`), or the first of its nodes another plan holds in its window, with that
 * plan's reason and window in UTC.
 */
export function planConflictError(
  plans: readonly StorePlan[],
  plan: PlanInput,
  isSlurm: (host: string) => boolean,
  now: number
): string | null {
  const conflict = planConflict(plans, plan, isSlurm, now);
  if (conflict === null) return null;
  if (conflict.type === 'no-slurm') return NO_SLURM_NODE;
  return overlapMessage(
    plans.find((p) => p.id === conflict.plan)!,
    conflict.host
  );
}

/** A person's change to a plan, a cancel or an End now: a user, and a reason the store keeps. */
export function checkPlanChange(reason: string, user: string): void {
  needUser(user, 'A plan change');
  const error = validateReason(reason, STORE_TEXT_MAX);
  if (error !== null) throw new Error(error);
}
