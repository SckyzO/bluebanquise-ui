// An answer that a test gives when it says so, to see what a screen does while it waits.

/** A promise that stays pending until `resolve` or `reject`. */
export function heldAnswer<T>() {
  let resolve!: (value: T) => void;
  let reject!: (why: unknown) => void;
  const answer = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { answer, resolve, reject };
}
