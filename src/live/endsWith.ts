// A question that several can end: the refusal of the login, the role, the reader who leaves.

/** Runs `ask` with a signal that aborts with the first of `ends`, for the reason of that one. */
export async function endsWith<T>(
  ends: readonly AbortSignal[],
  ask: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  for (const end of ends) end.throwIfAborted();
  const question = new AbortController();
  // By hand: AbortSignal.any came to the last browsers in 2024 only.
  const stops = ends.map((end) => {
    const stop = () => question.abort(end.reason);
    end.addEventListener('abort', stop);
    return () => end.removeEventListener('abort', stop);
  });
  try {
    return await ask(question.signal);
  } finally {
    for (const stop of stops) stop();
  }
}
