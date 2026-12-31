const refuse = () => {
  throw new TypeError('A snapshot is given again as it is: nobody may write in it');
};
const seen = new WeakSet<object>();

/** `value`, in which a write now throws, at any depth: in its plain objects, lists, maps and sets. */
export function deepFreeze<T>(value: T): T {
  const left: unknown[] = [value];
  while (left.length > 0) {
    const one = left.pop();
    if (typeof one !== 'object' || one === null || seen.has(one)) continue;
    seen.add(one);
    if (one instanceof Map || one instanceof Set) {
      left.push(...one.values());
      Object.assign(one, { set: refuse, add: refuse, delete: refuse, clear: refuse });
    } else if (Array.isArray(one) || Object.getPrototypeOf(one) === Object.prototype) {
      left.push(...Object.values(one));
      Object.freeze(one);
    }
  }
  return value;
}
