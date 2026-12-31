// What BBUI proposes upstream (proposals 6, 7 and 9 to 12 of lab/reference/README.md), on or off:
// the site can answer as today's packs do, without the proposed fields, routes and probe.

export type Proposed = { on(): boolean; set(on: boolean): void };

export function createProposed(on: boolean): Proposed {
  let current = on;
  return {
    on: () => current,
    set(next) {
      current = next;
    },
  };
}
