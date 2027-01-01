import { SegmentedControl } from '@sckyzo/cosmos-react';
import { useId } from 'react';

/** One choice of Display among a few words. On a phone, it goes under its name. */
export function DisplayChoice<T extends string>({
  label,
  words,
  options,
  value,
  onChange,
}: {
  label: string;
  words: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const name = useId();
  const help = useId();
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p id={name} className="text-sm font-medium">
          {label}
        </p>
        <p id={help} className="text-xs text-(--color-text-muted)">
          {words}
        </p>
      </div>
      <SegmentedControl
        size="sm"
        // As wide as its words, not as the drawer, on a phone.
        className="self-start sm:self-auto"
        aria-labelledby={name}
        aria-describedby={help}
        options={options}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}
