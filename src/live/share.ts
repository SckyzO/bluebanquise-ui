const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;

/**
 * `next`, with every part that is equal in `prev` replaced by that one: what did not change is the
 * same object, and the screens that read it do not draw again. It looks in plain objects and lists,
 * by index, and takes the rest as it is. It writes in neither.
 */
export function share<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  if (Array.isArray(prev) && Array.isArray(next)) {
    const items = next.map((item, i): unknown => share(prev[i], item));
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
