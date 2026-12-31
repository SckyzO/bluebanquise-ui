// What a source has already made of answers that did not change since.

/**
 * What `make` gave the last time under this name, while every item of `from` is the same, objects by
 * identity; else what it gives now. `from` must hold all that `make` reads and that can change. The
 * result is given again as it is: nobody may write in it.
 */
export type Keep = <R>(name: string, from: readonly unknown[], make: () => R) => R;

/** The memory of one source, empty at first. */
export function createKeep(): Keep {
  const kept = new Map<string, { from: readonly unknown[]; made: unknown }>();
  return <R>(name: string, from: readonly unknown[], make: () => R): R => {
    const last = kept.get(name);
    if (last !== undefined && from.every((item, i) => Object.is(item, last.from[i]))) {
      return last.made as R;
    }
    const made = make();
    kept.set(name, { from, made });
    return made;
  };
}
