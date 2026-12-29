// What the inventory may not say of a host: its rack, its hardware and its OS come from its groups,
// which a federator does not always give.
import type { Host, InventoryHost } from './model';

const FACTS = ['rack', 'hw', 'os'] as const;

export type InventoryFact = (typeof FACTS)[number];

type Facts = Pick<Host, InventoryFact>;

/** The facts at least one host has: one nobody has takes its column, its row and its "Group by" with it. */
export function knownFacts(hosts: readonly Facts[]): ReadonlySet<InventoryFact> {
  return new Set(FACTS.filter((fact) => hosts.some((h) => h[fact] !== null)));
}

/**
 * A fact of a host as a column or a row says it: "Unknown" when only other hosts have it, null
 * when none has, for a row to leave out.
 */
export function factText(
  host: Facts,
  fact: InventoryFact,
  known: ReadonlySet<InventoryFact>
): string | null {
  return host[fact] ?? (known.has(fact) ? 'Unknown' : null);
}

/**
 * The function, hardware and OS groups of a host, for a row that lists them: they have no label
 * of their own there, so an unknown one says which it is.
 */
export function groupTexts(
  host: Pick<InventoryHost, 'group' | 'hw' | 'os'>,
  known: ReadonlySet<InventoryFact>
): string[] {
  return [
    host.group,
    host.hw ?? (known.has('hw') ? 'Unknown hardware' : null),
    host.os ?? (known.has('os') ? 'Unknown OS' : null),
  ].filter((text) => text !== null);
}

/** A value the caller cannot do without; `what` names it and its host: "the rack of c017". */
export function required(value: string | null, what: string): string {
  if (value === null) throw new Error(`The inventory does not give ${what}`);
  return value;
}
