// How the store says no. The kind is what a program reads (a server answers each with its own
// status), the message what the user sees.

/**
 * `invalid`: what was typed or sent does not pass a check. `forbidden`: the role is too low.
 * `unknown`: the store has no such node, plan or silence. `conflict`: the store's state is against
 * it: a claim that is someone else's, a plan in the way.
 */
export type RefusalKind = 'invalid' | 'forbidden' | 'unknown' | 'conflict';

/** A refusal of the store. It changed nothing. */
export class StoreError extends Error {
  override name = 'StoreError';
  constructor(
    readonly kind: RefusalKind,
    message: string
  ) {
    super(message);
  }
}

/**
 * A write that got no clear answer: it may be saved, or not. `cause` is what came in place of the
 * answer. Only a store over a network rejects with it.
 */
export class Unconfirmed extends Error {
  override name = 'Unconfirmed';
  constructor(cause: unknown) {
    super('BBUI got no clear answer. It may have been saved: check before you try again.', {
      cause,
    });
  }
}
