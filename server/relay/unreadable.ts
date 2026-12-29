/** Why an answer cannot be read. The message goes to the log: it holds nothing of the answer. */
export class UnreadableAnswer extends Error {}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
