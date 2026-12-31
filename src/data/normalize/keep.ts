// What a source has already made of answers that did not change since.

/**
 * What `make` gave the last time under this name, while every item of `from` is the same, objects by
 * identity; else what it gives now. `from` must hold all that `make` reads and that can change. The
 * result is given again as it is: nobody may write in it.
 */
export type Keep = <R>(name: string, from: readonly unknown[], make: () => R) => R;

/** An object by a reference that does not hold it: an answer that another has replaced can go at once. */
const markOf = (item: unknown): unknown =>
  typeof item === 'object' && item !== null ? new WeakRef(item) : item;
const isOf = (item: unknown, mark: unknown): boolean =>
  mark instanceof WeakRef
    ? item !== undefined && Object.is(item, mark.deref())
    : Object.is(item, mark);

/**
 * The memory of one source, empty at first. `share` gives what is made with the parts of the last one
 * that are equal in it: without it, a source whose screens hold on to those parts keeps them twice.
 */
export function createKeep(share: <R>(last: unknown, made: R) => R = (_, made) => made): Keep {
  const kept = new Map<string, { marks: readonly unknown[]; made: unknown }>();
  return <R>(name: string, from: readonly unknown[], make: () => R): R => {
    const last = kept.get(name);
    if (last !== undefined && from.every((item, i) => isOf(item, last.marks[i]))) {
      return last.made as R;
    }
    const made = share(last?.made, make());
    kept.set(name, { marks: from.map(markOf), made });
    return made;
  };
}
