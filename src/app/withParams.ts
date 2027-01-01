/**
 * The parameters of `current` with the ones in `keys` replaced by `next`: the others (an open
 * `?alert=`, say) stay as they are.
 */
export function withParams(
  current: URLSearchParams,
  keys: readonly string[],
  next: URLSearchParams
): URLSearchParams {
  const merged = new URLSearchParams(current);
  for (const key of keys) merged.delete(key);
  for (const [key, value] of next) merged.append(key, value);
  return merged;
}

/**
 * `current` with each parameter of `changes` set to its value, or removed for null and ''. The
 * others stay as they are.
 */
export function withChanges(
  current: URLSearchParams,
  changes: Readonly<Record<string, string | null>>
): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === '') next.delete(key);
    else next.set(key, value);
  }
  return next;
}
