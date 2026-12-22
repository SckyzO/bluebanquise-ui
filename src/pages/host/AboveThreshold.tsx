/**
 * What the amber of a value above its threshold says, in words for a screen reader. It goes right
 * after the value, which it is read with. The hidden text is placed against its own `relative` box,
 * so that it stays inside a table that scrolls sideways.
 */
export function AboveThreshold() {
  return (
    <span className="relative">
      <span className="sr-only">, above the warning threshold</span>
    </span>
  );
}
