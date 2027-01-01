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
  /**
   * Whether the tool itself said no to the question. A query too heavy for Prometheus is `down`, as
   * a Prometheus that is not there.
   */
  readonly answered: boolean;
  /** Whether no answer came in time: the tool may be down, or the question too heavy for it. */
  readonly late: boolean;
  /**
   * Whether BBUI, its login or the way to it is what failed: that says nothing of the tool, whose
   * name the message has all the same.
   */
  readonly ofBbui: boolean;
  /** Whether BBUI did answer, with an error of its own, which the message gives. */
  readonly bbuiError: boolean;
  constructor(
    readonly kind: FailureKind,
    message: string,
    {
      waitMs,
      refusedLogin = false,
      unasked = false,
      answered = false,
      late = false,
      ofBbui = false,
      bbuiError = false,
    }: Partial<
      Pick<
        ReadError,
        'waitMs' | 'refusedLogin' | 'unasked' | 'answered' | 'late' | 'ofBbui' | 'bbuiError'
      >
    > = {}
  ) {
    super(message);
    this.waitMs = waitMs;
    this.refusedLogin = refusedLogin;
    this.unasked = unasked;
    this.answered = answered;
    this.late = late;
    this.ofBbui = ofBbui;
    this.bbuiError = bbuiError;
  }
}

/** What a viewer gets who asks for `what`, which operators alone may read. */
export const notForViewers = (what: string) =>
  new ReadError('refused', `Your account cannot read ${what}.`);
