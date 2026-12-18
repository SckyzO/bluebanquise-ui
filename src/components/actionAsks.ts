import { USER } from '../app/role';
import { EXPIRE_SILENCE, SILENCE, TAKE_OUT_OF_PRODUCTION, actionName } from '../data/actionNames';
import { fold } from '../data/nodeset';
import type { ActionRequest } from '../data/runAction';
import type { Actions } from '../data/source';
import type { PowerAction } from '../data/model';
import { STORE_TEXT_MAX, SUPERVISION_MAX, drainReasonMax } from '../data/validate';

export type ReasonKey = 'ack' | 'maintStart' | 'maintStop' | 'drain';
export type ConfirmKey = 'powerOff' | 'powerReset';
export type DirectKey = 'probe' | 'resume' | 'powerOn' | 'bootPxe' | 'bootDisk' | 'bootBios';
export type ActionKey = ReasonKey | ConfirmKey | DirectKey | 'note';
/** Alertmanager's actions on nodes: they start no pack job. */
export type AlertmanagerKey = 'silence' | 'expireSilence';
/** An item of the node menus: every action on nodes but Probe now, which is a button. */
export type NodeActionKey =
  Exclude<ActionKey, 'probe'> | 'takeOut' | 'editInventory' | AlertmanagerKey;

/** An action that asks for a reason in a dialog. `send` gives the id of its job. */
export interface ReasonAsk {
  name: string;
  /** The sentence under its menu item. */
  description: string;
  /** The sentence on more than one node, when the one-node sentence names its node. */
  descriptionMany?: string;
  title(hosts: string[]): string;
  text: string;
  field: string;
  max: number;
  noLeadingDash: boolean;
  danger: boolean;
  confirm: string;
  send(act: Actions, hosts: string[], text: string): string;
}

/** An action that asks for a confirmation in a dialog. */
export interface ConfirmAsk {
  name: string;
  /** The sentence under its menu item. */
  description: string;
  /** The sentence on more than one node, when the one-node sentence names its node. */
  descriptionMany?: string;
  title(hosts: string[]): string;
  text(hosts: string[]): string;
  confirm: string;
  /** The reason's limit: the pack takes none, the journal keeps it. */
  max: number;
  send(act: Actions, hosts: string[]): string;
}

/**
 * An action its pack takes with no reason. `item` is its menu label when the name does not fit the
 * menu; `description` the sentence under its menu item: Probe now is a button, it has none. Every
 * one but Probe now asks a reason in the action dialog all the same, which the journal keeps.
 */
export interface DirectAsk {
  name: string;
  description?: string;
  /** The sentence on more than one node, when the one-node sentence names its node. */
  descriptionMany?: string;
  item?: string;
  /** The reason's limit: the pack takes none, the journal keeps it. Probe now asks none. */
  max?: number;
  send(act: Actions, hosts: string[]): string;
}

export const REASON_ASKS: Record<ReasonKey, ReasonAsk> = {
  ack: {
    name: actionName('supervision', 'acknowledge'),
    description:
      'Clears the latched error. If the problem is still there, the next pass writes a new one.',
    descriptionMany:
      'Clears their latched errors. Where a problem is still there, the next pass writes a new one.',
    title: (hosts) => `Acknowledge error on ${fold(hosts)}`,
    text: 'The error stops being latched. If the problem is still there, the next probe pass writes a new Error event.',
    field: 'Reason',
    max: SUPERVISION_MAX,
    noLeadingDash: false,
    danger: false,
    confirm: 'Acknowledge error',
    send: (act, hosts, text) => act.ack(hosts, text, USER),
  },
  maintStart: {
    name: actionName('supervision', 'maintenance start'),
    description: 'The probe loop skips this host: no event and no action until it ends.',
    descriptionMany: 'The probe loop skips these nodes: no event and no action until it ends.',
    title: (hosts) => `Start maintenance on ${fold(hosts)}`,
    text: 'The probe loop skips hosts in maintenance: no event and no action until it ends. On-demand probes still work.',
    field: 'Reason',
    max: SUPERVISION_MAX,
    noLeadingDash: false,
    danger: false,
    confirm: 'Start maintenance',
    send: (act, hosts, text) => act.maintStart(hosts, text, USER),
  },
  maintStop: {
    name: actionName('supervision', 'maintenance stop'),
    description: 'The probe loop takes the host back: events and actions start again.',
    descriptionMany: 'The probe loop takes these nodes back: events and actions start again.',
    title: (hosts) => `End maintenance on ${fold(hosts)}`,
    text: 'The host goes back to the regular probe loop.',
    field: 'Reason',
    max: SUPERVISION_MAX,
    noLeadingDash: false,
    danger: false,
    confirm: 'End maintenance',
    send: (act, hosts, text) => act.maintStop(hosts, text, USER),
  },
  drain: {
    name: actionName('slurm', 'drain'),
    description: 'Running jobs finish, no new job starts.',
    title: (hosts) => `Drain ${fold(hosts)}`,
    text: `Running jobs finish, no new job starts. Slurm records the reason as "[${USER}] <reason>", so sinfo -R tells who drained it.`,
    field: 'Reason',
    max: drainReasonMax(USER),
    noLeadingDash: true,
    danger: true,
    confirm: 'Drain',
    send: (act, hosts, text) => act.drain(hosts, text, USER),
  },
};

/**
 * Taking a Slurm node out of production (9.4): a drain, then a maintenance, one reason for both.
 * It has no one call to send: the host page chains the two as its run.
 */
export const TAKE_OUT_ASK = {
  name: TAKE_OUT_OF_PRODUCTION,
  description: 'Drains it in Slurm, then starts maintenance. Asks a reason first.',
  descriptionMany: 'Drains them in Slurm, then starts maintenance. Asks a reason first.',
  // The reason goes to the drain too: the drain's limit holds.
  max: REASON_ASKS.drain.max,
  noLeadingDash: REASON_ASKS.drain.noLeadingDash,
  danger: true,
  confirm: 'Take out',
} as const;

/**
 * Silencing alerts on nodes in Alertmanager: its own dialog asks the scope, the end and a comment,
 * which Alertmanager keeps. BBUI takes 1000 characters of it, as of any text.
 */
export const SILENCE_ASK = {
  name: SILENCE,
  description: 'Mutes an alert, or every alert, for a while or until the maintenance ends.',
  max: STORE_TEXT_MAX,
  confirm: 'Create silence',
} as const;

/**
 * Expiring the silences on nodes: Alertmanager takes no reason to end one, the journal keeps the
 * one typed.
 */
export const EXPIRE_SILENCE_ASK = {
  name: EXPIRE_SILENCE,
  description: 'Ends the silences on it: their alerts notify again.',
  descriptionMany: 'Ends the silences on them: their alerts notify again.',
  max: STORE_TEXT_MAX,
} as const;

/** Editing a host in the inventory is not there yet: the admin sees it disabled, "Coming next". */
export const INVENTORY_ASK = {
  name: 'Edit inventory',
  description: 'Edits this host in the BlueBanquise inventory.',
} as const;

/** Adding a note writes to BBUI's own store, not to a pack: its ask has no job to send. */
export const NOTE_ASK = {
  name: 'Add note',
  description: 'A note for the team, kept by BBUI.',
  title: (host: string) => `Add a note to ${host}`,
  text: 'A note for the team, kept by BBUI.',
  field: 'Note',
  noun: 'note',
  max: STORE_TEXT_MAX,
  confirm: 'Add note',
} as const;

const confirmAsk = (action: 'off' | 'reset', name: string): ConfirmAsk => ({
  name,
  description: 'Running jobs on it are killed. Asks first.',
  descriptionMany: 'Running jobs on them are killed. Asks first.',
  title: (hosts) => `${name} ${fold(hosts)}?`,
  text: (hosts) =>
    `Running jobs on ${hosts.length > 1 ? 'them' : 'it'} are killed. Operation runs bluebanquise-power ${fold(hosts)} power ${action}.`,
  confirm: name,
  max: STORE_TEXT_MAX,
  send: (act, hosts) => act.power(hosts, action, USER),
});

export const CONFIRM_ASKS: Record<ConfirmKey, ConfirmAsk> = {
  powerOff: confirmAsk('off', actionName('operation', 'power off')),
  powerReset: confirmAsk('reset', actionName('operation', 'power reset')),
};

export const DIRECT_ASKS: Record<DirectKey, DirectAsk> = {
  probe: {
    name: actionName('supervision', 'probe'),
    send: (act, hosts) => act.probe(hosts, USER),
  },
  resume: {
    name: actionName('slurm', 'resume'),
    description: 'The node takes jobs again.',
    descriptionMany: 'These nodes take jobs again.',
    max: STORE_TEXT_MAX,
    send: (act, hosts) => act.resume(hosts, USER),
  },
  powerOn: {
    name: actionName('operation', 'power on'),
    description: 'Powers the node on through its BMC.',
    descriptionMany: 'Powers these nodes on through their BMCs.',
    max: STORE_TEXT_MAX,
    send: (act, hosts) => act.power(hosts, 'on', USER),
  },
  bootPxe: {
    name: actionName('operation', 'boot pxe'),
    description: 'Reinstalls the node at its next boot.',
    descriptionMany: 'Reinstalls these nodes at their next boot.',
    item: 'Network (PXE)',
    max: STORE_TEXT_MAX,
    send: (act, hosts) => act.power(hosts, 'pxe', USER),
  },
  bootDisk: {
    name: actionName('operation', 'boot disk'),
    description: 'Boots the installed system.',
    item: 'Disk',
    max: STORE_TEXT_MAX,
    send: (act, hosts) => act.power(hosts, 'disk', USER),
  },
  bootBios: {
    name: actionName('operation', 'boot bios'),
    description: 'Stops in the firmware setup at the next boot.',
    item: 'BIOS setup',
    max: STORE_TEXT_MAX,
    send: (act, hosts) => act.power(hosts, 'bios', USER),
  },
};

/** The Probe now button's tooltip. While a probe job holds the host the button reads "Probing…". */
export const PROBE_TOOLTIP = "Runs this host's probes now, outside the regular loop.";

/** The ask each item of the Power menu stands for. */
export const POWER_KEYS: Record<PowerAction, DirectKey | ConfirmKey> = {
  on: 'powerOn',
  off: 'powerOff',
  reset: 'powerReset',
  pxe: 'bootPxe',
  disk: 'bootDisk',
  bios: 'bootBios',
};

/**
 * What a menu item or button says: the name, ending with "…" when a dialog follows. Every action
 * that changes a node asks a reason (spec §15): only Probe now, and Edit inventory, which is not
 * there yet, open none.
 */
export function menuLabel(key: ActionKey | NodeActionKey): string {
  if (key === 'probe') return DIRECT_ASKS.probe.name;
  if (key === 'note') return `${NOTE_ASK.name}…`;
  if (key === 'takeOut') return `${TAKE_OUT_ASK.name}…`;
  if (key === 'editInventory') return INVENTORY_ASK.name;
  if (key === 'silence') return `${SILENCE_ASK.name}…`;
  if (key === 'expireSilence') return `${EXPIRE_SILENCE_ASK.name}…`;
  if (key in REASON_ASKS) return `${REASON_ASKS[key as ReasonKey].name}…`;
  if (key in CONFIRM_ASKS) return `${CONFIRM_ASKS[key as ConfirmKey].name}…`;
  return `${directName(key as DirectKey)}…`;
}

/**
 * The label of an action its pack takes with no reason, on the old host page, which runs it with no
 * dialog: "Network (PXE)" in its Power menu.
 */
export function directName(key: DirectKey): string {
  const ask = DIRECT_ASKS[key];
  return ask.item ?? ask.name;
}

/** The ask of an action sent on a pack in one call. Take out of production has none: it is two. */
export function askOf(key: ReasonKey | ConfirmKey | DirectKey): ReasonAsk | ConfirmAsk | DirectAsk {
  if (key in REASON_ASKS) return REASON_ASKS[key as ReasonKey];
  if (key in CONFIRM_ASKS) return CONFIRM_ASKS[key as ConfirmKey];
  return DIRECT_ASKS[key as DirectKey];
}

/**
 * What `useRunAction` sends for an ask on `hosts`. `reason` is what the user typed: the journal
 * keeps it whatever the ask, and only an ask with a reason field sends it to its pack too.
 */
export function requestOf(
  ask: ReasonAsk | ConfirmAsk | DirectAsk,
  hosts: string[],
  reason = ''
): ActionRequest {
  return { name: ask.name, hosts, reason, send: (act) => ask.send(act, hosts, reason) };
}

/** The title of a toast: "Drain c[001-004]". */
export function actionToast(name: string, hosts: string[]): string {
  return `${name} ${fold(hosts)}`;
}

/** The sentences of an action: on one node, and on more when that one names its node. */
function sentencesOf(key: ActionKey | NodeActionKey): {
  description?: string;
  descriptionMany?: string;
} {
  if (key === 'note') return NOTE_ASK;
  if (key === 'takeOut') return TAKE_OUT_ASK;
  if (key === 'editInventory') return INVENTORY_ASK;
  if (key === 'silence') return SILENCE_ASK;
  if (key === 'expireSilence') return EXPIRE_SILENCE_ASK;
  if (key in REASON_ASKS) return REASON_ASKS[key as ReasonKey];
  if (key in CONFIRM_ASKS) return CONFIRM_ASKS[key as ConfirmKey];
  return DIRECT_ASKS[key as DirectKey];
}

/**
 * The sentence under a menu item, for the `count` nodes it acts on: "The node takes jobs again.",
 * "These nodes take jobs again."; null for an action that has none (Probe now, a button).
 */
export function menuDescription(key: ActionKey | NodeActionKey, count = 1): string | null {
  const { description, descriptionMany } = sentencesOf(key);
  return (count > 1 ? descriptionMany : undefined) ?? description ?? null;
}
