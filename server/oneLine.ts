import { inspect } from 'node:util';

/** What was thrown, on one line. */
export function oneLine(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : inspect(error);
  return text.replace(/\s*[\r\n]\s*/g, ' ');
}

/**
 * Why the database fails, on one line. Only the message: the error itself may hold the URL, and with
 * it a password.
 */
export function reason(error: unknown): string {
  const { message, code } = error as { message: string; code?: string };
  // Node gives no message when `localhost` refuses on both its addresses.
  return (message || code || 'unknown error').replace(/\s*[\r\n]+\s*/g, ' ').trim();
}
