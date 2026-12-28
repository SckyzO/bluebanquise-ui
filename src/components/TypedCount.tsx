import { Input } from '@sckyzo/cosmos-react';
import type { ReactNode, Ref } from 'react';

/**
 * The count of hosts typed before something that reaches many: `label` asks for it, `hint` says why.
 * Empty is not wrong yet; a count that is not the set's is.
 */
export function TypedCount({
  count,
  label,
  hint,
  value,
  onChange,
  ref,
}: {
  count: number;
  label: ReactNode;
  hint: string;
  value: string;
  onChange(value: string): void;
  ref?: Ref<HTMLInputElement>;
}) {
  return (
    <Input
      ref={ref}
      label={label}
      placeholder={String(count)}
      description={hint}
      inputMode="numeric"
      autoComplete="off"
      aria-invalid={value.trim() !== '' && value.trim() !== String(count) ? true : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
