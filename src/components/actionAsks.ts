import { USER } from '../app/role';
import { actionName } from '../data/actionNames';
import { fold } from '../data/nodeset';
import type { ActionRequest } from '../data/runAction';
import type { Actions } from '../data/source';
import type { PowerAction } from '../data/model';
import { STORE_TEXT_MAX, SUPERVISION_MAX, drainReasonMax } from '../data/validate';

export type ReasonKey = 'ack' | 'maintStart' | 'maintStop' | 'drain';
export type ConfirmKey = 'powerOff' | 'powerReset';
export type DirectKey = 'probe' | 'resume' | 'powerOn' | 'bootPxe' | 'bootDisk' | 'bootBios';
export type ActionKey = ReasonKey | ConfirmKey | DirectKey | 'note';

/** An action that asks for a reason in a dialog. `send` gives the id of its job. */
export interface ReasonAsk {
  name: string;
  /** The sentence under its menu item. */
  description: string;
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
  title(hosts: string[]): string;
  text(hosts: string[]): string;
  confirm: string;
  send(act: Actions, hosts: string[]): string;
}

/**
 * An action that asks nothing. `item` is its menu label when the name does not fit the menu;
 * `description` the sentence under its menu item: Probe now is a button, it has none.
 */
export interface DirectAsk {
  name: string;
  description?: string;
  item?: string;
  send(act: Actions, hosts: string[]): string;
}

export const REASON_ASKS: Record<ReasonKey, ReasonAsk> = {
  ack: {
    name: actionName('supervision', 'acknowledge'),
    description:
      'Clears the latched error. If the problem is still there, the next pass writes a new one.',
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
  title: (hosts) => `${name} ${fold(hosts)}?`,
  text: (hosts) =>
    `Running jobs on ${hosts.length > 1 ? 'them' : 'it'} are killed. Operation runs bluebanquise-power ${fold(hosts)} power ${action}.`,
  confirm: name,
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
    send: (act, hosts) => act.resume(hosts, USER),
  },
  powerOn: {
    name: actionName('operation', 'power on'),
    description: 'Powers the node on through its BMC.',
    send: (act, hosts) => act.power(hosts, 'on', USER),
  },
  bootPxe: {
    name: actionName('operation', 'boot pxe'),
    description: 'Reinstalls the node at its next boot.',
    item: 'Network (PXE)',
    send: (act, hosts) => act.power(hosts, 'pxe', USER),
  },
  bootDisk: {
    name: actionName('operation', 'boot disk'),
    description: 'Boots the installed system.',
    item: 'Disk',
    send: (act, hosts) => act.power(hosts, 'disk', USER),
  },
  bootBios: {
    name: actionName('operation', 'boot bios'),
    description: 'Stops in the firmware setup at the next boot.',
    item: 'BIOS setup',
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

/** What a menu item or button says: the name, ending with "…" when a dialog follows. */
export function menuLabel(key: ActionKey): string {
  if (key === 'note') return `${NOTE_ASK.name}…`;
  if (key in REASON_ASKS) return `${REASON_ASKS[key as ReasonKey].name}…`;
  if (key in CONFIRM_ASKS) return `${CONFIRM_ASKS[key as ConfirmKey].name}…`;
  const ask = DIRECT_ASKS[key as DirectKey];
  return ask.item ?? ask.name;
}

/**
 * What `useRunAction` sends for an ask on `hosts`. `reason` is what the user typed: only an ask
 * with a reason field takes it, the others send and journal ''.
 */
export function requestOf(
  ask: ReasonAsk | ConfirmAsk | DirectAsk,
  hosts: string[],
  reason = ''
): ActionRequest {
  const text = 'field' in ask ? reason : '';
  return { name: ask.name, hosts, reason: text, send: (act) => ask.send(act, hosts, text) };
}

/** The title of a toast: "Drain c[001-004]". */
export function actionToast(name: string, hosts: string[]): string {
  return `${name} ${fold(hosts)}`;
}

/** The sentence under a menu item; null for an action that has none (Probe now, a button). */
export function menuDescription(key: ActionKey): string | null {
  if (key === 'note') return NOTE_ASK.description;
  if (key in REASON_ASKS) return REASON_ASKS[key as ReasonKey].description;
  if (key in CONFIRM_ASKS) return CONFIRM_ASKS[key as ConfirmKey].description;
  return DIRECT_ASKS[key as DirectKey].description ?? null;
}
