const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;

/** What names an item of a list: the fingerprint of an alert, an id, the name of a host. */
const keyOf = (item: unknown): unknown =>
  isPlain(item) ? (item.fp ?? item.id ?? item.name) : undefined;

/**
 * The item of `prev` to compare each item of a new list with: the one with its key, wherever it is
 * now, else the one at its place. It is only compared, so a wrong one, when several have the same
 * key, costs a new object and no more.
 */
function twinsIn(prev: unknown[]) {
  const byKey = new Map(prev.map((item) => [keyOf(item), item]));
  return (item: unknown, i: number): unknown => {
    const key = keyOf(item);
    if (key === undefined || key === keyOf(prev[i])) return prev[i];
    return byKey.get(key) ?? prev[i];
  };
}

/**
 * `next`, with every part that is equal in `prev` replaced by that one: what did not change is the
 * same object, and the screens that read it do not draw again. It looks in plain objects and lists,
 * and takes the rest as it is. It writes in neither.
 */
export function share<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  if (Array.isArray(prev) && Array.isArray(next)) {
    const twin = twinsIn(prev);
    const items = next.map((item, i): unknown => share(twin(item, i), item));
    const same = prev.length === items.length && items.every((item, i) => Object.is(item, prev[i]));
    return (same ? prev : items) as T;
  }
  if (isPlain(prev) && isPlain(next)) {
    const keys = Object.keys(next);
    const shared = Object.fromEntries(keys.map((key) => [key, share(prev[key], next[key])]));
    const same =
      Object.keys(prev).length === keys.length &&
      keys.every((key) => Object.hasOwn(prev, key) && Object.is(shared[key], prev[key]));
    return (same ? prev : shared) as T;
  }
  return next;
}

/**
 * `share` for the snapshots of one source. `prev` is the one it gave before, or a copy with the same
 * parts. A part of `next` that is the very object of the last `next` is given as it was then: nothing
 * in it is compared.
 */
export function createShare<T extends object>(): (prev: T, next: T) => T {
  let last: Partial<T> = {};
  return (prev, next) => {
    const parts = Object.entries(next).map(([name, part]) => {
      const key = name as keyof T;
      const isSame = Object.hasOwn(last, key) && Object.is(part, last[key]);
      return [name, isSame ? prev[key] : part];
    });
    last = next;
    return share(prev, Object.fromEntries(parts) as T);
  };
}
