// What an operator alone may ask for: a viewer gets a refusal, with no request.
import { LoginRefused } from '../app/session';
import { notForViewers } from '../data/readError';
import { endsWith } from './endsWith';

/**
 * Runs `ask` for `what` until `left`, the reader's own signal, ends it, or `role`: aborted for as
 * long as the login is not an operator's, with `LoginRefused` once BBUI refuses the login.
 * The signal that `ask` gets is of this question alone: what is kept after it ends with `role`.
 */
export async function asOperator<T>(
  role: AbortSignal,
  what: string,
  ask: (signal: AbortSignal) => Promise<T>,
  left?: AbortSignal
): Promise<T> {
  try {
    return await endsWith(left === undefined ? [role] : [role, left], ask);
  } catch (error) {
    const isViewer = role.aborted && !(role.reason instanceof LoginRefused);
    throw isViewer ? notForViewers(what) : error;
  }
}
