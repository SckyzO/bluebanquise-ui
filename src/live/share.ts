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
 * same object, and the screens that read it do not draw again. It is `next` itself when no part of it
 * is replaced, so that one object is held and not two. It looks in plain objects and lists, and takes
 * the rest as it is. It writes in neither.
 */
export function share<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  if (Array.isArray(prev) && Array.isArray(next)) {
    const twin = twinsIn(prev);
    const items = next.map((item, i): unknown => share(twin(item, i), item));
    const areIn = (list: unknown[]) => items.every((item, i) => Object.is(item, list[i]));
    if (prev.length === items.length && areIn(prev)) return prev as T;
    return (areIn(next) ? next : items) as T;
  }
  if (isPlain(prev) && isPlain(next)) {
    const keys = Object.keys(next);
    const shared = Object.fromEntries(keys.map((key) => [key, share(prev[key], next[key])]));
    const areIn = (one: Record<string, unknown>) =>
      keys.every((key) => Object.hasOwn(one, key) && Object.is(shared[key], one[key]));
    if (Object.keys(prev).length === keys.length && areIn(prev)) return prev as T;
    return (areIn(next) ? next : shared) as T;
  }
  return next;
}
