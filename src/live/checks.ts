// Whether the body of an answer can be read: what its normalizer reads first, then a trial of it.
import type { PackId } from '../data/model';

/** What a body holds under these names, one in the other; undefined when one is missing. */
const at = (body: unknown, ...names: string[]): unknown =>
  names.reduce<unknown>(
    (value, name) => (value as Record<string, unknown> | null | undefined)?.[name],
    body
  );

/** An answer whose list is under these names; the body itself with none. */
export const listAt =
  (...names: string[]) =>
  (body: unknown) =>
    Array.isArray(at(body, ...names));

/** An answer of Prometheus' query API with results of this type. */
export const resultOf = (type: 'vector' | 'matrix') => (body: unknown) =>
  at(body, 'status') === 'success' &&
  at(body, 'data', 'resultType') === type &&
  listAt('data', 'result')(body);

/** The summary of this pack, in the version of the contract that BBUI knows. */
export const summaryOf = (pack: PackId) => (body: unknown) => {
  const hosts = at(body, 'hosts');
  return (
    at(body, 'contract') === 1 &&
    at(body, 'pack') === pack &&
    typeof hosts === 'object' &&
    hosts !== null &&
    !Array.isArray(hosts)
  );
};

/**
 * A check for `Http.json`. `shape` looks at the top level only. `normalize` runs once for nothing:
 * a fault deeper in the body is then a failure of this read, and not of the page that draws it.
 */
export function readable<T>(shape: (body: unknown) => boolean, normalize: (body: T) => unknown) {
  // The fault last logged, until a good answer.
  let logged: string | null = null;
  return (body: unknown): body is T => {
    if (!shape(body)) return false;
    try {
      normalize(body as T);
      logged = null;
      return true;
    } catch (error) {
      // The failure says who answered; what is wrong in the body is for the console, once and not
      // at every read.
      const fault = String(error);
      if (fault !== logged) console.error(error);
      logged = fault;
      return false;
    }
  };
}
