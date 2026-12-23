import { inspect } from 'node:util';

/** What was thrown, on one line. */
export function oneLine(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : inspect(error);
  return text.replace(/\s*[\r\n]\s*/g, ' ');
}
