// Whether the body of an answer can be read: what its normalizer reads first, then a trial of it.
import type { PackId } from '../data/model';
import type { LokiLabelValues } from '../data/wire';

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

/** An answer that has an object under this name. */
export const objectAt = (name: string) => (body: unknown) => {
  const value = at(body, name);
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

/** The next part of a console: its `offset` and its `inode` go back in the next question. */
export const isConsole = (body: unknown) =>
  typeof at(body, 'text') === 'string' &&
  typeof at(body, 'offset') === 'number' &&
  typeof at(body, 'inode') === 'number';

/** An answer of the query API of Prometheus, or of Loki, with results of this type. */
export const resultOf = (type: 'vector' | 'matrix' | 'streams') => (body: unknown) =>
  at(body, 'status') === 'success' &&
  at(body, 'data', 'resultType') === type &&
  listAt('data', 'result')(body);

/** An answer of Prometheus to any expression: a scalar or a string is one sample, `[time, value]`. */
export const isExpression = (body: unknown) =>
  at(body, 'status') === 'success' &&
  ['vector', 'matrix', 'scalar', 'string'].includes(at(body, 'data', 'resultType') as string) &&
  listAt('data', 'result')(body);

/** The values of a label in Loki. */
export function isLabelValues(body: unknown): body is LokiLabelValues {
  const data = at(body, 'data');
  const isList = Array.isArray(data) && data.every((value) => typeof value === 'string');
  return at(body, 'status') === 'success' && (data === undefined || isList);
}

/** The summary of this pack, in the version of the contract that BBUI knows. */
export const summaryOf = (pack: PackId) => (body: unknown) =>
  at(body, 'contract') === 1 && at(body, 'pack') === pack && objectAt('hosts')(body);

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
