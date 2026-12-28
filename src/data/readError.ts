// What a read of a live site rejects with: the live source throws it, a page may read its kind.
import type { FailureKind } from './model';

/** A read that failed. The message is a whole sentence, for people. */
export class ReadError extends Error {
  override name = 'ReadError';
  /** The least time before the read may be tried again, when trying costs the reader something. */
  readonly waitMs: number | undefined;
  /** Whether it is a pack's 401 to a login that BBUI accepts. */
  readonly refusedLogin: boolean;
  /** Whether nothing was sent, during the wait that another read of the pack began. */
  readonly unasked: boolean;
  constructor(
    readonly kind: FailureKind,
    message: string,
    {
      waitMs,
      refusedLogin = false,
      unasked = false,
    }: { waitMs?: number; refusedLogin?: boolean; unasked?: boolean } = {}
  ) {
    super(message);
    this.waitMs = waitMs;
    this.refusedLogin = refusedLogin;
    this.unasked = unasked;
  }
}

/** What a viewer gets who asks for `what`, which operators alone may read. */
export const notForViewers = (what: string) =>
  new ReadError('refused', `Your account cannot read ${what}.`);
