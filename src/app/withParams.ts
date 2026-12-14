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
