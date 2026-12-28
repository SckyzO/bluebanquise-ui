// What the action dialog and its result say of an action: its title, its system, the limits of its
// reason and where the reason goes, the nodes it leaves out, and its journal line. Pure.
import { PACK_NAMES } from '../../data/actionNames';
import type { ActionJob } from '../../data/model';
import { fold } from '../../data/nodeset';
import {
  CONFIRM_ASKS,
  DIRECT_ASKS,
  EXPIRE_SILENCE_ASK,
  REASON_ASKS,
  SILENCE_ASK,
  TAKE_OUT_ASK,
  actionToast,
  askOf,
  type ConfirmKey,
  type DirectKey,
  type NodeActionKey,
  type ReasonKey,
} from '../actionAsks';
import { TYPED_COUNT_ABOVE } from './guards';
import type { MenuItem } from './menuItems';
import type { SendKey } from './useBatches';

/**
 * What the dialog sends: every node action but Add note, a store write with its own dialog,
 * Silence, which has its own too, and Edit inventory, which has none.
 */
export type DialogKey = Exclude<NodeActionKey, 'note' | 'editInventory' | 'silence'>;

/** A menu item the action dialog sends. */
export type ActionItem = MenuItem & { key: DialogKey };

export const isActionItem = (item: MenuItem): item is ActionItem =>
  item.key !== 'note' && item.key !== 'editInventory' && item.key !== 'silence';

/** The system of the silences, which is no pack: it starts no job. */
export const ALERTMANAGER = 'Alertmanager';

/** A silence's id as the dialogs say it: its first 8 characters, as a job's in the Job column. */
export const shortId = (id: string) => (id.length > 8 ? `${id.slice(0, 8)}…` : id);

/** "c017", or "4 nodes" past one: the action dialog's and the silence dialog's titles. */
export const nodesText = (hosts: readonly string[]) =>
  hosts.length === 1 ? hosts[0]! : `${hosts.length} nodes`;

/** The name of what `key` sends, as the notices and the journal say it. */
export function nameOf(key: SendKey): string {
  if (key === 'takeOut') return TAKE_OUT_ASK.name;
  if (key === 'silence') return SILENCE_ASK.name;
  if (key === 'expireSilence') return EXPIRE_SILENCE_ASK.name;
  return askOf(key).name;
}

/** The actions whose name takes its nodes after "on", as the asks' titles do. */
const ON = new Set<SendKey>([
  'probe',
  'ack',
  'maintStart',
  'maintStop',
  'bootPxe',
  'bootDisk',
  'bootBios',
  'expireSilence',
]);

/**
 * "Drain 4 nodes", "Acknowledge error on c017", "Take c017 out of production", "Expire silence on
 * 4 nodes".
 */
export function actionTitle(key: SendKey, hosts: readonly string[]): string {
  const nodes = nodesText(hosts);
  if (key === 'takeOut') return `Take ${nodes} out of production`;
  return `${nameOf(key)}${ON.has(key) ? ' on' : ''} ${nodes}`;
}

/**
 * The title of an action's notice: "Drain c017", "Acknowledge error c017", and past one node the
 * dialog's, "Acknowledge error on 147 nodes", which stays short whatever the set.
 */
export const noticeTitle = (key: SendKey, hosts: string[]): string =>
  hosts.length === 1 ? actionToast(nameOf(key), hosts) : actionTitle(key, hosts);

/** Confirm reads like the title; Take out keeps its own word: "Take out 4 nodes". */
export function confirmLabel(key: DialogKey, hosts: readonly string[]): string {
  return key === 'takeOut'
    ? `${TAKE_OUT_ASK.confirm} ${nodesText(hosts)}`
    : actionTitle(key, hosts);
}

export interface ReasonRule {
  /** The longest reason the action takes, in characters. */
  max: number;
  /** A Slurm reason cannot start with "-": scontrol would read it as an option. */
  noLeadingDash: boolean;
  /** Confirm is the danger button: the action stops jobs or takes nodes out. */
  danger: boolean;
}

/** The reason's limits for `user` and the danger of `key`, from its ask: Take out has the drain's. */
export function reasonRuleOf(key: DialogKey, user: string): ReasonRule {
  if (key === 'takeOut') {
    const { max, noLeadingDash, danger } = TAKE_OUT_ASK;
    return { max: max(user), noLeadingDash, danger };
  }
  if (key in REASON_ASKS) {
    const { max, noLeadingDash, danger } = REASON_ASKS[key as ReasonKey];
    return { max: max(user), noLeadingDash, danger };
  }
  // Power off and reset kill the jobs: the host page asks them as a danger.
  if (key in CONFIRM_ASKS) {
    return { max: CONFIRM_ASKS[key as ConfirmKey].max, noLeadingDash: false, danger: true };
  }
  if (key === 'expireSilence') {
    return { max: EXPIRE_SILENCE_ASK.max, noLeadingDash: false, danger: false };
  }
  // Every direct ask but Probe now, which is a button, has a limit.
  return { max: DIRECT_ASKS[key as DirectKey].max!, noLeadingDash: false, danger: false };
}

/** Where an action goes: a pack, or Alertmanager. */
type System = ActionJob['pack'] | 'alertmanager';

const SYSTEM_NAMES: Record<System, string> = { ...PACK_NAMES, alertmanager: ALERTMANAGER };

const SYSTEMS: Record<DialogKey, System[]> = {
  ack: ['supervision'],
  maintStart: ['supervision'],
  maintStop: ['supervision'],
  drain: ['slurm'],
  resume: ['slurm'],
  // A drain, then a maintenance.
  takeOut: ['slurm', 'supervision'],
  powerOn: ['operation'],
  powerOff: ['operation'],
  powerReset: ['operation'],
  bootPxe: ['operation'],
  bootDisk: ['operation'],
  bootBios: ['operation'],
  expireSilence: ['alertmanager'],
};

/** The systems the action goes to, by name: "Slurm". */
export const systemsOf = (key: DialogKey): string[] =>
  SYSTEMS[key].map((system) => SYSTEM_NAMES[system]);

/** Under the reason: where it goes. Take out drains first, so Slurm shows it too. */
export function reasonHint(key: DialogKey, user: string): string {
  if (key === 'drain' || key === 'takeOut')
    return `Slurm shows it as the drain reason: [${user}] …`;
  if (key === 'maintStart' || key === 'maintStop') {
    return 'Supervision keeps it with the maintenance.';
  }
  return `Kept in the BBUI journal, signed ${user}.`;
}

/**
 * "Left out: c301, c302 (already on); n001 (not a Slurm node)", one group per word, the nodes
 * folded past 16; null when the action leaves none out.
 */
export function leftOutText(leftOut: readonly { host: string; why: string }[]): string | null {
  if (leftOut.length === 0) return null;
  const byWhy = new Map<string, string[]>();
  for (const { host, why } of leftOut) {
    const hosts = byWhy.get(why);
    if (hosts === undefined) byWhy.set(why, [host]);
    else hosts.push(host);
  }
  const groups = [...byWhy].map(
    ([why, hosts]) =>
      `${hosts.length > TYPED_COUNT_ABOVE ? fold(hosts) : hosts.join(', ')} (${why})`
  );
  return `Left out: ${groups.join('; ')}`;
}

const VERBS: Record<DialogKey, string> = {
  ack: 'acknowledged the error of',
  maintStart: 'started maintenance on',
  maintStop: 'ended maintenance on',
  takeOut: 'took out of production',
  drain: 'drained',
  resume: 'resumed',
  powerOn: 'powered on',
  powerOff: 'powered off',
  powerReset: 'reset',
  bootPxe: 'set the next boot to network (PXE) on',
  bootDisk: 'set the next boot to disk on',
  bootBios: 'set the next boot to BIOS setup on',
  expireSilence: 'expired the silences on',
};

/** Who did what to which nodes, as the journal line of the result says it: "jdoe drained c[301-304]". */
export function journalLead({
  key,
  hosts,
  by,
}: {
  key: DialogKey;
  hosts: string[];
  by: string;
}): string {
  return `${by} ${VERBS[key]} ${fold(hosts)}`;
}
