// The node menus, Power and Actions, for a list of nodes: each item, the nodes it acts on, why it
// is disabled, and its dot. Pure: the host page, the palette and the panel draw them. One node gets
// the host page's menu; more get every item, each said for the nodes it can act on.
import type { Host, Silence, Snapshot } from '../../data/model';
import { NO_SLURM_NODE } from '../../data/plans';
import {
  inMaintenance,
  isStale,
  productionOf,
  slurmOut,
  type ProductionInput,
} from '../../data/production';
import { hostsOf, silencesOn } from '../../data/silences';
import type { Can, StoreRole } from '../../data/source';
import {
  INVENTORY_ASK,
  SILENCE_ASK,
  menuDescription,
  menuLabel,
  type NodeActionKey,
} from '../actionAsks';
import { needOf, roleRefusal } from './guards';

export type MenuGroup =
  'power' | 'boot' | 'production' | 'alertmanager' | 'supervision' | 'slurm' | 'inventory';

/** Why Expire silence… is disabled on nodes no active silence is on, and why nothing was sent. */
export const NO_SILENCE = 'No silence on these nodes.';

export interface MenuItem {
  key: NodeActionKey;
  group: MenuGroup;
  /** "Drain…", "Network (PXE)": `menuLabel`. */
  label: string;
  /**
   * What the item says under its label: why it is disabled when it is, as the host page says
   * "Already on.", else its sentence. Edit inventory keeps its sentence: its "Coming next" is a badge.
   */
  description: string;
  /** The nodes it acts on, in the order given. */
  hosts: string[];
  /** The nodes it does not act on, and why, in the dialog's words: "already on". */
  leftOut: { host: string; why: string }[];
  /** Why it cannot be picked; null when it can. */
  disabled: string | null;
  /** One of the nodes is in the state it handles: the host page's dot, a `HealthDot`, counted in N. */
  dot: boolean;
}

export interface MenuContext {
  role: StoreRole;
  /** What the source can do: an item it cannot serve is left out. */
  can: Can;
  /** The time of each pack's data: what a pack says of a node counts while it is fresh. */
  sources: Snapshot['sources'];
  /**
   * While the host page's run goes on its node, why Take out of production is disabled, in the
   * words of its card ("Back to production is still running."). The item stays in the menu.
   */
  running?: string | null;
  /** Alertmanager's silences: Expire silence… acts on the nodes an active one is on. */
  silences: readonly Silence[];
}

/** A node as the rules read it. */
interface NodeView {
  host: Host;
  input: ProductionInput;
  /** What Operation says of its power; null when it does not vouch for it: the pack answers. */
  power: 'on' | 'off' | null;
  /** An active silence is on it. */
  silenced: boolean;
}

interface RuleBase {
  key: NodeActionKey;
  group: MenuGroup;
  /** The node is in the state the item handles. */
  dot?: (n: NodeView) => boolean;
}

/** An item that acts on every node: only the role disables it. */
interface EveryNodeRule extends RuleBase {
  why?: undefined;
  one?: undefined;
  none?: undefined;
}

/** An item that leaves nodes out says why, and why it is disabled when it acts on none. */
interface SomeNodesRule extends RuleBase {
  /** Why the item leaves the node out, or null when it acts on it. */
  why: (n: NodeView) => string | null;
  /**
   * On one node, as the host page draws it: `show`, the item is in the menu only when it applies
   * (Start or End maintenance, Drain or Resume); `disabled`, it is there, disabled with these words
   * when it does not apply; `acts`, it acts on the node whatever its state. Absent: `none`'s words.
   */
  one?: { show: (n: NodeView) => boolean } | { disabled: string } | 'acts';
  /** Why it is disabled when it acts on none of the nodes. */
  none: (count: number, nodes: NodeView[]) => string;
}

type Rule = EveryNodeRule | SomeNodesRule;

const isSlurm = (n: NodeView) => n.host.slurm !== null;
/** "Both are", "All 3 are": the nodes an item acts on none of. */
const allAre = (count: number) => (count === 2 ? 'Both are' : `All ${count} are`);
const slurmInProduction = (n: NodeView) => isSlurm(n) && productionOf(n.input).state === 'in';
const supervisionSays = (n: NodeView) => !isStale(n.input, 'supervision');
const slurmSays = (n: NodeView) => !isStale(n.input, 'slurm');

/** Spec §7's table, in its order. */
const RULES: Rule[] = [
  {
    key: 'powerOn',
    group: 'power',
    why: (n) => (n.power === 'on' ? 'already on' : null),
    one: { disabled: 'Already on.' },
    none: (count) => `${allAre(count)} already on.`,
  },
  {
    key: 'powerOff',
    group: 'power',
    why: (n) => (n.power === 'off' ? 'already off' : null),
    one: { disabled: 'Already off.' },
    none: (count) => `${allAre(count)} already off.`,
  },
  {
    key: 'powerReset',
    group: 'power',
    why: (n) => (n.power === 'off' ? 'not on' : null),
    // The host page never disables it: on one node the pack answers for a node that is off.
    one: 'acts',
    none: () => 'None of them is on.',
  },
  { key: 'bootPxe', group: 'boot' },
  { key: 'bootDisk', group: 'boot' },
  { key: 'bootBios', group: 'boot' },
  {
    key: 'takeOut',
    group: 'production',
    why: (n) => (slurmInProduction(n) ? null : 'not a Slurm node in production'),
    one: { show: slurmInProduction },
    none: () => 'None of them is a Slurm node in production.',
  },
  // A silence can come before the alert: Silence… acts on every node. Neither carries a dot, so N
  // stays a count of production states.
  { key: 'silence', group: 'alertmanager' },
  {
    key: 'expireSilence',
    group: 'alertmanager',
    why: (n) => (n.silenced ? null : 'no silence'),
    one: { disabled: 'No silence on this node.' },
    none: () => NO_SILENCE,
  },
  {
    key: 'ack',
    group: 'supervision',
    why: (n) => (n.host.latched ? null : 'no latched error'),
    one: { disabled: 'Nothing to acknowledge: no latched error.' },
    none: () => 'No latched error on these nodes.',
    dot: (n) => n.host.latched && supervisionSays(n),
  },
  {
    key: 'maintStart',
    group: 'supervision',
    why: (n) => (inMaintenance(n.host) ? 'already in maintenance' : null),
    one: { show: (n) => !inMaintenance(n.host) },
    none: (count) => `${allAre(count)} in maintenance already.`,
  },
  {
    key: 'maintStop',
    group: 'supervision',
    why: (n) => (inMaintenance(n.host) ? null : 'not in maintenance'),
    one: { show: (n) => inMaintenance(n.host) },
    none: () => 'None of them is in maintenance.',
    dot: (n) => inMaintenance(n.host) && supervisionSays(n),
  },
  { key: 'note', group: 'supervision' },
  {
    key: 'drain',
    group: 'slurm',
    // A down node can be drained: Slurm then keeps it out once it is back.
    why: (n) =>
      !isSlurm(n) ? 'not a Slurm node' : n.host.slurm === 'drain' ? 'already drained' : null,
    // One node shows Drain or Resume: a down node gets Resume.
    one: { show: (n) => isSlurm(n) && !slurmOut(n.host) },
    none: (count, nodes) =>
      !nodes.some(isSlurm)
        ? NO_SLURM_NODE
        : nodes.every(isSlurm)
          ? `${allAre(count)} drained already.`
          : 'Every Slurm node among them is drained already.',
  },
  {
    key: 'resume',
    group: 'slurm',
    why: (n) => (slurmOut(n.host) ? null : 'not drained or down'),
    one: { show: (n) => slurmOut(n.host) },
    none: () => 'None of them is drained or down.',
    dot: (n) => slurmOut(n.host) && slurmSays(n),
  },
];

/**
 * Why the item of `rule` cannot be picked, the first that holds: the role, then the admin rule,
 * then the host page's run, then no node to act on.
 */
function disabledOf(rule: Rule, nodes: NodeView[], acted: number, ctx: MenuContext): string | null {
  const refusal = roleRefusal(ctx.role, rule.key, nodes.length);
  if (refusal !== null) return refusal;
  if (rule.key === 'takeOut' && ctx.running) return ctx.running;
  // A rule with no `why` acts on every node, and the list is never empty.
  if (acted > 0 || rule.why === undefined) return null;
  if (nodes.length === 1 && typeof rule.one === 'object' && 'disabled' in rule.one) {
    return rule.one.disabled;
  }
  return rule.none(nodes.length, nodes);
}

/** The item of a rule on these nodes; null when one node does not show it. */
function itemOf(rule: Rule, nodes: NodeView[], ctx: MenuContext): MenuItem | null {
  const one = nodes.length === 1 ? nodes[0]! : null;
  if (one !== null && typeof rule.one === 'object' && 'show' in rule.one && !rule.one.show(one)) {
    return null;
  }
  const hosts: string[] = [];
  const leftOut: MenuItem['leftOut'] = [];
  for (const n of nodes) {
    const why = one !== null && rule.one === 'acts' ? null : (rule.why?.(n) ?? null);
    if (why === null) hosts.push(n.host.name);
    else leftOut.push({ host: n.host.name, why });
  }
  const disabled = disabledOf(rule, nodes, hosts.length, ctx);
  const sentence =
    rule.key === 'silence' && !ctx.can.plans
      ? // Its dialog has no "Until the maintenance ends" there.
        SILENCE_ASK.descriptionWithoutPlans
      : // Every node action has a sentence: only Probe now, a button, has none. In the plural on the
        // nodes it acts on, when there are more than one.
        menuDescription(rule.key, hosts.length)!;
  return {
    key: rule.key,
    group: rule.group,
    label: menuLabel(rule.key),
    description: disabled ?? sentence,
    hosts,
    leftOut,
    disabled,
    dot: rule.dot !== undefined && nodes.some(rule.dot),
  };
}

/**
 * The items of Power and Actions for `hosts`, in spec §7's order. On one node, the host page's
 * menu: Start or End maintenance, Drain or Resume, whichever applies, Take out of production on a
 * Slurm node in production, Silence… and Expire silence…, and for the admin Edit inventory,
 * "Coming next". On more, every item, disabled with why when it acts on none of them; Power on,
 * off and reset are the admin's. A viewer gets every item disabled. An item the source cannot serve
 * is left out for every role. A pack with no fresh data on a node puts no dot on it; with no fresh
 * Operation data, every power item acts on the node.
 */
export function menuItems(hosts: readonly Host[], ctx: MenuContext): MenuItem[] {
  // No node, no menu: an item would have nothing to act on and no node to say why.
  if (hosts.length === 0) return [];
  const names = hosts.map((h) => h.name);
  const silenced = new Set(silencesOn(ctx.silences, names).flatMap((s) => hostsOf(s, names)));
  const nodes: NodeView[] = hosts.map((host) => {
    const input = { detail: { host }, sources: ctx.sources };
    // As the host page reads it: with stale Operation data, the pack answers for itself.
    const power =
      !isStale(input, 'operation') && (host.power === 'on' || host.power === 'off')
        ? host.power
        : null;
    return { host, input, power, silenced: silenced.has(host.name) };
  });
  const items = RULES.filter((rule) => ctx.can[needOf(rule.key)]).flatMap(
    (rule) => itemOf(rule, nodes, ctx) ?? []
  );
  if (nodes.length === 1 && ctx.role === 'admin' && ctx.can[needOf('editInventory')]) {
    items.push({
      key: 'editInventory',
      group: 'inventory',
      label: menuLabel('editInventory'),
      description: INVENTORY_ASK.description,
      hosts: [nodes[0]!.host.name],
      leftOut: [],
      disabled: 'Coming next',
      dot: false,
    });
  }
  return items;
}

/** Whether the source serves an item of one of these groups: without one, a menu has no trigger. */
export function servesGroups(groups: readonly MenuGroup[], can: Can): boolean {
  return RULES.some((rule) => groups.includes(rule.group) && can[needOf(rule.key)]);
}

/** N, the count on the Actions button: the dotted items. */
export function handleCount(items: readonly MenuItem[]): number {
  return items.filter((item) => item.dot).length;
}
