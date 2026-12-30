import { inspect } from 'node:util';

/** The text on one line, without its control characters: PostgreSQL takes no text with a null one. */
export const flat = (text: string): string => text.replace(/[\s\p{Cc}]+/gu, ' ').trim();

/** What was thrown, on one line. */
export function oneLine(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : inspect(error);
  return flat(text);
}

/**
 * Why the database fails, on one line. Only the message: the error itself may hold the URL, and with
 * it a password.
 */
export function reason(error: unknown): string {
  const { message, code } = error as { message: string; code?: string };
  // Node gives no message when `localhost` refuses on both its addresses.
  return flat(message || code || 'unknown error');
}
